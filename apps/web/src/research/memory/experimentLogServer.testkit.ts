import { type ExperimentLogEntry, ProjectId, ResearchError } from "@ntpo/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { vi } from "vite-plus/test";

import { researchRpc } from "../rpc";

type LogMethod = Extract<keyof typeof researchRpc, `experimentLog${string}`>;
type Run = (registry: unknown, target: { readonly input: never }) => Promise<unknown>;

export function serverLogEntry(fields: Partial<ExperimentLogEntry> = {}): ExperimentLogEntry {
  return {
    entryId: "e1",
    projectId: ProjectId.make("mine"),
    revision: 1,
    verdict: "failure",
    doNotRetry: true,
    title: "배치 크기 512",
    measured: false,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...fields,
  };
}

/**
 * Keeps entries the way the server does, revisions and conflicts included. Views share what they
 * read per environment, so each test needs its own environment ID.
 */
export function experimentLogServer(initial: ReadonlyArray<ExperimentLogEntry> = []) {
  const scope = new DisposableStack();
  const rows = new Map(initial.map((entry) => [entry.entryId, entry]));
  const server = {
    rows,
    offline: false,
    autoInject: true,
    /** What another client saves in the meantime. */
    changeElsewhere(entryId: string, change: Partial<ExperimentLogEntry>) {
      const row = rows.get(entryId);
      if (row) rows.set(entryId, { ...row, ...change, revision: row.revision + 1 });
    },
    [Symbol.dispose]: () => scope.dispose(),
  };
  const answer = <Input>(method: LogMethod, respond: (input: Input) => unknown) => {
    const spy = vi
      .spyOn(researchRpc[method] as unknown as { run: Run }, "run")
      .mockImplementation(async (_registry, target) =>
        server.offline
          ? AsyncResult.failure(
              Cause.fail(new ResearchError({ reason: "storage", message: "disk I/O" })),
            )
          : AsyncResult.success(respond(target.input)),
      );
    scope.defer(() => spy.mockRestore());
  };
  const write = (
    id: string,
    expectedRevision: number | undefined,
    change: Partial<ExperimentLogEntry>,
  ) => {
    const row = rows.get(id);
    if (row && row.revision !== expectedRevision) return { entry: row, conflict: true };
    const entry = { ...serverLogEntry({ entryId: id }), ...row, ...change };
    rows.set(id, row ? { ...entry, revision: row.revision + 1 } : entry);
    return { entry: rows.get(id) };
  };
  answer("experimentLogList", () => ({
    entries: [...rows.values()].filter((row) => row.deletedAt === undefined),
    settings: { projectId: ProjectId.make("mine"), autoInject: server.autoInject },
  }));
  answer<Partial<ExperimentLogEntry> & { expectedRevision?: number }>(
    "experimentLogPut",
    ({ expectedRevision, ...fields }) =>
      write(fields.entryId ?? `new-${rows.size}`, expectedRevision, fields),
  );
  answer<{ entryId: string; deleted: boolean; expectedRevision: number }>(
    "experimentLogSetDeleted",
    ({ entryId, deleted, expectedRevision }) => {
      const result = write(entryId, expectedRevision, {});
      const row = rows.get(entryId);
      if ("conflict" in result || !row) return result;
      const { deletedAt: _, ...kept } = row;
      rows.set(entryId, deleted ? { ...kept, deletedAt: "2026-12-02T00:00:00.000Z" } : kept);
      return { entry: rows.get(entryId) };
    },
  );
  answer<{ entries: ReadonlyArray<ExperimentLogEntry> }>("experimentLogImport", ({ entries }) => {
    const result = {
      importedIds: [] as string[],
      skippedIds: [] as string[],
      rejected: [] as { entryId: string; reason: string }[],
    };
    for (const entry of entries) {
      if (rows.has(entry.entryId)) result.skippedIds.push(entry.entryId);
      else if (entry.title === "거절될 기록")
        result.rejected.push({ entryId: entry.entryId, reason: "log is full" });
      else {
        rows.set(entry.entryId, serverLogEntry(entry));
        result.importedIds.push(entry.entryId);
      }
    }
    return result;
  });
  return server;
}
