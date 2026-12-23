// @effect-diagnostics globalDate:off - Record the actual time of explicit Fleet reads.
import type { DesktopTmuxRequest, DesktopTmuxResult } from "@ntpo/contracts";
import type { Observation } from "../../../../packages/research-workbench-core/src/execution.ts";
import { lastGpuTable } from "../../../../packages/research-workbench-core/src/tmuxGpu.ts";
import { readLoops, saveLoops, loopToken } from "../loopSnapshot.ts";

// Keep only bounded metadata from successful reads, never terminal content.
const cache = new Map<string, Map<string, Observation>>();
export function observe(
  file: string,
  { alias, pane }: DesktopTmuxRequest,
  result: DesktopTmuxResult,
) {
  if (result.kind === "error") return;
  const checked = Date.now();
  const previous = cache.get(alias);
  const current = new Map<string, Observation>();
  if (result.kind === "list") {
    for (const p of result.panes) {
      current.set(p.key, {
        alias,
        key: p.key,
        name: p.name,
        checked,
        state: p.dead ? "ended" : /^(?:ba|z|fi|da|k)?sh$/u.test(p.command) ? "idle" : "active",
        gpu: [],
        gpuDate: null,
      });
    }
    cache.delete(alias);
    cache.set(alias, current);
    if (cache.size > 16) cache.delete(cache.keys().next().value ?? "");
  } else {
    const snap = pane && previous?.get(pane);
    if (!snap) return;
    const table = lastGpuTable(result.screen);
    const updated = {
      ...snap,
      checked,
      gpu:
        table?.cards
          .slice(0, 32)
          .map((g) => Number(g.load))
          .filter((n) => n <= 100) ?? [],
      gpuDate: table?.date ?? null,
    };
    current.set(snap.key, updated);
    previous?.set(snap.key, updated);
  }
  const rows = readLoops(file);
  let changed = false;
  for (const row of rows) {
    const old = row.observation;
    if (!old || old.alias !== alias || (pane !== undefined && old.key !== pane)) continue;
    const found = current.get(old.key);
    row.observation = found
      ? result.kind === "list"
        ? { ...found, gpu: old.gpu, gpuDate: old.gpuDate }
        : found
      : { ...old, checked, state: "ended" };
    changed = true;
  }
  if (changed) saveLoops(file, rows);
}
export function listPins(file: string) {
  return readLoops(file).map((r) => ({
    token: loopToken(r),
    title: r.title + " · " + r.environmentId + " / " + r.projectId + " · " + r.studyId,
    ...(r.observation ? { observation: r.observation } : {}),
  }));
}
export function pinLoop(file: string, token: string, alias: string, key: string | null) {
  const rows = readLoops(file);
  const row = rows.find((r) => loopToken(r) === token);
  if (!row) return false;
  if (key === null) {
    if (row.observation?.alias !== alias) return false;
    delete row.observation;
  } else {
    const snapshot = cache.get(alias)?.get(key);
    if (!snapshot || snapshot.state === "ended") return false;
    row.observation = snapshot;
  }
  return saveLoops(file, rows);
}
