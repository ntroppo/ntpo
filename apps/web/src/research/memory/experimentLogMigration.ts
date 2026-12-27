import {
  type EnvironmentId,
  EXPERIMENT_LOG_IMPORT_BATCH_LIMIT,
  type ExperimentLogImportEntry,
  type ExperimentLogImportInput,
  type ExperimentLogImportResult,
  ProjectId,
  ThreadId,
} from "@ntpo/contracts";

import type { ExperimentMemoryEntry } from "./experimentMemoryModel";

export const EXPERIMENT_LOG_MIGRATED_KEY = "ntpo.experimentMemory.migrated.v1";

type Batch = ExperimentLogImportInput & { readonly environmentId: EnvironmentId };

export function readMigratedExperimentLogIds(storage: Storage | null): ReadonlySet<string> {
  return parseMigratedExperimentLogIds(storage?.getItem(EXPERIMENT_LOG_MIGRATED_KEY) ?? null);
}

export function parseMigratedExperimentLogIds(raw: string | null): ReadonlySet<string> {
  if (!raw) return new Set();
  try {
    const ids: unknown = JSON.parse(raw);
    if (Array.isArray(ids)) {
      return new Set(ids.filter((id): id is string => typeof id === "string"));
    }
  } catch {
    // The server skips existing and deleted IDs, so a corrupt marker can be replayed.
  }
  return new Set();
}

export function planExperimentLogMigration(input: {
  readonly entries: ReadonlyArray<ExperimentMemoryEntry>;
  readonly autoInjectByProject: Readonly<Record<string, boolean>>;
  readonly migratedIds: ReadonlySet<string>;
  readonly projects: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly projectId: string;
    readonly title?: string;
  }>;
}) {
  const destinations = new Map<string, EnvironmentId[]>();
  for (const { projectId, environmentId } of input.projects) {
    const matches = destinations.get(projectId) ?? [];
    matches.push(environmentId);
    destinations.set(projectId, matches);
  }

  const unmapped: { entry: ExperimentMemoryEntry; reason: "project_not_found" }[] = [];
  const ambiguous: {
    entry: ExperimentMemoryEntry;
    reason: "multiple_environments";
    candidateEnvironmentIds: readonly EnvironmentId[];
  }[] = [];
  const groups = new Map<string, ExperimentLogImportEntry[]>();
  for (const entry of input.entries) {
    if (input.migratedIds.has(entry.id)) continue;
    const { id, projectKey, threadId, ...fields } = entry;
    const matches = destinations.get(projectKey);
    if (!matches) {
      unmapped.push({ entry, reason: "project_not_found" });
    } else if (matches.length > 1) {
      ambiguous.push({ entry, reason: "multiple_environments", candidateEnvironmentIds: matches });
    } else {
      const group = groups.get(projectKey) ?? [];
      group.push({
        ...fields,
        entryId: id,
        ...(threadId ? { threadId: ThreadId.make(threadId) } : {}),
      });
      groups.set(projectKey, group);
    }
  }

  // Clearing a project's entries keeps its opt-out in v1.
  for (const [key, enabled] of Object.entries(input.autoInjectByProject)) {
    if (enabled === false && destinations.get(key)?.length === 1 && !groups.has(key)) {
      groups.set(key, []);
    }
  }

  const batches: Batch[] = [];
  const limit = EXPERIMENT_LOG_IMPORT_BATCH_LIMIT;
  for (const [key, entries] of groups) {
    const environmentId = destinations.get(key)?.[0];
    if (!environmentId) continue;
    const projectId = ProjectId.make(key);
    let start = 0;
    do {
      batches.push({
        environmentId,
        projectId,
        entries: entries.slice(start, start + limit),
        ...(input.autoInjectByProject[key] === false ? { autoInject: false } : {}),
      });
      start += limit;
    } while (start < entries.length);
  }
  return { batches, unmapped, ambiguous };
}

export async function runExperimentLogMigration(input: {
  readonly storage: Storage | null;
  readonly plan: ReturnType<typeof planExperimentLogMigration>;
  readonly importBatch: (batch: Batch) => Promise<ExperimentLogImportResult>;
}) {
  const { storage, plan } = input;
  const { unmapped, ambiguous } = plan;
  let importedCount = 0;
  let skippedCount = 0;
  const rejected: ExperimentLogImportResult["rejected"][number][] = [];
  const failedBatches: { batch: Batch; error: string }[] = [];
  for (const batch of plan.batches) {
    try {
      const result = await input.importBatch(batch);
      importedCount += result.importedIds.length;
      skippedCount += result.skippedIds.length;
      rejected.push(...result.rejected);
      if (storage && (result.importedIds.length || result.skippedIds.length)) {
        const ids = new Set(readMigratedExperimentLogIds(storage));
        for (const id of result.importedIds) ids.add(id);
        for (const id of result.skippedIds) ids.add(id);
        try {
          storage.setItem(EXPERIMENT_LOG_MIGRATED_KEY, JSON.stringify([...ids]));
        } catch {
          // The import itself worked. Without the marker a later run repeats it, and the server skips it.
        }
      }
    } catch (error) {
      failedBatches.push({ batch, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { importedCount, skippedCount, rejected, unmapped, ambiguous, failedBatches };
}
