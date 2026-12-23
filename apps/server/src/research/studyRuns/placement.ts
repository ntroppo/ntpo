import type { ResearchPlacementPolicy, ResearchStudyTargetSpec } from "@ntpo/contracts";
import { studyCopy, type StudyLocale } from "./studyCopy.ts";

export type RefusalCode = keyof ReturnType<typeof studyCopy>["refusal"];

export interface PlacementNeed {
  readonly runtime: string;
  readonly data: string;
  readonly cpuMilli: number;
  readonly ramBytes: number;
  readonly wallMs: number;
  readonly amount: number;
  readonly available: number;
}

export interface PlacementCandidate {
  readonly target: ResearchStudyTargetSpec;
  readonly active: number;
  readonly studyActive: number;
}

export interface PlacementConsidered {
  readonly targetId: string;
  readonly refusal: RefusalCode | null;
  readonly freeSlots: number;
  readonly tier: number;
  readonly estimateMs: number | null;
}

export interface PlacementDecision {
  readonly policy: ResearchPlacementPolicy;
  readonly rule: string;
  readonly order: ReadonlyArray<string>;
  readonly selected: string | null;
  readonly considered: ReadonlyArray<PlacementConsidered>;
  readonly reason: string;
}

export const DEFAULT_NEED = {
  runtime: "sh",
  data: "local-workspace",
  cpuMilli: 1000,
  ramBytes: 268435456,
  wallMs: 30000,
} as const;

const refusalOf = (candidate: PlacementCandidate, need: PlacementNeed): RefusalCode | null => {
  const t = candidate.target;
  if (!t.allowed) return "allowed";
  if (!t.runtimes.includes(need.runtime)) return "runtime";
  if (!t.data.includes(need.data)) return "data";
  if (candidate.active >= t.slots) return "slots";
  if (need.cpuMilli > t.cpuMilli) return "cpu";
  if (need.ramBytes > t.ramBytes) return "ram";
  if (need.wallMs > t.wallMs) return "wall";
  if (need.amount > need.available) return "budget";
  return null;
};

const byId = (a: PlacementCandidate, b: PlacementCandidate) =>
  a.target.targetId < b.target.targetId ? -1 : a.target.targetId > b.target.targetId ? 1 : 0;

const estimate = (value: number | null) => (value === null ? Number.POSITIVE_INFINITY : value);

const compare =
  (policy: ResearchPlacementPolicy) => (a: PlacementCandidate, b: PlacementCandidate) => {
    const freeA = a.target.slots - a.active;
    const freeB = b.target.slots - b.active;
    switch (policy) {
      case "fast-result":
        return (
          estimate(a.target.estimateMs) - estimate(b.target.estimateMs) ||
          a.active - b.active ||
          a.target.tier - b.target.tier ||
          byId(a, b)
        );
      case "throughput-fairness":
        return freeB - freeA || a.studyActive - b.studyActive || byId(a, b);
      case "resource-saving":
        return a.target.tier - b.target.tier || a.target.cpuMilli - b.target.cpuMilli || byId(a, b);
    }
  };

export const place = (
  policy: ResearchPlacementPolicy,
  candidates: ReadonlyArray<PlacementCandidate>,
  need: PlacementNeed,
  locale: StudyLocale,
): PlacementDecision => {
  const copy = studyCopy(locale);
  const rule = copy.placementRule[policy];
  const considered = candidates.map((candidate) => ({
    targetId: candidate.target.targetId,
    refusal: refusalOf(candidate, need),
    freeSlots: Math.max(0, candidate.target.slots - candidate.active),
    tier: candidate.target.tier,
    estimateMs: candidate.target.estimateMs,
  }));
  const ready = candidates
    .filter((candidate) => refusalOf(candidate, need) === null)
    .sort(compare(policy));
  const first = ready[0];
  const refused = considered.flatMap((c) =>
    c.refusal === null ? [] : [c.targetId + " " + copy.refusal[c.refusal]],
  );
  const excluded = refused.length > 0 ? copy.placementExcluded(refused.join("; ")) : "";
  const reason = first
    ? copy.placementChosen(
        rule,
        first.target.label,
        first.target.slots - first.active,
        first.target.slots,
        first.target.tier,
        first.target.estimateMs,
      ) + excluded
    : copy.placementNone(rule) + excluded;
  return {
    policy,
    rule,
    order: ready.map((candidate) => candidate.target.targetId),
    selected: first?.target.targetId ?? null,
    considered,
    reason: reason.slice(0, 500),
  };
};
