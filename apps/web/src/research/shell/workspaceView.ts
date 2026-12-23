import { readPosition, writePosition } from "./readingPosition";
import { useSyncExternalStore } from "react";

export type WorkspaceView = "chat" | "report" | "terminal";

export const WORKSPACE_VIEWS: ReadonlyArray<WorkspaceView> = ["chat", "report", "terminal"];

const MAX_THREADS = 128;
const LAST_VIEW = "ntpo:last-study-view:v1";
const views = new Map<string, WorkspaceView>();
// Keep the v1 launch target while remembering each tab independently.
function rememberView(threadKey: string, view: WorkspaceView) {
  if (view === "terminal") return;
  writePosition("view:" + threadKey, view);
  try {
    window.localStorage.setItem(LAST_VIEW, view + ":" + threadKey);
  } catch {
    // The in-memory selection still works without storage.
  }
}

export function restoreWorkspaceView(threadKey: string) {
  if (views.has(threadKey)) return;
  try {
    const value = window.localStorage.getItem(LAST_VIEW);
    if (value === "chat:" + threadKey) views.set(threadKey, "chat");
    if (value === "report:" + threadKey) views.set(threadKey, "report");
  } catch {
    // Fall back to the normal initial view.
  }
}

const listeners = new Set<() => void>();

export function setWorkspaceView(threadKey: string, view: WorkspaceView): void {
  rememberView(threadKey, view);
  if (views.get(threadKey) === view) return;
  views.delete(threadKey);
  views.set(threadKey, view);
  if (views.size > MAX_THREADS) {
    const oldest = views.keys().next().value;
    if (oldest !== undefined) views.delete(oldest);
  }
  for (const listener of listeners) listener();
}

export function chosenWorkspaceView(threadKey: string): WorkspaceView | null {
  return views.get(threadKey) ?? null;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useChosenWorkspaceView(threadKey: string): WorkspaceView | null {
  const read = () => {
    const selected = chosenWorkspaceView(threadKey);
    if (selected) return selected;
    const view = readPosition("view:" + threadKey);
    return view === "chat" || view === "report" ? view : null;
  };
  return useSyncExternalStore(subscribe, read, read);
}

export function nextTabIndex(current: number, key: string, count: number): number | null {
  if (key === "ArrowRight") return (current + 1) % count;
  if (key === "ArrowLeft") return (current - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}
