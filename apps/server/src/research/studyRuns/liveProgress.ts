import type { ResearchLiveProgress } from "@ntpo/contracts";
import type { ChainStatus } from "./chainScript.ts";
import { extractStepMetric, type RunFacts } from "./studyChecks.ts";

// The atomic progress marker counts successfully closed samples. Never read a
// partial line, provisional stdout, or an incompatible unit as a measurement.
export function liveProgress(
  status: ChainStatus,
  facts: Pick<RunFacts, "metricUnit" | "samples" | "hasFollowUp">,
  key: string,
): ResearchLiveProgress | null {
  const marker = status.progress;
  if (!marker || marker.totalSamples !== (facts.samples ?? 1) || status.done || status.cancelled)
    return null;
  const read = (step: 1 | 2) => {
    const source = status.steps[step];
    if (!source || step > marker.currentStep) return null;
    const completed = step === marker.currentStep ? marker.completedSamples : marker.totalSamples;
    if (!completed || (step < marker.currentStep && source.code !== 0)) return null;
    let snapshot = source;
    if (marker.totalSamples > 1) {
      const lines = (source.samplesJsonl ?? "").split("\n");
      if (lines.length <= completed) return null;
      snapshot = { ...source, samplesJsonl: lines.slice(0, completed).join("\n") + "\n" };
    }
    const { value, unit } = extractStepMetric(snapshot, key, { ...facts, samples: completed });
    if (unit && unit.trim().toLowerCase() !== facts.metricUnit.trim().toLowerCase()) return null;
    return Number.isFinite(value) ? value : null;
  };
  const hasFollowUp = facts.hasFollowUp && !status.followUpSkipped;
  const last = hasFollowUp ? 3 : 2;
  const reviewing = marker.currentStep === last && status.steps[last]?.code === 0;
  return { ...marker, hasFollowUp, reviewing, partialBaseline: read(1), partialCondition: read(2) };
}
