import type { StudyView } from "@ntpo/contracts";
import {
  verifyArithmeticReaggregation,
  type VerificationCheckItem,
} from "../../../../../packages/research-workbench-core/src/verificationProtocol.ts";

type Comparison = StudyView["material"]["comparison"];
export type MeanSide = "baseline" | "condition";

export const meanLabel: Record<MeanSide, readonly [en: string, ko: string]> = {
  baseline: ["Baseline mean", "기준 평균"],
  condition: ["Experiment mean", "실험 평균"],
};

/** Recomputes a reported mean, or returns null when the report lacks the samples to do it. */
export function reaggregateMean(
  side: MeanSide,
  row: Comparison[MeanSide],
): VerificationCheckItem | null {
  const samples = row?.samples ?? [];
  // Reports keep at most 20 samples, so a mean over more cannot be recomputed from them.
  if (!row || row.value === null || !samples.length || (row.sampleCount ?? 0) > samples.length)
    return null;
  return verifyArithmeticReaggregation({
    checkId: `${side}_reaggregation`,
    reported: row.value,
    samples,
    stat: "mean",
    reportedUnit: row.unit,
    sampleUnit: row.unit,
  });
}

export const shownValue = (value: number | string) =>
  typeof value === "number" ? String(Number(value.toPrecision(8))) : value;

/** One sentence for each reported mean that its own samples contradict. */
export function meanMismatches(comparison: Comparison, ko: boolean): string[] {
  return (["baseline", "condition"] as const).flatMap((side) => {
    const item = reaggregateMean(side, comparison[side]);
    if (item?.status !== "FAIL" || item.computed == null || item.expected == null) return [];
    const unit = comparison[side]?.unit ?? "";
    const suffix = unit === "%" ? "%" : ` ${unit}`;
    const reported = shownValue(item.expected) + suffix;
    const recomputed = shownValue(item.computed) + suffix;
    return ko
      ? `${meanLabel[side][1]}: 보고값 ${reported}, 표본 계산값 ${recomputed}`
      : `${meanLabel[side][0]}: reported ${reported}, samples give ${recomputed}`;
  });
}
