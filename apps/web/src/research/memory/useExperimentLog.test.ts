import {
  EnvironmentId,
  type ExperimentLogEntry,
  ProjectId,
  ResearchError,
  ThreadId,
} from "@ntpo/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { researchMessages } from "../i18n";
import { researchRpc } from "../rpc";
import { useExperimentMemoryStore } from "./experimentMemoryStore";
import {
  localExperimentLogActions,
  serverExperimentLogActions,
  serverExperimentLogResource,
  supportsServerExperimentLog,
} from "./useExperimentLog";

const environmentId = EnvironmentId.make("lab");
const projectId = ProjectId.make("p1");
const text = researchMessages("en");

const saved = (fields: Partial<ExperimentLogEntry> = {}): ExperimentLogEntry => ({
  entryId: "e1",
  projectId,
  revision: 1,
  verdict: "failure",
  doNotRetry: true,
  title: "Batch x4",
  measured: false,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  ...fields,
});

type Method = keyof typeof researchRpc;
type Run = (registry: unknown, target: unknown) => Promise<unknown>;

/** Answers each RPC with the given value, or with the given error. */
function fakeServer(
  answers: Partial<Record<Method, () => unknown>>,
  initial: ReadonlyArray<ExperimentLogEntry> = [saved()],
) {
  const scope = new DisposableStack();
  const answer = (method: Method, respond: () => unknown) => {
    const run = vi
      .spyOn(researchRpc[method] as { run: Run }, "run")
      .mockImplementation(async () => {
        const value = await respond();
        return value instanceof Error
          ? AsyncResult.failure(Cause.fail(value))
          : AsyncResult.success(value);
      });
    scope.defer(() => run.mockRestore());
    return run;
  };
  answer("experimentLogList", () => ({
    entries: initial,
    settings: { projectId, autoInject: true },
  }));
  const runs = Object.fromEntries(
    Object.entries(answers).map(([method, respond]) => [method, answer(method as Method, respond)]),
  );
  const registry = AtomRegistry.make();
  scope.defer(() => registry.dispose());
  const resource = serverExperimentLogResource(registry, environmentId, projectId);
  return {
    resource,
    actions: serverExperimentLogActions({ registry, environmentId, projectId, text }),
    sent: (method: Method) => runs[method]?.mock.calls.map(([, target]) => target),
    titles: () => resource.getSnapshot().value?.entries.map((entry) => entry.title),
    [Symbol.dispose]: () => scope.dispose(),
  };
}

function browserStore(disk = { full: false }) {
  const data = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (disk.full) throw new Error("QuotaExceededError");
        data.set(key, value);
      },
      removeItem: (key: string) => void data.delete(key),
    },
  });
  useExperimentMemoryStore.setState({ entries: [], autoInjectByProject: {}, saveError: false });
  return {
    disk,
    actions: localExperimentLogActions("p1", text, false),
    onDisk: () => JSON.parse([...data.values()][0] ?? "{}").entries,
    [Symbol.dispose]: () => void vi.unstubAllGlobals(),
  };
}

const draft = { verdict: "failure", doNotRetry: true, title: "Batch x4" } as const;

