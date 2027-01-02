import type { ResearchQuestionV2Kind, ResearchQuestionV2Option } from "@ntpo/contracts";
import { MAX_SAMPLES, recommendNextSamples, type SampleGroup } from "./samplePower.ts";
import type { MetricSampleStats, RunEvaluation } from "./studyChecks.ts";
import { studyCopy, type StudyCopy, type StudyLocale } from "./studyCopy.ts";

export interface NextDecisionInput {
  readonly locale: StudyLocale;
  readonly runTargetId: string;
  readonly conditionLabel: string;
  readonly conditionCommand: string;
  readonly reserved: number;
  readonly remaining: number;
  readonly unit: string;
  readonly currentSamples?: number;
  readonly otherTarget: { readonly id: string; readonly label: string } | null;
  readonly evaluation: RunEvaluation;
}

export interface NextDecision {
  readonly kind: ResearchQuestionV2Kind;
  readonly question: string;
  readonly summary: string;
  readonly options: ReadonlyArray<ResearchQuestionV2Option>;
  readonly reportNext: string;
}

const sampleGroup = (stats: MetricSampleStats | undefined): SampleGroup | undefined =>
  stats && { mean: stats.value, stdDev: stats.stdDev, n: stats.samples.length };

export const decideNextKit = (
  copyOf: (locale: StudyLocale) => StudyCopy,
  recommendSamples: typeof recommendNextSamples = recommendNextSamples,
) => {
  const option = (
    fields: Omit<ResearchQuestionV2Option, "evidenceRef" | "commandOverride"> & {
      commandOverride?: string | null;
    },
  ): ResearchQuestionV2Option => ({ evidenceRef: null, commandOverride: null, ...fields });

  const decideNext = (input: NextDecisionInput): NextDecision => {
    const copy = copyOf(input.locale);
    const amount = Math.min(input.remaining, Math.max(1, input.reserved));
    const reserve = copy.reserve(amount, input.unit);
    const replicationLabel = (input.conditionLabel + "-replication").slice(0, 140);
    const wrapUp = (id: string, recommended: boolean): ResearchQuestionV2Option =>
      option({
        id,
        label: copy.wrapUp,
        rationale: copy.wrapUpWhy,
        resourceImpact: copy.noBudget,
        uncertainty: copy.wrapUpRisk,
        recommended,
        purpose: "exploration",
        amount: 0,
        targetId: input.runTargetId,
        conditionLabel: "wrap-up",
      });
    const comparable =
      input.evaluation.outcome === "completed" &&
      input.evaluation.checks.every((check) => check.status === "passed");
    if (input.evaluation.overrun || input.remaining < 1) {
      const options: ResearchQuestionV2Option[] =
        input.remaining >= 1
          ? [
              option({
                id: "o1",
                label: copy.replicateRemaining,
                rationale: copy.replicateRemainingWhy,
                resourceImpact: reserve,
                uncertainty: copy.replicateRemainingRisk,
                recommended: false,
                purpose: "replication",
                amount,
                targetId: input.runTargetId,
                commandOverride: input.conditionCommand,
                conditionLabel: replicationLabel,
              }),
              wrapUp("o2", true),
            ]
          : [
              wrapUp("o1", true),
              option({
                id: "o2",
                label: copy.reconfigure,
                rationale: copy.reconfigureWhy,
                resourceImpact: copy.noBudget,
                uncertainty: copy.reconfigureRisk,
                recommended: false,
                purpose: "budget_overrun",
                amount: 0,
                targetId: input.runTargetId,
                conditionLabel: "reconfigure",
              }),
            ];
      return {
        kind: "budget_overrun",
        question: copy.budgetQuestion,
        summary: copy.budgetSummary(
          input.evaluation.spent,
          input.reserved,
          input.unit,
          input.remaining,
        ),
        options,
        reportNext: copy.budgetNext,
      };
    }
    const currentSamples = input.currentSamples ?? 1;
    const inconclusive =
      comparable && input.evaluation.assessment === "inconclusive" && currentSamples < MAX_SAMPLES;
    const contradicted = comparable && input.evaluation.assessment === "contradicted";
    const { nextSamples, estimatedConfidence } = recommendSamples({
      currentSamples,
      baseline: sampleGroup(input.evaluation.baselineStats),
      condition: sampleGroup(input.evaluation.conditionStats),
    });
    // More samples cost more CPU. Reusing the old reservation would stop the run before it compares.
    const projected =
      input.unit === "cpu_ms"
        ? Math.ceil(input.evaluation.spent * (nextSamples / currentSamples) * 1.2)
        : 0;
    const samplesAmount = Math.min(input.remaining, Math.max(amount, projected));
    const options: ResearchQuestionV2Option[] = [];
    if (inconclusive) {
      options.push(
        option({
          id: "o1",
          label: copy.increaseSamples(nextSamples).slice(0, 140),
          rationale:
            estimatedConfidence === undefined
              ? copy.increaseSamplesWhy
              : copy.increaseSamplesPowerWhy(nextSamples, Math.round(estimatedConfidence * 100)),
          resourceImpact: copy.reserve(samplesAmount, input.unit),
          uncertainty: copy.increaseSamplesRisk,
          recommended: projected <= input.remaining,
          purpose: "exploration",
          amount: samplesAmount,
          targetId: input.runTargetId,
          commandOverride: input.conditionCommand,
          conditionLabel: (input.conditionLabel + `-n${nextSamples}`).slice(0, 140),
          samplesOverride: nextSamples,
        }),
      );
      options.push(
        option({
          id: "o2",
          label: copy.replicate,
          rationale: copy.replicateWhy,
          resourceImpact: reserve,
          uncertainty: copy.replicateRisk,
          recommended: false,
          purpose: "replication",
          amount,
          targetId: input.runTargetId,
          commandOverride: input.conditionCommand,
          conditionLabel: replicationLabel,
        }),
      );
    } else {
      options.push(
        option({
          id: "o1",
          label: copy.replicate,
          rationale: copy.replicateWhy,
          resourceImpact: reserve,
          uncertainty: copy.replicateRisk,
          recommended: comparable && !contradicted,
          purpose: "replication",
          amount,
          targetId: input.runTargetId,
          commandOverride: input.conditionCommand,
          conditionLabel: replicationLabel,
        }),
      );
    }
    if (input.otherTarget && options.length < 3)
      options.push(
        option({
          id: `o${options.length + 1}`,
          label: copy.otherTarget(input.otherTarget.label).slice(0, 140),
          rationale: copy.otherTargetWhy,
          resourceImpact: reserve,
          uncertainty: copy.otherTargetRisk,
          recommended: false,
          purpose: "exploration",
          amount,
          targetId: input.otherTarget.id,
          commandOverride: input.conditionCommand,
          conditionLabel: ("other-target-" + input.otherTarget.id).slice(0, 140),
        }),
      );
    const finishOption = wrapUp(`o${options.length + 1}`, contradicted);
    options.push(
      contradicted ? { ...finishOption, rationale: copy.wrapUpNegativeWhy } : finishOption,
    );
    return {
      kind: "next_step",
      question:
        input.evaluation.outcome === "completed"
          ? copy.nextQuestionDone
          : copy.nextQuestionIncomplete,
      summary: copy.nextSummary(
        input.evaluation.checks.filter((c) => c.status === "passed").length,
        input.evaluation.checks.length,
        input.remaining,
        input.unit,
      ),
      options,
      reportNext: copy.nextReport,
    };
  };
  return decideNext;
};

export const decideNext = decideNextKit(studyCopy);
