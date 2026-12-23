import { useSyncExternalStore } from "react";

export type FixedTab = "home" | "review";
const KEY = "ntpo:hidden-fixed-tabs";
const listeners = new Set<() => void>();

function read(): readonly FixedTab[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(value)
      ? value.filter((tab): tab is FixedTab => tab === "home" || tab === "review")
      : [];
  } catch {
    return [];
  }
}
let hidden = typeof window === "undefined" ? [] : read();

function publish(next: readonly FixedTab[]) {
  hidden = next;
  try {
    if (next.length) window.localStorage.setItem(KEY, JSON.stringify(next));
    else window.localStorage.removeItem(KEY);
  } catch {
    // The window keeps its in-memory choice when storage is unavailable.
  }
  for (const listener of listeners) listener();
}

export function useHiddenFixedTabs() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => hidden,
    () => hidden,
  );
}

export function setFixedTabHidden(tab: FixedTab, hide: boolean) {
  if (hidden.includes(tab) === hide) return;
  publish(hide ? [...hidden, tab] : hidden.filter((item) => item !== tab));
}
