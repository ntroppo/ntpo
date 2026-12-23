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
  const read = (step: 1 | 2): { value: number | null; samples: number[] } => {
    const source = status.steps[step];
    if (!source || step > marker.currentStep) return { value: null, samples: [] };
    const completed = step === marker.currentStep ? marker.completedSamples : marker.totalSamples;
    if (!completed || (step < marker.currentStep && source.code !== 0))
      return { value: null, samples: [] };
    let snapshot = source;
    if (marker.totalSamples > 1) {
      const lines = (source.samplesJsonl ?? "").split("\n");
      if (lines.length <= completed) return { value: null, samples: [] };
      snapshot = { ...source, samplesJsonl: lines.slice(0, completed).join("\n") + "\n" };
    }
    const { value, unit, samples } = extractStepMetric(snapshot, key, {
      ...facts,
      samples: completed,
    });
    if (unit && unit.trim().toLowerCase() !== facts.metricUnit.trim().toLowerCase())
      return { value: null, samples: [] };
    const cleanSamples =
      marker.totalSamples > 1 ? samples.filter(Number.isFinite).slice(0, 20) : [];
    return { value: Number.isFinite(value) ? value : null, samples: cleanSamples };
  };
  const base = read(1);
  const cond = read(2);
  const hasFollowUp = facts.hasFollowUp && !status.followUpSkipped;
  const last = hasFollowUp ? 3 : 2;
  const reviewing = marker.currentStep === last && status.steps[last]?.code === 0;
  return {
    ...marker,
    hasFollowUp,
    reviewing,
    partialBaseline: base.value,
    partialCondition: cond.value,
    ...(base.samples.length > 0 ? { baselineSamples: base.samples } : {}),
    ...(cond.samples.length > 0 ? { conditionSamples: cond.samples } : {}),
  };
}
