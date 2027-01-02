import { computeWelchComparison } from "@ntpo/shared/studyInference";
import { rounded } from "./secondaryMetrics.ts";

export const MAX_SAMPLES = 20;
const Z_POWER_80 = 0.8416212335729143;

export interface SampleGroup {
  readonly mean: number | null;
  readonly stdDev: number | null;
  readonly n: number;
}

export interface SamplePowerInput {
  readonly currentSamples: number;
  readonly baseline?: SampleGroup | undefined;
  readonly condition?: SampleGroup | undefined;
}

export interface SampleRecommendation {
  readonly nextSamples: number;
  readonly basis: "variance" | "fallback";
  /** Approximate power (0 to 1) at `nextSamples` if the observed effect and spread are real. */
  readonly estimatedConfidence?: number;
}

export const ladderNextSamples = (currentSamples: number): SampleRecommendation => ({
  nextSamples: Math.min(
    MAX_SAMPLES,
    currentSamples <= 1 ? 3 : currentSamples === 2 ? 5 : currentSamples * 2,
  ),
  basis: "fallback",
});

/** Abramowitz and Stegun 26.2.17, absolute error below 7.5e-8. */
const normalCdf = (z: number): number => {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const series =
    t *
    (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const tail = (Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI)) * series;
  return z >= 0 ? 1 - tail : tail;
};

/**
 * Smallest per-command count that gives about 80% power at a two-sided alpha of 0.05, assuming the
 * observed means and spreads hold. Critical values come from the Welch test that judges the run.
 */
export const recommendNextSamples = (input: SamplePowerInput): SampleRecommendation => {
  const { currentSamples, baseline, condition } = input;
  const fallback = ladderNextSamples(currentSamples);
  if (!baseline || !condition || baseline.mean === null || condition.mean === null) return fallback;
  // A command that prints several readings per run reports within-run spread, not run-to-run spread.
  if (currentSamples < 2 || baseline.n !== currentSamples || condition.n !== currentSamples)
    return fallback;
  if (rounded(baseline.mean) === rounded(condition.mean)) return fallback;
  const before = { mean: baseline.mean, stdDev: baseline.stdDev };
  const after = { mean: condition.mean, stdDev: condition.stdDev };

  // Standard errors between the expected t statistic and its critical value at n per command.
  const marginAt = (n: number): number | null => {
    const welch = computeWelchComparison({ ...before, n }, { ...after, n });
    if (!welch || welch.tStat === null || !(welch.se > 0)) return null;
    const margin = Math.abs(welch.tStat) - (welch.ciHigh - welch.diff) / welch.se;
    return Number.isFinite(margin) ? margin : null;
  };

  let nextSamples = Math.min(MAX_SAMPLES, currentSamples + 2);
  let margin = marginAt(nextSamples);
  while (margin !== null && margin < Z_POWER_80 && nextSamples < MAX_SAMPLES) {
    nextSamples += 1;
    margin = marginAt(nextSamples);
  }
  if (margin === null) return fallback;
  return { nextSamples, basis: "variance", estimatedConfidence: normalCdf(margin) };
};