describe("experiment log on a server", () => {
  it("lists entries in the shape the local views read", async () => {
    using server = fakeServer({}, [saved({ measured: true, runId: "run-1", revision: 3 })]);
    await server.resource.refresh();
    expect(server.resource.getSnapshot().value).toMatchObject({
      autoInject: true,
      entries: [
        { id: "e1", entryId: "e1", projectKey: "p1", projectId: "p1", revision: 3, measured: true },
      ],
    });
  });

  it("leaves blank optional fields out of a put and shows the saved entry first", async () => {
    using server = fakeServer({
      experimentLogPut: () => ({
        entry: saved({ entryId: "e2", title: "LR 3e-4", createdAt: "2026-12-02T00:00:00.000Z" }),
      }),
    });
    await server.resource.refresh();
    const result = await server.actions.putEntry({
      ...draft,
      title: " LR 3e-4 ",
      lesson: " ",
      threadId: "t1",
    });
    expect(result).toMatchObject({ ok: true, entry: { id: "e2" } });
    expect(server.sent("experimentLogPut")).toEqual([
      {
        environmentId,
        input: { ...draft, projectId, title: "LR 3e-4", threadId: ThreadId.make("t1") },
      },
    ]);
    expect(server.titles()).toEqual(["LR 3e-4", "Batch x4"]);
  });

  it("returns the server's version on a conflict and sends the edit only once", async () => {
    const latest = saved({ revision: 5, title: "Edited elsewhere" });
    using server = fakeServer({
      experimentLogPut: () => ({ entry: latest, conflict: true }),
      experimentLogSetDeleted: () => ({ entry: latest, conflict: true }),
    });
    await server.resource.refresh();
    const conflict = { ok: false, conflict: true, latest: { id: "e1", revision: 5 } };
    expect(
      await server.actions.putEntry({ ...draft, entryId: "e1", expectedRevision: 1 }),
    ).toMatchObject(conflict);
    expect(
      await server.actions.setDeleted({ entryId: "e1", deleted: true, expectedRevision: 1 }),
    ).toMatchObject(conflict);
    expect(server.sent("experimentLogPut")).toMatchObject([{ input: { expectedRevision: 1 } }]);
    expect(server.titles()).toEqual(["Edited elsewhere"]);
  });

  it("takes a deleted entry off the list and puts it back on undo", async () => {
    const answers = [
      saved({ revision: 2, deletedAt: "2026-12-03T00:00:00.000Z" }),
      saved({ revision: 3 }),
    ];
    using server = fakeServer({ experimentLogSetDeleted: () => ({ entry: answers.shift() }) });
    await server.resource.refresh();
    const deleted = await server.actions.setDeleted({
      entryId: "e1",
      deleted: true,
      expectedRevision: 1,
    });
    expect(deleted).toMatchObject({ ok: true, entry: { revision: 2 } });
    expect(server.titles()).toEqual([]);

    await server.actions.setDeleted({ entryId: "e1", deleted: false, expectedRevision: 2 });
    expect(server.titles()).toEqual(["Batch x4"]);
  });

  it("keeps a deletion at revision 3 when an in-flight edit returns revision 2", async () => {
    const edit = Promise.withResolvers<{ entry: ExperimentLogEntry }>();
    using server = fakeServer({
      experimentLogPut: () => edit.promise,
      experimentLogSetDeleted: () => ({
        entry: saved({ revision: 3, deletedAt: "2026-12-03T00:00:00.000Z" }),
      }),
    });
    await server.resource.refresh();
    const pending = server.actions.putEntry({ ...draft, entryId: "e1", expectedRevision: 1 });
    await server.actions.setDeleted({ entryId: "e1", deleted: true, expectedRevision: 2 });
    expect(server.titles()).toEqual([]);
    edit.resolve({ entry: saved({ revision: 2 }) });
    await pending;
    expect(server.titles()).toEqual([]);
  });

  it("keeps a deletion through empty and stale lists until a newer list restores the entry", async () => {
    const entries = [saved({ revision: 2 })];
    using server = fakeServer(
      {
        experimentLogSetDeleted: () => ({
          entry: saved({ revision: 3, deletedAt: "2026-12-03T00:00:00.000Z" }),
        }),
        experimentLogPut: () => ({ entry: saved({ revision: 5, title: "Edited" }) }),
      },
      entries,
    );
    await server.resource.refresh();
    await server.actions.setDeleted({ entryId: "e1", deleted: true, expectedRevision: 2 });
    entries.pop();
    await server.resource.refresh();
    entries.push(saved({ revision: 3 }));
    await server.resource.refresh();
    expect(server.titles()).toEqual([]);
    entries[0] = saved({ revision: 4 });
    await server.resource.refresh();
    expect(server.titles()).toEqual(["Batch x4"]);
    await server.actions.putEntry({
      ...draft,
      title: "Edited",
      entryId: "e1",
      expectedRevision: 4,
    });
    expect(server.titles()).toEqual(["Edited"]);
  });

  it("applies the auto-inject choice the server stored", async () => {
    using server = fakeServer({
      experimentLogSettingsSet: () => ({ settings: { projectId, autoInject: false } }),
    });
    await server.resource.refresh();
    expect(await server.actions.setAutoInject(false)).toEqual({ ok: true });
    expect(server.resource.getSnapshot().value?.autoInject).toBe(false);
  });

  it("reports a failed write with the server's message and leaves the list alone", async () => {
    using server = fakeServer({
      experimentLogPut: () =>
        new ResearchError({ reason: "state_conflict", message: "Limit of 2000 reached." }),
      experimentLogSettingsSet: () => new Error("socket closed"),
    });
    await server.resource.refresh();
    expect(await server.actions.putEntry(draft)).toEqual({
      ok: false,
      conflict: false,
      error: `${text.reason.state_conflict} ${text.serverSaid}: Limit of 2000 reached.`,
    });
    expect(await server.actions.setAutoInject(false)).toMatchObject({
      ok: false,
      error: text.unavailable,
    });
    expect(server.resource.getSnapshot().value).toMatchObject({
      autoInject: true,
      entries: [{ title: "Batch x4" }],
    });
  });

  it("keeps a failed or interrupted read apart from an empty log", async () => {
    using server = fakeServer({ experimentLogList: () => new Error("socket closed") });
    await server.resource.refresh();
    expect(server.resource.getSnapshot()).toMatchObject({
      value: null,
      failure: { kind: "unavailable" },
    });

    using interrupted = vi
      .spyOn(researchRpc.experimentLogList, "run")
      .mockResolvedValue(AsyncResult.failure(Cause.interrupt()));
    await server.resource.refresh();
    expect(interrupted).toHaveBeenCalled();
    expect(server.resource.getSnapshot()).toMatchObject({
      value: null,
      failure: { kind: "unavailable" },
      loading: false,
    });
  });
});

