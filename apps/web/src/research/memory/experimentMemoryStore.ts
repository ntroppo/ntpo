import { create } from "zustand";

import { randomUUID } from "~/lib/utils";
import { type ExperimentMemoryEntry, newestFirst } from "./experimentMemoryModel";

export const EXPERIMENT_MEMORY_STORAGE_KEY = "ntpo.experimentMemory.v1";

export type ExperimentMemoryInput = Omit<ExperimentMemoryEntry, "id" | "createdAt">;
/** An empty string clears an optional field. */
export type ExperimentMemoryPatch = Partial<Omit<ExperimentMemoryInput, "projectKey">>;

interface SavedMemory {
  /** Newest first. */
  readonly entries: ReadonlyArray<ExperimentMemoryEntry>;
  /** Projects without a choice inject. */
  readonly autoInjectByProject: Readonly<Record<string, boolean>>;
}

/** A change the browser could not save is not applied, and `saveError` stays true until one is. */
interface ExperimentMemoryState extends SavedMemory {
  readonly saveError: boolean;
  /** Returns null when the title is blank or the browser has no room. */
  readonly addEntry: (input: ExperimentMemoryInput) => ExperimentMemoryEntry | null;
  /** Returns false when nothing changed: no such entry, a blank title, or no room. */
  readonly updateEntry: (id: string, patch: ExperimentMemoryPatch) => boolean;
  readonly removeEntry: (id: string) => boolean;
  readonly toggleDoNotRetry: (id: string) => boolean;
  readonly setAutoInject: (projectKey: string, enabled: boolean) => boolean;
  readonly isAutoInjectEnabled: (projectKey: string) => boolean;
  /** Removes the project's entries and keeps its auto-inject choice. */
  readonly clearProject: (projectKey: string) => boolean;
  /** Writes what is already here once more, which clears `saveError` when the browser has room again. */
  readonly retrySave: () => boolean;
}

const OPTIONAL_FIELDS = [
  "hypothesis",
  "change",
  "result",
  "lesson",
  "serverLabel",
  "threadId",
] as const;

function readEntry(raw: unknown): ExperimentMemoryEntry | null {
  if (raw === null || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const { id, projectKey, verdict, doNotRetry, title, createdAt } = row;
  if (verdict !== "success" && verdict !== "failure" && verdict !== "hold") return null;
  if (typeof id !== "string" || typeof projectKey !== "string") return null;
  if (typeof title !== "string" || !title.trim()) return null;
  if (typeof doNotRetry !== "boolean" || typeof createdAt !== "string") return null;
  const optional: Partial<Record<(typeof OPTIONAL_FIELDS)[number], string>> = {};
  for (const field of OPTIONAL_FIELDS) {
    const value = row[field];
    if (typeof value === "string" && value.trim()) optional[field] = value.trim();
  }
  return { id, projectKey, verdict, doNotRetry, title: title.trim(), createdAt, ...optional };
}

// Reading `window.localStorage` itself throws when the browser blocks site data.
export function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function loadMemory(): SavedMemory {
  try {
    const parsed: unknown = JSON.parse(
      browserStorage()?.getItem(EXPERIMENT_MEMORY_STORAGE_KEY) ?? "{}",
    );
    const { entries, autoInjectByProject } = (parsed ?? {}) as Record<string, unknown>;
    return {
      entries: Array.isArray(entries)
        ? entries.map(readEntry).filter((entry) => entry !== null)
        : [],
      autoInjectByProject: Object.fromEntries(
        Object.entries(autoInjectByProject ?? {}).filter(
          (choice): choice is [string, boolean] => typeof choice[1] === "boolean",
        ),
      ),
    };
  } catch {
    return { entries: [], autoInjectByProject: {} };
  }
}

function saveMemory(memory: SavedMemory): boolean {
  const storage = browserStorage();
  if (!storage) return false;
  try {
    if (memory.entries.length === 0 && Object.keys(memory.autoInjectByProject).length === 0) {
      storage.removeItem(EXPERIMENT_MEMORY_STORAGE_KEY);
    } else {
      storage.setItem(EXPERIMENT_MEMORY_STORAGE_KEY, JSON.stringify(memory));
    }
    return true;
  } catch {
    return false;
  }
}

/** One project's entries, newest first. */
export function selectProjectExperimentMemories(
  entries: ReadonlyArray<ExperimentMemoryEntry>,
  projectKey: string,
): ReadonlyArray<ExperimentMemoryEntry> {
  return newestFirst(entries.filter((entry) => entry.projectKey === projectKey));
}

export const useExperimentMemoryStore = create<ExperimentMemoryState>((set, get) => {
  const commit = (change: Partial<SavedMemory>): boolean => {
    const { entries, autoInjectByProject } = get();
    const next = { entries, autoInjectByProject, ...change };
    const saved = saveMemory(next);
    set(saved ? { ...next, saveError: false } : { saveError: true });
    return saved;
  };
  const updateEntry = (id: string, patch: ExperimentMemoryPatch): boolean => {
    const { entries } = get();
    const current = entries.find((entry) => entry.id === id);
    const updated = current ? readEntry({ ...current, ...patch }) : null;
    if (!updated) return false;
    return commit({ entries: entries.map((entry) => (entry.id === id ? updated : entry)) });
  };
  return {
    ...loadMemory(),
    saveError: false,
    addEntry: (input) => {
      const entry = readEntry({
        ...input,
        id: randomUUID(),
        createdAt: new Date().toISOString(),
      });
      if (!entry) return null;
      const entries = [entry, ...get().entries];
      return commit({ entries }) ? entry : null;
    },
    updateEntry,
    removeEntry: (id) => commit({ entries: get().entries.filter((entry) => entry.id !== id) }),
    toggleDoNotRetry: (id) => {
      const entry = get().entries.find((candidate) => candidate.id === id);
      return entry ? updateEntry(id, { doNotRetry: !entry.doNotRetry }) : false;
    },
    setAutoInject: (projectKey, enabled) =>
      commit({ autoInjectByProject: { ...get().autoInjectByProject, [projectKey]: enabled } }),
    isAutoInjectEnabled: (projectKey) => get().autoInjectByProject[projectKey] ?? true,
    clearProject: (projectKey) =>
      commit({ entries: get().entries.filter((entry) => entry.projectKey !== projectKey) }),
    retrySave: () => commit({}),
  };
});

// Without this, a second tab would write its stale list over entries made here.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === EXPERIMENT_MEMORY_STORAGE_KEY || event.key === null) {
      useExperimentMemoryStore.setState(loadMemory());
    }
  });
}
