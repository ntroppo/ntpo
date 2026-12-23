import { useSyncExternalStore } from "react";
import type { WatchCandidate } from "../../../../../packages/research-workbench-core/src/model";
import { invoke } from "./client";
import { tr } from "./translations";

let snapshots = new Map<string, WatchCandidate>();
const listeners = new Set<() => void>();
let unsubscribe: (() => void) | undefined;
let generation = 0;
function notify() {
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  if (!window.reviewBridge?.onWatchChanged) return () => {};
  listeners.add(listener);
  if (listeners.size === 1) {
    const request = ++generation;
    const received = new Set<string>();
    unsubscribe = window.reviewBridge.onWatchChanged((candidate) => {
      received.add(candidate.projectId);
      snapshots = new Map(snapshots).set(candidate.projectId, candidate);
      notify();
    });
    void invoke<WatchCandidate[]>("*", 0, "watch.scan")
      .then((result) => {
        if (!result.ok || generation !== request) return;
        const next = new Map(result.data.map((c) => [c.projectId, c]));
        for (const id of received) {
          const live = snapshots.get(id);
          if (live) next.set(id, live);
        }
        snapshots = next;
        notify();
      })
      .catch(() => {});
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      generation++;
      unsubscribe?.();
      snapshots = new Map();
    }
  };
}
const getSnapshot = () => snapshots;
export function useLocalWatch() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
export function watchBytes(n: number) {
  return n >= 1048576
    ? (n / 1048576).toFixed(1) + " MB"
    : n >= 1024
      ? Math.ceil(n / 1024) + " KB"
      : n + " B";
}
export function watchTitle(candidate: WatchCandidate) {
  const file =
    candidate.files.find((f) => /\.(md|markdown|txt)$/iu.test(f.name)) ?? candidate.files[0];
  const count = candidate.files.length - 1;
  return (file?.name ?? "") + (count > 0 ? " " + tr("외 $1개").replace("$1", String(count)) : "");
}
