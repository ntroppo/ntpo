import type { StudyView } from "@ntpo/contracts";
import { comparablePair } from "../board/BoardResult";
import { DeltaBadge } from "./DeltaBadge";
import {
  formatNum,
  hasFailedCheck,
  measureStats,
  measureText,
  type SecondaryMetricView,
} from "./studyStats";

const execLabel: Record<StudyView["material"]["execution"], readonly [string, string]> = {
  completed: ["Completed", "완료"],
  failed: ["Failed", "실패"],
  not_started: ["Not started", "실행 전"],
  unknown: ["Unknown", "상태 미상"],
};

/** The pair a change may be stated for: comparable, with no failed check. */
export function trustedPair(view: StudyView) {
  return hasFailedCheck(view.material.checks) ? null : comparablePair(view);
}

export function StudyExecutiveStrip({
  view,
  secondaryMetrics,
  lowerIsBetter,
  ko,
}: {
  readonly view: StudyView;
  readonly secondaryMetrics: ReadonlyArray<SecondaryMetricView>;
  readonly lowerIsBetter?: boolean | undefined;
  readonly ko: boolean;
}) {
  const m = view.material;
  const { baseline, condition } = m.comparison;
  const unit = baseline?.unit ?? condition?.unit ?? "";
  const pair = trustedPair(view);
  const condStats = measureStats(condition);
  // Two conditions measured a different number of times are both named, baseline first.
  const counts = [baseline, condition].flatMap((row) =>
    row?.value == null ? [] : [Math.max(1, measureStats(row).sampleCount)],
  );
  const sampleMax = Math.max(0, ...counts);
  const sampleText = Array.from(new Set(counts)).join("/");

  const checksTotal = m.checks.length;
  const checksPassed = m.checks.filter((c) => c.status === "passed").length;
  const checksTone =
    checksTotal === 0
      ? "text-muted-foreground"
      : checksPassed === checksTotal
        ? "text-success-foreground"
        : "text-warning-foreground";

  const guardrails = secondaryMetrics.filter((s) => s.guardrail);
  const guardrailsPassed = guardrails.filter((s) => s.guardrail?.passed === true).length;
  const guardrailsFailed = guardrails.some((s) => s.guardrail?.passed === false);
  const guardrailTone = guardrailsFailed
    ? "text-destructive-foreground"
    : guardrailsPassed === guardrails.length
      ? "text-success-foreground"
      : "text-warning-foreground";

  const cellClass = "min-w-0 rounded-xl border border-border/80 bg-card/80 px-3.5 py-3 shadow-2xs";
  const labelClass = "text-meta font-medium text-muted-foreground";

  return (
    <section
      data-study="executive-strip"
      aria-label={ko ? "핵심 요약 지표" : "Executive summary"}
      className="grid grid-cols-2 gap-2.5 @md/reader:grid-cols-4"
    >
      <div className={pair ? `${cellClass} border-info/35 bg-card` : cellClass}>
        <p className={labelClass}>{ko ? "주요 변화" : "Primary delta"}</p>
        {pair ? (
          <div className="mt-1 space-y-1">
            <p className="text-sm font-semibold leading-tight tabular-nums text-foreground">
              {formatNum(pair.from)} → {measureText(pair.to, pair.unit)}
            </p>
            <DeltaBadge
              from={pair.from}
              to={pair.to}
              unit={pair.unit}
              lowerIsBetter={lowerIsBetter}
              ko={ko}
            />
          </div>
        ) : (
          <p className="mt-1 text-sm font-semibold text-muted-foreground">
            {baseline?.value != null && condition?.value != null
              ? ko
                ? "비교 불가"
                : "Not comparable"
              : execLabel[m.execution][ko ? 1 : 0]}
          </p>
        )}
      </div>

      <div className={cellClass}>
        <p className={labelClass}>{ko ? "자동 검사" : "Checks"}</p>
        <p className={`mt-1 text-base font-semibold tabular-nums ${checksTone}`}>
          {checksTotal > 0 ? `${checksPassed}/${checksTotal}` : ko ? "없음" : "None"}
        </p>
        <p className="text-meta text-muted-foreground">
          {checksTotal > 0
            ? checksPassed === checksTotal
              ? ko
                ? "모두 통과했어요"
                : "All passed"
              : ko
                ? "확인이 필요해요"
                : "Needs review"
            : ko
              ? "기록 없음"
              : "Not recorded"}
        </p>
      </div>

      <div className={cellClass}>
        {guardrails.length > 0 ? (
          <>
            <p className={labelClass}>{ko ? "보호 조건" : "Guardrails"}</p>
            <p className={`mt-1 text-base font-semibold tabular-nums ${guardrailTone}`}>
              {guardrailsPassed}/{guardrails.length} {ko ? "통과" : "pass"}
            </p>
            <p className="text-meta text-muted-foreground">
              {guardrailsFailed
                ? ko
                  ? "기준 미달 항목 있음"
                  : "Threshold missed"
                : guardrailsPassed < guardrails.length
                  ? ko
                    ? "측정하지 못한 항목 있음"
                    : "Not all measured"
                  : ko
                    ? "안전 기준 충족"
                    : "All within bounds"}
            </p>
          </>
        ) : (
          <>
            <p className={labelClass}>{ko ? "표본 수" : "Samples"}</p>
            <p className="mt-1 text-base font-semibold tabular-nums text-foreground">
              {sampleMax >= 2
                ? `n=${sampleText}`
                : sampleMax === 1
                  ? ko
                    ? "단일 측정"
                    : "Single"
                  : ko
                    ? "없음"
                    : "None"}
            </p>
            <p className="text-meta text-muted-foreground">
              {condStats.stdDev != null && condStats.stdDev > 0
                ? `±${formatNum(condStats.stdDev)}${unit && unit !== "%" ? ` ${unit}` : unit}`
                : sampleMax >= 2
                  ? ko
                    ? "반복 측정됨"
                    : "Repeated run"
                  : sampleMax === 1
                    ? ko
                      ? "1회 측정 기준"
                      : "1 measurement"
                    : ko
                      ? "측정값 없음"
                      : "No measurements"}
            </p>
          </>
        )}
      </div>

      <div className={cellClass}>
        <p className={labelClass}>{ko ? "실행 대상" : "Target"}</p>
        <p className="mt-1 truncate text-sm font-semibold text-foreground">
          {view.proposal.target}
        </p>
        <p className="text-meta text-muted-foreground">{execLabel[m.execution][ko ? 1 : 0]}</p>
      </div>
    </section>
  );
}
