import { create } from "zustand";

import { randomUUID } from "~/lib/utils";

export const PINNED_VISUALS_STORAGE_KEY = "ntpo.pinnedVisuals.v1";
export const MAX_PINNED_VISUALS = 50;

export type PinnedVisualKind = "chart" | "svg";

export interface PinnedVisualItem {
  readonly id: string;
  readonly kind: PinnedVisualKind;
  readonly title: string;
  readonly code: string;
  readonly language: string;
  /** Epoch milliseconds. */
  readonly pinnedAt: number;
  readonly studyKey?: string;
  readonly projectKey?: string;
}

export type PinnedVisualInput = Omit<PinnedVisualItem, "id" | "pinnedAt">;

interface PinnedVisualsState {
  /** Newest first. */
  readonly items: ReadonlyArray<PinnedVisualItem>;
  /** Returns false, leaving the pins unchanged, when the browser has no room to save the item. */
  readonly pinVisual: (item: PinnedVisualInput) => boolean;
  readonly unpinVisual: (id: string) => void;
  readonly unpinByKey: (kind: PinnedVisualKind, code: string) => void;
  readonly isVisualPinned: (kind: PinnedVisualKind, code: string) => boolean;
  readonly clearPinnedVisuals: () => void;
}

function readItem(raw: unknown): PinnedVisualItem | null {
  if (raw === null || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const { id, kind, title, code, language, pinnedAt, studyKey, projectKey } = row;
  if (kind !== "chart" && kind !== "svg") return null;
  if (typeof id !== "string" || typeof code !== "string" || typeof title !== "string") return null;
  if (typeof language !== "string" || typeof pinnedAt !== "number") return null;
  return {
    id,
    kind,
    title,
    code,
    language,
    pinnedAt,
    ...(typeof studyKey === "string" ? { studyKey } : {}),
    ...(typeof projectKey === "string" ? { projectKey } : {}),
  };
}

// Reading `window.localStorage` itself throws when the browser blocks site data.
function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function loadItems(): ReadonlyArray<PinnedVisualItem> {
  try {
    const parsed: unknown = JSON.parse(
      browserStorage()?.getItem(PINNED_VISUALS_STORAGE_KEY) ?? "[]",
    );
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(readItem)
      .filter((item) => item !== null)
      .slice(0, MAX_PINNED_VISUALS);
  } catch {
    return [];
  }
}

function saveItems(items: ReadonlyArray<PinnedVisualItem>): boolean {
  const storage = browserStorage();
  if (!storage) return true;
  try {
    if (items.length === 0) storage.removeItem(PINNED_VISUALS_STORAGE_KEY);
    else storage.setItem(PINNED_VISUALS_STORAGE_KEY, JSON.stringify(items));
    return true;
  } catch {
    return false;
  }
}

/** A project's pins, plus pins that recorded no project. Every pin without a project given. */
export function pinnedVisualsFor(
  items: ReadonlyArray<PinnedVisualItem>,
  projectKey: string | undefined,
): ReadonlyArray<PinnedVisualItem> {
  return items.filter(
    (item) =>
      projectKey === undefined || item.projectKey === undefined || item.projectKey === projectKey,
  );
}

export const usePinnedVisualsStore = create<PinnedVisualsState>((set, get) => {
  const keep = (predicate: (item: PinnedVisualItem) => boolean) => {
    const items = get().items.filter(predicate);
    saveItems(items);
    set({ items });
  };
  return {
    items: loadItems(),
    pinVisual: (input) => {
      const matches = (item: PinnedVisualItem) =>
        item.kind === input.kind && item.code === input.code;
      const { items } = get();
      const pinned = {
        ...input,
        id: items.find(matches)?.id ?? randomUUID(),
        pinnedAt: Date.now(),
      };
      const next = [pinned, ...items.filter((item) => !matches(item))].slice(0, MAX_PINNED_VISUALS);
      if (!saveItems(next)) return false;
      set({ items: next });
      return true;
    },
    unpinVisual: (id) => keep((item) => item.id !== id),
    unpinByKey: (kind, code) => keep((item) => item.kind !== kind || item.code !== code),
    isVisualPinned: (kind, code) =>
      get().items.some((item) => item.kind === kind && item.code === code),
    clearPinnedVisuals: () => keep(() => false),
  };
});

// Without this, a second tab would write its stale list over pins made here.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === PINNED_VISUALS_STORAGE_KEY || event.key === null) {
      usePinnedVisualsStore.setState({ items: loadItems() });
    }
  });
}
