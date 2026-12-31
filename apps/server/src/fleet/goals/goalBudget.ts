import type { OrchestrationV2ProviderTurn } from "@ntpo/contracts";

import type { SlotObservation } from "./goalPlan.ts";
import type { WorkerRecord } from "./GoalStore.ts";
import { ORPHAN_SLOT_BASE } from "./goalWorkers.ts";

export function providerTokens(
  turns: ReadonlyArray<Pick<OrchestrationV2ProviderTurn, "tokenUsage" | "turnTokenUsage">>,
) {
  let total: number | null = null;
  for (const { tokenUsage, turnTokenUsage } of turns) {
    // Turn usage already includes cached input and reasoning output. Context usage is a fallback.
    const count =
      turnTokenUsage?.inputTokens !== undefined && turnTokenUsage.outputTokens !== undefined
        ? turnTokenUsage.inputTokens + turnTokenUsage.outputTokens
        : tokenUsage?.usedTokens;
    if (count !== undefined) total = (total ?? 0) + count;
  }
  return total;
}

function observedTokens(worker: WorkerRecord, seen: SlotObservation | undefined) {
  const count = seen?.kind === "seen" ? seen.tokens : null;
  return count == null || count <= (worker.tokens ?? -1) ? worker : { ...worker, tokens: count };
}

export function measureAttempts(
  previous: ReadonlyArray<WorkerRecord>,
  observations: ReadonlyMap<number, SlotObservation>,
  prior: number | null,
) {
  let totalTokens = prior;
  let recorded = 0;
  const workers = previous.map((worker) => {
    const measured = observedTokens(worker, observations.get(worker.slot));
    if (measured.tokens != null) {
      recorded += measured.tokens;
      totalTokens = (totalTokens ?? 0) + measured.tokens - (worker.tokens ?? 0);
    }
    return measured;
  });
  return { workers, totalTokens: totalTokens === null ? null : Math.max(totalTokens, recorded) };
}

// Keep the meter on the old thread when a slot is replaced. Otherwise repairWorkers rebuilds
// that thread from its launch receipt as an orphan with no record of the tokens already charged.
export function retainReplacedAttempts(
  previous: ReadonlyArray<WorkerRecord>,
  observations: ReadonlyMap<number, SlotObservation>,
  workers: Map<number, WorkerRecord>,
) {
  let slot = Math.max(ORPHAN_SLOT_BASE - 1, ...workers.keys());
  for (const old of previous) {
    if (old.threadId === null || old.threadId === workers.get(old.slot)?.threadId) continue;
    const measured = observedTokens(old, observations.get(old.slot));
    if (measured.tokens == null) continue;
    slot += 1;
    workers.set(slot, {
      ...measured,
      slot,
      target: null,
      note: "An earlier attempt of slot " + old.slot + ".",
    });
  }
}
