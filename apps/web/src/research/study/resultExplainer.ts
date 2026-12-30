import type { ResearchStudyState, StudyView } from "@ntpo/contracts";
import { computeWelchComparison, formatWelchP } from "@ntpo/shared/studyInference";
import {
  comparablePair,
  lowerIsBetterFor,
  resultConditionLabel,
  resultMetricLabel,
} from "../board/BoardResult";
import { meanMismatches } from "./meanReaggregation";
import { formatNum, measureStats, secondaryMetricsOf, trendOf } from "./studyStats";

export interface ResultExplanation {
  readonly headline: string;
  readonly headlineTone: "success" | "destructive" | "warning" | "info" | "neutral";
  readonly reliability: {
    readonly label: string;
    readonly detail: string;
    readonly tone: "success" | "warning" | "destructive" | "neutral";
  };
  readonly guardrailSummary: {
    readonly label: string;
    readonly detail: string;
    readonly tone: "success" | "warning" | "destructive" | "neutral";
  } | null;
  readonly decisionLink: {
    readonly decisionText: string;
    readonly conditionLabel: string | null;
  } | null;
  readonly nextGuidance: string;
}

function findDecisionLink(
  state: ResearchStudyState,
  ko: boolean,
): ResultExplanation["decisionLink"] {
  const latestRun = state.runs
    .filter((run) => run.status === "completed")
    .toSorted((a, b) => (b.finishedAt ?? b.startedAt) - (a.finishedAt ?? a.startedAt))[0];

  if (latestRun) {
    const triggerQuestion = state.questions.find((q) => q.id === latestRun.questionId);
    if (triggerQuestion) {
      const chosen = triggerQuestion.options.find(
        (opt) => opt.id === triggerQuestion.chosenOptionId,
      );
      const text =
        triggerQuestion.freeTextAnswer?.trim() || chosen?.label || triggerQuestion.question;
      return {
        decisionText: text,
        conditionLabel: latestRun.conditionLabel || null,
      };
    }
  }

  const latestJudgment = (state.journal ?? [])
    .filter((entry) => ["branch", "keep", "revise", "defer", "finish"].includes(entry.kind))
    .toSorted((a, b) => b.createdAt - a.createdAt)[0];

  if (latestJudgment) {
    const linked = latestJudgment.runId
      ? state.runs.find((run) => run.runId === latestJudgment.runId)
      : undefined;
    return {
      decisionText: latestJudgment.text,
      conditionLabel: linked?.conditionLabel ?? (ko ? "연구 기록" : "Study note"),
    };
  }

  return null;
}

