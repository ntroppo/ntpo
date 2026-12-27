import { useSyncExternalStore } from "react";

import {
  EXPERIMENT_LOG_MIGRATED_KEY,
  parseExperimentLogMarker,
  readExperimentLogMarkerRaw,
} from "./experimentLogMigration";
import type { ExperimentMemoryEntry } from "./experimentMemoryModel";
import {
  browserStorage,
  selectProjectExperimentMemories,
  useExperimentMemoryStore,
} from "./experimentMemoryStore";

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === EXPERIMENT_LOG_MIGRATED_KEY || event.key === null) listener();
  };
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

const migratedMarker = () => readExperimentLogMarkerRaw(browserStorage());

/** The browser reports storage changes to other tabs only, so this tab calls it after a migration. */
export function notifyExperimentLogMigrated() {
  for (const listener of listeners) listener();
}

/** Records only this browser has. Empty while the project's log lives here anyway. */
export function useUnmigratedExperimentMemories(
  projectId: string,
  mode: "server" | "local",
): ReadonlyArray<ExperimentMemoryEntry> {
  const entries = useExperimentMemoryStore((state) => state.entries);
  const marker = useSyncExternalStore(subscribe, migratedMarker, () => null);
  if (mode === "local") return [];
  const own = selectProjectExperimentMemories(entries, projectId);
  const { migratedIds } = parseExperimentLogMarker(marker);
  return own.filter((entry) => !migratedIds.has(entry.id));
}
