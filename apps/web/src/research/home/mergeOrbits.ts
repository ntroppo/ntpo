import type { Project } from "../../../../../packages/research-workbench-core/src/model";
import {
  rankOrbits,
  type ResearchLoopOrbit as Orbit,
} from "../../../../../packages/research-workbench-core/src/loop";
type Scope = Pick<
  Project,
  "linkedProjectId" | "linkedStudyId" | "linkedReportId" | "linkedEnvironmentId"
>;
export type UnifiedOrbit = Orbit & { companion?: Orbit };
export function linkedRun<
  T extends {
    projectId: string;
    execution?: { environmentId?: string; studyId?: string } | undefined;
  },
>(p: Scope, runs: readonly T[]) {
  if (p.linkedReportId || !p.linkedProjectId) return;
  const matches = runs.filter(
    (r) =>
      r.projectId === p.linkedProjectId &&
      (!p.linkedEnvironmentId || p.linkedEnvironmentId === r.execution?.environmentId) &&
      (!p.linkedStudyId || p.linkedStudyId === r.execution?.studyId),
  );
  return matches.length === 1 ? matches[0] : undefined;
}
export function mergeOrbits(
  reviews: readonly { project: Scope; orbit: Orbit }[],
  runs: readonly Orbit[],
): UnifiedOrbit[] {
  const remaining = new Set(runs);
  const cards = reviews.map(({ project: p, orbit: review }): UnifiedOrbit => {
    const run = linkedRun(p, runs);
    if (!run || !remaining.delete(run)) return review;
    const [main, companion] =
      rankOrbits(review, run) <= 0 ? ([review, run] as const) : ([run, review] as const);
    return {
      ...main,
      companion,
      waitingForTeam: !!review.waitingForTeam,
      primary: run.primary || review.primary,
    };
  });
  return [...cards, ...remaining].sort(rankOrbits);
}
