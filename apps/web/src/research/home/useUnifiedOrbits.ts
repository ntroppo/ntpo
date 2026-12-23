import { useSyncExternalStore } from "react";
import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import { executionOrbit } from "../../../../../packages/research-workbench-core/src/execution";
import { type ResearchLoopOrbit as Orbit } from "../../../../../packages/research-workbench-core/src/loop";
import { mergeOrbits } from "./mergeOrbits";
import { invoke } from "../workbench/client";
import { useReviews, reloadReviews } from "../workbench/directory";
import { studySnapshot } from "./studyOrbit";
import type { HomeStudy } from "./useHomeStudies";

let cached: Orbit[] = [];
const listeners = new Set<() => void>();
let generation = 0;
async function refreshPins() {
  if (!window.reviewBridge) return;
  const n = ++generation;
  const result = await invoke<Orbit[]>("home", 0, "loops.snapshot");
  if (n !== generation || !result.ok) return;
  cached = result.data;
  for (const notify of listeners) notify();
}
export function refreshOrbits() {
  void Promise.all([refreshPins(), reloadReviews()]).catch(() => {});
}
function subscribe(notify: () => void) {
  listeners.add(notify);
  if (listeners.size === 1) refreshOrbits();
  return () => {
    listeners.delete(notify);
  };
}
const getPins = () => cached;
function identity(o: Orbit) {
  return JSON.stringify([o.execution?.environmentId, o.projectId, o.execution?.studyId]);
}
export function useUnifiedOrbits(
  entries: readonly HomeStudy[],
  checked: number | null,
  archive = false,
  scoped = false,
) {
  const saved = useSyncExternalStore(subscribe, getPins, getPins);
  useLiveRefresh(refreshOrbits, { key: "research-orbits", intervalMs: 20000 });
  const reviews = useReviews().filter((row) => row.project.archived === archive);
  const pins = new Map(saved.map((o) => [identity(o), o]));
  const current = entries.flatMap(({ state, project }) => {
    const s = studySnapshot(state, project.environmentId, checked ?? 0, archive);
    if (!s || s.projectId !== project.id) return [];
    const orbit = executionOrbit(s);
    const key = identity(orbit);
    const pin = pins.get(key)?.execution?.observation;
    if (orbit.execution && pin) orbit.execution.observation = pin;
    return [orbit];
  });
  return mergeOrbits(reviews, current).filter(
    (o) => !scoped || o.execution || o.companion?.execution,
  );
}
