import { EnvironmentId, ExperimentLogImportInput } from "@ntpo/contracts";
import { Schema } from "effect";
import { expect, it } from "vite-plus/test";

import {
  EXPERIMENT_LOG_MIGRATED_KEY,
  planExperimentLogMigration,
  readExperimentLogMarker,
  readMigratedExperimentLogIds,
  runExperimentLogMigration,
} from "./experimentLogMigration";
import type { ExperimentMemoryEntry } from "./experimentMemoryModel";

const isImportInput = Schema.is(ExperimentLogImportInput);
const local = EnvironmentId.make("local");
const remote = EnvironmentId.make("remote");
const projects = [
  { environmentId: local, projectId: "a" },
  { environmentId: remote, projectId: "b" },
  { environmentId: local, projectId: "shared" },
  { environmentId: remote, projectId: "shared" },
];

function entry(id: string, projectKey = "a"): ExperimentMemoryEntry {
  return {
    id,
    projectKey,
    verdict: "failure",
    doNotRetry: true,
    title: "OOM",
    createdAt: "2026-01-01T00:00:00Z",
    threadId: "thread",
    lesson: "Use smaller batches",
  };
}

const defaults = { projects, ...readExperimentLogMarker(null), autoInjectByProject: {} };

it("leaves unknown and ambiguous entries for review and ignores completed IDs", () => {
  const missing = entry("1", "missing");
  const shared = entry("2", "shared");
  const plan = planExperimentLogMigration({
    ...defaults,
    entries: [missing, shared, entry("done"), entry("3", "b")],
    migratedIds: new Set(["done"]),
    autoInjectByProject: { shared: false, missing: false },
  });
  expect(plan.unmapped).toEqual([{ entry: missing, reason: "project_not_found" }]);
  expect(plan.ambiguous).toEqual([
    {
      entry: shared,
      reason: "multiple_environments",
      candidateEnvironmentIds: [local, remote],
    },
  ]);
  expect(plan.batches).toEqual([
    {
      environmentId: remote,
      projectId: "b",
      entries: [
        {
          entryId: "3",
          verdict: "failure",
          doNotRetry: true,
          title: "OOM",
          createdAt: "2026-01-01T00:00:00Z",
          threadId: "thread",
          lesson: "Use smaller batches",
        },
      ],
    },
  ]);
});

it("keeps each destination's order in contract-sized batches and never re-enables injection", () => {
  const entries = Array.from({ length: 101 }, (_, i) => entry(String(i)));
  const plan = planExperimentLogMigration({
    ...defaults,
    entries: [entry("other", "b"), ...entries],
    autoInjectByProject: { a: false, b: true },
  });
  expect(
    plan.batches.map(({ environmentId, projectId, entries, autoInject }) => [
      environmentId,
      projectId,
      entries.length,
      autoInject,
    ]),
  ).toEqual([
    [remote, "b", 1, undefined],
    [local, "a", 50, false],
    [local, "a", 50, undefined],
    [local, "a", 1, undefined],
  ]);
  for (const batch of plan.batches) expect(isImportInput(batch)).toBe(true);
  expect(plan.batches.slice(1).flatMap((batch) => batch.entries.map((row) => row.entryId))).toEqual(
    entries.map((row) => row.id),
  );
});

it("preserves an opt-out even when a project has no entries", () => {
  const plan = planExperimentLogMigration({
    ...defaults,
    entries: [],
    autoInjectByProject: { a: false, b: true, shared: false },
  });
  expect(plan.batches).toEqual([
    { environmentId: local, projectId: "a", entries: [], autoInject: false },
  ]);
});

const rawKey = "ntpo.experimentMemory.v1";
const legacyData = JSON.stringify({ entries: [entry("new")], autoInjectByProject: { a: false } });

function markerStorage(initial: string): Storage {
  const data = new Map([
    [EXPERIMENT_LOG_MIGRATED_KEY, initial],
    [rawKey, legacyData],
  ]);
  return {
    get length() {
      return data.size;
    },
    key: (index) => [...data.keys()][index] ?? null,
    getItem: (key) => data.get(key) ?? null,
    setItem(key, value) {
      if (key !== "ntpo.experimentMemory.migrated.v1") throw new Error("Unexpected storage write");
      data.set(key, value);
    },
    removeItem() {
      throw new Error("Unexpected removal");
    },
    clear() {
      throw new Error("Unexpected clear");
    },
  };
}

