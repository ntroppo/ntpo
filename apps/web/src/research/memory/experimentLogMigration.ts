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

const settingsKey = (environmentId: EnvironmentId, projectId: string) =>
  JSON.stringify([environmentId, projectId]);

export function readExperimentLogMarkerRaw(storage: Storage | null) {
  try {
    return storage?.getItem(EXPERIMENT_LOG_MIGRATED_KEY) ?? null;
  } catch {
    // An unreadable marker must not be overwritten as if it were empty.
    return undefined;
  }
}

function strings(value: unknown) {
  return new Set(
    Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [],
  );
}

export function parseExperimentLogMarker(raw: string | null | undefined) {
  let marker: unknown;
  try {
    if (raw) marker = JSON.parse(raw);
  } catch {
    // The server skips existing and deleted IDs, so a corrupt marker can be replayed.
  }
  if (marker && typeof marker === "object" && !Array.isArray(marker)) {
    return {
      migratedIds: strings("ids" in marker && marker.ids),
      migratedSettings: strings("settings" in marker && marker.settings),
    };
  }
  return { migratedIds: strings(marker), migratedSettings: new Set<string>() };
}

export function readExperimentLogMarker(storage: Storage | null) {
  return parseExperimentLogMarker(readExperimentLogMarkerRaw(storage));
}

export function readMigratedExperimentLogIds(storage: Storage | null): ReadonlySet<string> {
  return readExperimentLogMarker(storage).migratedIds;
}

export function planExperimentLogMigration(input: {
  readonly entries: ReadonlyArray<ExperimentMemoryEntry>;
  readonly autoInjectByProject: Readonly<Record<string, boolean>>;
  readonly migratedIds: ReadonlySet<string>;
  readonly migratedSettings: ReadonlySet<string>;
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
    const migrateSettings =
      input.autoInjectByProject[key] === false &&
      !input.migratedSettings.has(settingsKey(environmentId, projectId));
    if (!entries.length && !migrateSettings) continue;
    let start = 0;
    do {
      batches.push({
        environmentId,
        projectId,
        entries: entries.slice(start, start + limit),
        ...(start === 0 && migrateSettings ? { autoInject: false } : {}),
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
  let markerSaveError = false;
  for (const planned of plan.batches) {
    const key = settingsKey(planned.environmentId, planned.projectId);
    let batch = planned;
    // A stale plan or unreadable marker must not undo a later re-enable.
    if (planned.autoInject === false) {
      const raw = readExperimentLogMarkerRaw(storage);
      if (raw === undefined) markerSaveError = true;
      if (raw === undefined || parseExperimentLogMarker(raw).migratedSettings.has(key)) {
        if (!planned.entries.length) continue;
        const { autoInject: _, ...entriesOnly } = planned;
        batch = entriesOnly;
      }
    }
    let result: ExperimentLogImportResult;
    try {
      result = await input.importBatch(batch);
    } catch (error) {
      failedBatches.push({ batch, error: error instanceof Error ? error.message : String(error) });
      continue;
    }
    importedCount += result.importedIds.length;
    skippedCount += result.skippedIds.length;
    rejected.push(...result.rejected);
    if (!result.importedIds.length && !result.skippedIds.length && batch.autoInject !== false) {
      continue;
    }

    const raw = readExperimentLogMarkerRaw(storage);
    if (!storage || raw === undefined) {
      markerSaveError = true;
      continue;
    }
    const { migratedIds, migratedSettings } = parseExperimentLogMarker(raw);
    for (const id of result.importedIds) migratedIds.add(id);
    for (const id of result.skippedIds) migratedIds.add(id);
    if (batch.autoInject === false) migratedSettings.add(key);
    try {
      storage.setItem(
        EXPERIMENT_LOG_MIGRATED_KEY,
        JSON.stringify({
          ids: [...migratedIds],
          settings: [...migratedSettings],
        }),
      );
    } catch {
      markerSaveError = true;
    }
  }
  return {
    importedCount,
    skippedCount,
    rejected,
    unmapped,
    ambiguous,
    failedBatches,
    markerSaveError,
  };
}
