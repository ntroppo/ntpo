import type { ResearchStudyRun, ResearchStudyState } from "@ntpo/contracts";

// A remote worker can still say "running" after its supervisor stopped responding.
export function confirmedRunning(run: ResearchStudyRun) {
  return (
    run.status === "running" &&
    run.execution !== "unknown" &&
    run.transportState !== "disconnected" &&
    run.transportState !== "supervisor_gone" &&
    run.transportState !== "start_unconfirmed"
  );
}

export function latestFinished(state: ResearchStudyState) {
  let latest: ResearchStudyRun | undefined;
  for (const run of state.runs) {
    if (run.finishedAt != null && (!latest || run.finishedAt > (latest.finishedAt ?? 0)))
      latest = run;
  }
  return latest;
}

export function runMachine(state: ResearchStudyState, run: ResearchStudyRun) {
  const target = state.targets?.find((t) => t.targetId === run.targetId);
  return (
    target?.sshHost || (run.targetMode === "ssh" ? (target?.label ?? run.targetId) : undefined)
  );
}
