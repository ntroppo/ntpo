import { calculate, convert, type Metric } from "./metricMath.ts";
export type Question = "latency" | "accuracy" | "loss" | "general";
export const labels: Record<string, string> = {
  dataset: "데이터/표본",
  scope: "측정 범위",
  model: "방법/모델",
  stat: "통계량",
  batch: "배치",
  repetition: "반복 단위",
  device: "장비",
  warmup: "워밍업",
  depth: "깊이 비용",
  mask: "평가 집합",
  definition: "평가 기준",
  scale: "척도",
  unit: "단위",
  direction: "개선 방향",
};
export function controls(kind: Question) {
  if (kind === "general") return ["dataset", "model", "stat", "scope", "repetition"];
  // Batch size only means something for model runs, so only the ML questions require it.
  const runs = ["dataset", "model", "stat", "scope", "batch", "repetition"];
  if (kind === "latency") return [...runs, "device", "warmup", "depth"];
  return [...runs, "mask", "definition", "scale"];
}
const missing = (x: string) => !x || /^(?:unknown|null|n\/a|미기록|미상|-)$/iu.test(x);
export function compare(kind: Question, base: Metric, candidates: Metric[], vary: string[]) {
  if (
    !["general", "latency", "accuracy", "loss"].includes(kind) ||
    !candidates.length ||
    candidates.length > 5
  )
    throw Error("INVALID_COMPARISON");
  return candidates.map((candidate) => {
    const checks = [...controls(kind), "unit", "direction"].map((key) => {
      const field = (m: Metric) =>
        key === "unit"
          ? m.unit
          : key === "direction"
            ? m.direction
            : (m.conditions[key] ?? "").trim();
      const a = field(base),
        b = field(candidate);
      const intentional = key !== "unit" && key !== "direction" && vary.includes(key);
      const match = key === "unit" ? convert(candidate.value, b, a) !== null : a === b;
      const state =
        missing(a) || missing(b)
          ? "unrecorded"
          : match
            ? "match"
            : intentional
              ? "intentional_diff"
              : "mismatch";
      return { key, a, b, state };
    });
    const status = checks.some((c) => c.state === "mismatch")
      ? "incompatible"
      : checks.some((c) => c.state === "unrecorded")
        ? "incomplete"
        : "comparable";
    return {
      status,
      checks,
      math: status === "comparable" ? calculate(base, candidate) : null,
    } as const;
  });
}
export type Decision = "supported" | "needs_evidence" | "rejected";
export type ClaimKind = "observation" | "comparison" | "causal" | "generalization";
export function checkDecision(data: {
  status: Decision;
  kind: ClaimKind;
  scope: string;
  reason: string;
  support: number;
  counter: number;
  questions: number;
  control: boolean;
  comparisons: readonly string[];
}) {
  if (data.status === "supported") {
    if (
      (data.kind === "comparison" && !data.comparisons.length) ||
      data.comparisons.some((s) => s !== "comparable")
    )
      throw Error("INCOMPARABLE_PAIR");
    if (data.counter) throw Error("UNRESOLVED_COUNTER");
    if (!data.support || !data.scope.trim() || (data.kind === "causal" && !data.control))
      throw Error("MISSING_SUPPORT");
  } else if (data.status === "needs_evidence") {
    if (!data.questions) throw Error("QUESTION_REQUIRED");
  } else if (data.status === "rejected") {
    if (!data.counter && !data.reason.trim()) throw Error("REASON_REQUIRED");
  } else throw Error("INVALID_DECISION");
}