describe("experiment log in the browser", () => {
  it("adds, edits and restores a deleted record with its ID and date", async () => {
    using page = browserStore();
    const added = await page.actions.putEntry({ ...draft, lesson: "OOM" });
    if (!added.ok) throw new Error("not added");
    const { id, createdAt } = added.entry;
    expect(added.entry).toMatchObject({ entryId: id, projectId: "p1", revision: 1 });

    const edited = await page.actions.putEntry({ ...draft, entryId: id, title: "Batch x8" });
    expect(edited).toMatchObject({ ok: true, entry: { id, createdAt, title: "Batch x8" } });
    expect(page.onDisk()[0]).not.toHaveProperty("lesson");

    const change = { entryId: id, expectedRevision: 1 };
    expect(await page.actions.setDeleted({ ...change, deleted: true })).toMatchObject({ ok: true });
    expect(page.onDisk()).toBeUndefined();
    expect(await page.actions.setDeleted({ ...change, deleted: false })).toMatchObject({
      ok: true,
      entry: { id, createdAt },
    });
    expect(page.onDisk()).toEqual([
      { ...draft, id, createdAt, projectKey: "p1", title: "Batch x8" },
    ]);
  });

  it("reports what the browser could not save instead of showing it as saved", async () => {
    using page = browserStore();
    const added = await page.actions.putEntry(draft);
    if (!added.ok) throw new Error("not added");
    const change = { entryId: added.entry.id, expectedRevision: 1 };
    await page.actions.setDeleted({ ...change, deleted: true });

    page.disk.full = true;
    const notSaved = { ok: false, conflict: false, error: expect.stringContaining("not save") };
    expect(await page.actions.putEntry(draft)).toEqual(notSaved);
    expect(await page.actions.setDeleted({ ...change, deleted: false })).toEqual(notSaved);
    expect(await page.actions.setAutoInject(false)).toEqual(notSaved);
    expect(useExperimentMemoryStore.getState()).toMatchObject({
      entries: [],
      autoInjectByProject: {},
    });
  });

  it("does not touch another project's record", async () => {
    using page = browserStore();
    const other = useExperimentMemoryStore.getState().addEntry({ ...draft, projectKey: "p2" });
    const entryId = other?.id ?? "";
    expect(await page.actions.putEntry({ ...draft, entryId, title: "Mine" })).toMatchObject({
      ok: false,
      error: text.reason.not_found,
    });
    expect(
      await page.actions.setDeleted({ entryId, deleted: true, expectedRevision: 1 }),
    ).toMatchObject({ ok: false });
    expect(page.onDisk()).toMatchObject([{ title: "Batch x4", projectKey: "p2" }]);
  });
});

it("uses the server only when its config advertises the experiment log", () => {
  using _configs = vi.spyOn(appAtomRegistry, "get").mockReturnValue(
    new Map([
      ["new", { experimentLog: true }],
      ["old", {}],
    ]),
  );
  const supported = (id: string) => supportsServerExperimentLog(EnvironmentId.make(id));
  expect([supported("new"), supported("old"), supported("offline")]).toEqual([true, false, false]);
  expect(supportsServerExperimentLog(undefined)).toBe(false);
});