export function explainStudyResult(
  view: StudyView,
  state: ResearchStudyState,
  ko: boolean,
): ResultExplanation {
  const { comparison, checks, execution } = view.material;
  const pair = comparablePair(view);
  const failedChecks = checks.filter((c) => c.status === "failed");
  const missingChecks = checks.filter((c) => c.status === "missing");
  const passedChecks = checks.filter((c) => c.status === "passed");
  const secondary = secondaryMetricsOf(view.material);
  const guardrails = secondary.filter((item) => item.guardrail);
  const failedGuardrails = guardrails.filter((item) => item.guardrail?.passed === false);
  const unmeasuredGuardrails = guardrails.filter((item) => item.guardrail?.passed === null);
  const decisionLink = findDecisionLink(state, ko);

  const guardrailSummary: ResultExplanation["guardrailSummary"] =
    checks.length === 0 && guardrails.length === 0
      ? null
      : failedChecks.length > 0 || failedGuardrails.length > 0
        ? {
            label: ko ? "조건 주의" : "Needs attention",
            tone: "destructive",
            detail: ko
              ? [
                  failedChecks.length > 0 ? `자동 검사 ${failedChecks.length}건 미통과` : null,
                  failedGuardrails.length > 0
                    ? `보호 조건 ${failedGuardrails.length}건 기준 미달`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")
              : [
                  failedChecks.length > 0 ? `${failedChecks.length} checks failed` : null,
                  failedGuardrails.length > 0
                    ? `${failedGuardrails.length} guardrails missed`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · "),
          }
        : missingChecks.length > 0 || unmeasuredGuardrails.length > 0
          ? {
              label: ko ? "일부 미측정" : "Partial",
              tone: "warning",
              detail: ko
                ? [
                    missingChecks.length > 0 ? `누락 검사 ${missingChecks.length}건` : null,
                    unmeasuredGuardrails.length > 0
                      ? `미측정 보호 조건 ${unmeasuredGuardrails.length}건`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : [
                    missingChecks.length > 0 ? `${missingChecks.length} checks missing` : null,
                    unmeasuredGuardrails.length > 0
                      ? `${unmeasuredGuardrails.length} guardrails unmeasured`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · "),
            }
          : {
              label: ko ? "모두 통과" : "All passed",
              tone: "success",
              detail: ko
                ? [
                    checks.length > 0
                      ? `자동 검사 ${passedChecks.length}/${checks.length}건을 모두 통과했어요.`
                      : null,
                    guardrails.length > 0 ? `보호 조건 ${guardrails.length}건 충족.` : null,
                  ]
                    .filter(Boolean)
                    .join(" ")
                : [
                    checks.length > 0
                      ? `All ${passedChecks.length}/${checks.length} checks passed.`
                      : null,
                    guardrails.length > 0 ? `${guardrails.length} guardrails met.` : null,
                  ]
                    .filter(Boolean)
                    .join(" "),
            };

  // Never emit any "%" character when pair is null so incompatible-comparison views stay clean.
  if (!pair) {
    const label =
      execution !== "completed"
        ? ko
          ? "실행 미완료"
          : "Incomplete"
        : ko
          ? "비교 불가"
          : "Not comparable";
    return {
      headline:
        execution !== "completed"
          ? ko
            ? "실험이 아직 정상 완료되지 않아 결과를 확정할 수 없어요."
            : "The run did not complete cleanly, so no conclusion can be drawn yet."
          : ko
            ? "기준선과 실험 조건이 달라 수치를 직접 비교할 수 없어요."
            : "Baseline and experiment conditions are not directly comparable yet.",
      headlineTone: "warning",
      reliability: {
        label,
        tone: execution !== "completed" ? "destructive" : "warning",
        detail: ko
          ? "같은 입력, 단위, 검사가 갖춰진 비교 측정값이 필요해요."
          : "A paired measurement with matching inputs, units, and checks is needed.",
      },
      guardrailSummary,
      decisionLink,
      nextGuidance: ko
        ? "비교 기준을 맞춘 뒤 다시 실행하거나 실패 원인을 먼저 확인해 주세요."
        : "Align the comparison criteria and rerun, or inspect what stopped the run first.",
    };
  }

  const metricName = resultMetricLabel(pair.metric, ko);
  // Significance and effect size are computed from the reported means, so neither can stand here.
  const mismatches = meanMismatches(comparison, ko);
  if (mismatches.length > 0)
    return {
      headline: ko
        ? `${metricName} 보고값이 기록된 표본과 맞지 않아 변화를 판단하기 어려워요.`
        : `The reported ${metricName} does not match its recorded samples, so the change cannot be judged yet.`,
      headlineTone: "destructive",
      reliability: {
        label: ko ? "신뢰 보류" : "Blocked",
        tone: "destructive",
        detail: ko
          ? `보고값이 표본과 맞지 않아 통계 결과를 근거로 삼기 어려워요. ${mismatches.join(" · ")}`
          : `The report disagrees with its own samples, so its statistics cannot be relied on. ${mismatches.join(" · ")}`,
      },
      guardrailSummary,
      decisionLink,
      nextGuidance: ko
        ? "보고값과 표본 기록 중 어느 쪽이 맞는지 먼저 확인해 주세요."
        : "Check whether the reported value or the recorded samples are right first.",
    };
  const conditionName = comparison.condition
    ? resultConditionLabel(comparison.condition.condition, ko)
    : ko
      ? "실험 조건"
      : "experiment";
  const lowerIsBetter = lowerIsBetterFor(pair, state.study);
  const trend = trendOf(pair.from, pair.to, lowerIsBetter);
  const baseStats = measureStats(comparison.baseline);
  const condStats = measureStats(comparison.condition);
  const inference = computeWelchComparison(
    { mean: pair.from, stdDev: baseStats.stdDev, n: baseStats.sampleCount },
    { mean: pair.to, stdDev: condStats.stdDev, n: condStats.sampleCount },
  );
  const unitSuffix = pair.unit === "%" ? "%" : pair.unit ? ` ${pair.unit}` : "";
  const hasSafetyIssue = failedChecks.length > 0 || failedGuardrails.length > 0;
  const minSamples = Math.min(baseStats.sampleCount || 1, condStats.sampleCount || 1);
  const assessed =
    !view.material.synthetic &&
    execution === "completed" &&
    (view.assessment === "supported" || view.assessment === "contradicted") &&
    passedChecks.length > 0 &&
    passedChecks.length === checks.length;

  const headline = hasSafetyIssue
    ? ko
      ? `수치는 ${formatNum(pair.from)}${unitSuffix}에서 ${formatNum(pair.to)}${unitSuffix}로 변했지만, 검사 또는 보호 조건에 문제가 있어 바로 채택하기 어려워요.`
      : `The value moved from ${formatNum(pair.from)}${unitSuffix} to ${formatNum(pair.to)}${unitSuffix}, but a failed check or guardrail blocks adopting it yet.`
    : view.material.synthetic
      ? ko
        ? `데모용 합성 데이터에서 ${metricName} 지표가 ${formatNum(pair.from)}${unitSuffix}에서 ${formatNum(pair.to)}${unitSuffix}로 기록됐어요. 실제 실행으로 확인해 주세요.`
        : `Synthetic demo data recorded ${metricName} moving from ${formatNum(pair.from)}${unitSuffix} to ${formatNum(pair.to)}${unitSuffix}. Run a real experiment to confirm.`
      : !assessed
        ? ko
          ? `${metricName} 수치는 ${formatNum(pair.from)}${unitSuffix}에서 ${formatNum(pair.to)}${unitSuffix}로 움직였지만, 아직 가설을 확정하기 어려워요.`
          : `${metricName} moved from ${formatNum(pair.from)}${unitSuffix} to ${formatNum(pair.to)}${unitSuffix}, but the study is still inconclusive.`
        : trend === "better"
          ? ko
            ? `${conditionName}에서 ${metricName} 지표가 기준선 ${formatNum(pair.from)}${unitSuffix}에서 ${formatNum(pair.to)}${unitSuffix}로 좋아졌어요.`
            : `${conditionName} improved ${metricName} from ${formatNum(pair.from)}${unitSuffix} to ${formatNum(pair.to)}${unitSuffix}.`
          : trend === "worse"
            ? ko
              ? `${conditionName}에서 ${metricName} 지표가 기준선 ${formatNum(pair.from)}${unitSuffix}에서 ${formatNum(pair.to)}${unitSuffix}로 나빠졌어요.`
              : `${conditionName} worsened ${metricName} from ${formatNum(pair.from)}${unitSuffix} to ${formatNum(pair.to)}${unitSuffix}.`
            : ko
              ? `${metricName} 지표는 기준선 ${formatNum(pair.from)}${unitSuffix}와 실험 ${formatNum(pair.to)}${unitSuffix} 사이에 뚜렷한 방향 차이가 없어요.`
              : `${metricName} moved from ${formatNum(pair.from)}${unitSuffix} to ${formatNum(pair.to)}${unitSuffix} with no clear improvement direction.`;

  const headlineTone: ResultExplanation["headlineTone"] = hasSafetyIssue
    ? "destructive"
    : !assessed
      ? "neutral"
      : trend === "better"
        ? "success"
        : trend === "worse"
          ? "destructive"
          : "info";

  const minInferred = inference ? Math.min(inference.nBaseline, inference.nCondition) : 0;
  let reliability: ResultExplanation["reliability"];
  if (hasSafetyIssue) {
    reliability = {
      label: ko ? "신뢰 보류" : "Blocked",
      tone: "destructive",
      detail: ko
        ? "필수 검사나 보호 조건을 통과하지 못해 수치 개선을 근거로 삼기 어려워요."
        : "Failed checks or guardrails prevent relying on the raw metric change.",
    };
  } else if (inference && inference.pValue < 0.05 && minInferred >= 5) {
    const effect =
      inference.hedgesG !== null ? `, Hedges' g ${Math.abs(inference.hedgesG).toFixed(2)}` : "";
    reliability = {
      label: ko ? "통계적 신뢰 높음" : "High confidence",
      tone: "success",
      detail: ko
        ? `반복 측정(n=${inference.nBaseline}/${inference.nCondition})에서 차이가 없다면 드문 결과예요 (${formatWelchP(inference.pValue)}${effect}).`
        : `Repeated runs (n=${inference.nBaseline}/${inference.nCondition}) show a rare gap under no effect (${formatWelchP(inference.pValue)}${effect}).`,
    };
  } else if (inference && inference.pValue < 0.05) {
    const effect =
      inference.hedgesG !== null ? `, Hedges' g ${Math.abs(inference.hedgesG).toFixed(2)}` : "";
    reliability = {
      label: ko ? "방향성 참고" : "Directional",
      tone: "neutral",
      detail: ko
        ? `표본 수(n=${inference.nBaseline}/${inference.nCondition})가 적어 방향만 참고할 수 있어요 (${formatWelchP(inference.pValue)}${effect}).`
        : `Sample size (n=${inference.nBaseline}/${inference.nCondition}) is small, so treat this as directional (${formatWelchP(inference.pValue)}${effect}).`,
    };
  } else if (inference) {
    reliability = {
      label: ko ? "추가 확인 필요" : "Uncertain",
      tone: "warning",
      detail: ko
        ? `반복 측정(n=${inference.nBaseline}/${inference.nCondition})의 변동 폭이 커서 우연한 차이일 수 있어요 (${formatWelchP(inference.pValue)}).`
        : `Variance across n=${inference.nBaseline}/${inference.nCondition} is wide enough that the gap may be noise (${formatWelchP(inference.pValue)}).`,
    };
  } else if (minSamples >= 2) {
    reliability = {
      label: ko ? "보통" : "Moderate",
      tone: "neutral",
      detail: ko
        ? `반복 표본(${minSamples}회 이상)은 있지만 분산 정보가 없어 통계 검정을 계산하지 못했어요.`
        : `Multiple samples (${minSamples}+) exist, but spread data is missing for a significance test.`,
    };
  } else {
    reliability = {
      label: ko ? "단일 측정 주의" : "Single trial",
      tone: "warning",
      detail: ko
        ? "1회 측정 결과예요. 실행 환경 변동일 수 있어 반복 측정을 권장해요."
        : "Based on a single run. Repeat the experiment to rule out run-to-run noise.",
    };
  }

  const nextGuidance = hasSafetyIssue
    ? ko
      ? "실패한 검사나 보호 조건의 원인을 기록하고 수정 재실험으로 이어가 주세요."
      : "Record why the check or guardrail failed and revise before adopting."
    : !assessed
      ? ko
        ? "표본과 검증 조건을 보완해 실제 실행으로 다시 확인해 주세요."
        : "Tighten the checks or repeat samples and confirm with a full run."
      : trend === "better" && inference && inference.pValue < 0.05 && minInferred >= 5
        ? ko
          ? "아래 결정 흐름도에 ‘채택’ 이유를 남기거나, 다른 부하 조건에서 재현해 보세요."
          : "Record a Keep decision in the flow below, or replicate under a different load."
        : trend === "better"
          ? ko
            ? "표본 수를 늘려 같은 개선이 반복되는지 확인한 뒤 채택 여부를 결정해 주세요."
            : "Increase repeat samples to confirm the gain holds before locking it in."
          : trend === "worse"
            ? ko
              ? "성능이 악화된 이유를 기록하고, 이전 기준선으로 돌아가거나 다른 가설로 분기해 주세요."
              : "Note why this condition regressed, then revert or branch a new hypothesis."
            : ko
              ? "관찰 내용을 기록하고 조건 간 차이를 키운 후속 실험을 설계해 보세요."
              : "Record your observation and design a follow-up with a stronger contrast.";

  return { headline, headlineTone, reliability, guardrailSummary, decisionLink, nextGuidance };
}
