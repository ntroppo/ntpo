import { useSyncExternalStore } from "react";
import type { Home } from "../../../../../packages/research-workbench-core/src/model";
import { invoke } from "./client";

let rows: Home[] = [];
const listeners = new Set<() => void>();
let generation = 0;
export function publishReviews(next: Home[]) {
  generation++;
  rows = next;
  for (const notify of listeners) notify();
}
export async function reloadReviews() {
  if (!window.reviewBridge) return;
  const id = ++generation;
  const result = await invoke<Home[]>("home", 0, "projects.home");
  if (id === generation && result.ok) publishReviews(result.data);
}
function subscribe(notify: () => void) {
  listeners.add(notify);
  if (listeners.size === 1) void reloadReviews().catch(() => {});
  return () => {
    listeners.delete(notify);
  };
}
export function useReviews() {
  return useSyncExternalStore(
    subscribe,
    () => rows,
    () => rows,
  );
}