it("checkpoints imported and server-skipped IDs only, preserving v1 and retrying failures", async () => {
  const storage = markerStorage('["prior"]');
  const entries = [
    entry("offline", "b"),
    entry("new"),
    entry("deleted"),
    entry("invalid"),
    entry("prior"),
    entry("missing", "gone"),
    entry("both", "shared"),
  ];
  const planNow = () =>
    planExperimentLogMigration({
      ...defaults,
      entries,
      ...readExperimentLogMarker(storage),
    });
  const plan = planNow();
  const rejected = [{ entryId: "invalid", reason: "invalid title" }];
  const summary = await runExperimentLogMigration({
    storage,
    plan,
    importBatch: async (batch) => {
      if (batch.environmentId === remote) throw new Error("offline");
      return { importedIds: ["new"], skippedIds: ["deleted"], rejected };
    },
  });
  expect(summary).toEqual({
    importedCount: 1,
    skippedCount: 1,
    rejected,
    unmapped: plan.unmapped,
    ambiguous: plan.ambiguous,
    markerSaveError: false,
    failedBatches: [{ batch: plan.batches[0], error: "offline" }],
  });
  expect(readMigratedExperimentLogIds(storage)).toEqual(new Set(["prior", "new", "deleted"]));
  expect(storage.getItem(rawKey)).toBe(legacyData);
  expect(planNow().batches.flatMap((batch) => batch.entries.map((row) => row.entryId))).toEqual([
    "offline",
    "invalid",
  ]);
});

it("keeps completed batches when a later batch for the same project goes offline", async () => {
  const storage = markerStorage("[]");
  const entries = Array.from({ length: 51 }, (_, i) => entry(String(i)));
  const plan = planExperimentLogMigration({ ...defaults, entries });
  const summary = await runExperimentLogMigration({
    storage,
    plan,
    importBatch: async (batch) => {
      if (batch.entries[0]?.entryId === "50") throw new Error("offline");
      return { importedIds: batch.entries.map((row) => row.entryId), skippedIds: [], rejected: [] };
    },
  });
  expect(summary.importedCount).toBe(50);
  expect(summary.failedBatches).toHaveLength(1);
  const migratedIds = readMigratedExperimentLogIds(storage);
  const retry = planExperimentLogMigration({ ...defaults, entries, migratedIds });
  expect(retry.batches).toEqual([plan.batches[1]]);
  expect(storage.getItem(rawKey)).toBe(legacyData);
});

it("supports unavailable storage and safely retries a corrupt completion marker", async () => {
  for (const storage of [null, markerStorage("broken")]) {
    const plan = planExperimentLogMigration({
      ...defaults,
      entries: [entry("retry")],
      ...readExperimentLogMarker(storage),
    });
    const summary = await runExperimentLogMigration({
      storage,
      plan,
      importBatch: async () => ({ importedIds: [], skippedIds: ["retry"], rejected: [] }),
    });
    expect(summary.skippedCount).toBe(1);
    if (storage) expect(readMigratedExperimentLogIds(storage)).toEqual(new Set(["retry"]));
  }
});

it("retries a failed opt-out but never overwrites a later re-enable for that destination", async () => {
  const storage = markerStorage('["prior"]');
  const planNow = (environmentId = local, entries: ExperimentMemoryEntry[] = []) =>
    planExperimentLogMigration({
      projects: [{ environmentId, projectId: "a" }],
      entries,
      autoInjectByProject: { a: false },
      ...readExperimentLogMarker(storage),
    });
  const plan = planNow();
  expect(plan.batches).toEqual([
    { environmentId: local, projectId: "a", entries: [], autoInject: false },
  ]);
  await runExperimentLogMigration({
    storage,
    plan,
    importBatch: async () => {
      throw new Error("offline");
    },
  });
  expect(planNow().batches).toEqual(plan.batches);

  const sent: ExperimentLogImportInput[] = [];
  const importBatch = async (batch: ExperimentLogImportInput) => {
    sent.push(batch);
    return { importedIds: [], skippedIds: [], rejected: [] };
  };
  await runExperimentLogMigration({ storage, plan, importBatch });
  await runExperimentLogMigration({ storage, plan, importBatch });
  expect(sent).toEqual(plan.batches);
  expect(planNow().batches).toEqual([]);
  expect(planNow(local, [entry("prior"), entry("new")]).batches).toEqual([
    {
      environmentId: local,
      projectId: "a",
      entries: [expect.objectContaining({ entryId: "new" })],
    },
  ]);
  expect(planNow(remote).batches).toMatchObject([{ environmentId: remote, autoInject: false }]);

  storage.getItem = () => {
    throw new Error("SecurityError");
  };
  const retry = await runExperimentLogMigration({ storage, plan, importBatch });
  expect(sent).toEqual(plan.batches);
  expect(retry.markerSaveError).toBe(true);
});

it.each(["getItem", "setItem"] as const)(
  "reports a marker %s failure separately from a successful import",
  async (method) => {
    const storage = markerStorage('["prior"]');
    const read = storage.getItem;
    storage[method] = () => {
      throw new Error(method === "getItem" ? "SecurityError" : "QuotaExceededError");
    };
    const plan = planExperimentLogMigration({
      ...defaults,
      entries: [entry("new")],
      ...readExperimentLogMarker(storage),
    });
    const summary = await runExperimentLogMigration({
      storage,
      plan,
      importBatch: async () => ({ importedIds: ["new"], skippedIds: [], rejected: [] }),
    });
    expect(summary).toMatchObject({ importedCount: 1, failedBatches: [], markerSaveError: true });
    expect(read(EXPERIMENT_LOG_MIGRATED_KEY)).toBe('["prior"]');
  },
);
