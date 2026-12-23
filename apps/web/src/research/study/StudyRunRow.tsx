import type { ResearchStudyRun } from "@ntpo/contracts";
import { MetricText } from "../MetricText";
import { Button } from "~/components/ui/button";
import { formatCompactDuration } from "../board/LiveRunMonitor";
import { useResearchLocale, useResearchText } from "../i18n";
import { DisclosureSummary } from "../ui";
import { changeLabel } from "./studyStats";

const CHECK_TONE = {
  passed: "text-emerald-700 dark:text-emerald-300",
  failed: "text-destructive",
  missing: "text-amber-700 dark:text-amber-300",
} as const;

function transportDetail(
  run: ResearchStudyRun,
  text: ReturnType<typeof useResearchText>,
  locale: string,
) {
  if (!run.transportDetail) return "";
  if (run.transportState === "checked_remote") {
    const time = new Date(Number(run.transportDetail));
    return Number.isFinite(time.getTime())
      ? ` · ${text.studyRemoteDecidedAt(time.toLocaleString(locale === "ko" ? "ko-KR" : "en-US"))}`
      : "";
  }
  if (run.transportState === "checked_after_remote")
    return ` (${text.studyRemoteReason[run.transportDetail] ?? run.transportDetail})`;
  return ` (${run.transportDetail})`;
}

export function StudyRunRow(props: {
  readonly run: ResearchStudyRun;
  readonly selected?: boolean;
  readonly unit: string;
  readonly onCancel: (() => void) | null;
}) {
  const text = useResearchText();
  const locale = useResearchLocale();
  const { run } = props;
  const value = (label: string, measured: number | null | undefined) =>
    measured === null || measured === undefined ? null : (
      <span className="tabular-nums">
        {label}{" "}
        <MetricText unit={run.unit ?? undefined}>{`${measured} ${run.unit ?? ""}`}</MetricText>
      </span>
    );
  const ko = locale === "ko";
  const durationLabel =
    run.startedAt != null && run.finishedAt != null && run.finishedAt > run.startedAt
      ? formatCompactDuration(run.finishedAt - run.startedAt, ko)
      : null;
  const runDelta =
    run.status === "completed" &&
    run.baselineValue != null &&
    run.conditionValue != null &&
    (run.checks ?? []).every((c) => c.status === "passed")
      ? changeLabel(run.baselineValue, run.conditionValue, run.unit ?? "", ko)
      : null;
  return (
    <div
      lang={locale}
      data-run-id={run.runId}
      aria-current={props.selected}
      data-run-status={run.status}
      className="aria-current:ring-1 aria-current:ring-foreground/60 flex min-w-0 flex-col gap-2 rounded-md bg-muted/30 p-3 text-work-log leading-relaxed [overflow-wrap:anywhere] [:lang(ko)]:break-keep"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium">{run.conditionLabel}</span>
        <span className="text-muted-foreground">{run.targetId}</span>
        <span
          data-status={run.status}
          className="rounded-sm bg-muted px-1.5 py-0.5 text-sm font-medium data-[status=completed]:text-success-foreground data-[status=failed]:text-destructive-foreground data-[status=unknown]:text-warning-foreground data-[status=running]:text-info-foreground"
        >
          {text.studyRunStatus[run.status]}
        </span>
        {value(text.studyStepBaseline, run.baselineValue)}
        {value(run.conditionLabel, run.conditionValue)}
        {value(text.studyStepFollowUp, run.followUpValue)}
        {runDelta !== null && (
          <span
            data-run-delta
            className="rounded-sm bg-info/10 px-1.5 py-0.5 text-xs font-medium tabular-nums text-info-foreground"
          >
            Δ {runDelta}
          </span>
        )}
        {durationLabel && (
          <span
            data-run-duration
            className="rounded-sm bg-muted px-1.5 py-0.5 text-xs tabular-nums text-muted-foreground"
          >
            {durationLabel}
          </span>
        )}
        <span className="flex-1" />
        {run.spent !== undefined && run.reserved !== undefined ? (
          <span className="text-muted-foreground tabular-nums">
            <MetricText unit={props.unit}>
              {text.studyBudgetUse(run.spent, run.reserved, props.unit)}
            </MetricText>
          </span>
        ) : null}
        {props.onCancel ? (
          <Button size="xs" variant="ghost" onClick={props.onCancel}>
            {text.studyRunCancel}
          </Button>
        ) : null}
      </div>
      <section>
        <h3 className="text-section text-muted-foreground font-medium">
          {locale === "ko" ? "기술 정보" : "Technical details"}
          {run.checks?.length
            ? " · " +
              text.studyChecksLabel +
              " " +
              run.checks.filter((c) => c.status === "passed").length +
              "/" +
              run.checks.length
            : null}
        </h3>
        {run.spent !== undefined && run.reserved !== undefined ? (
          <p className="text-muted-foreground">{text.studyBudgetAccounting(props.unit)}</p>
        ) : null}
        {run.checks && run.checks.length > 0 ? (
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-muted-foreground">{text.studyChecksLabel}:</span>
            {run.checks.map((check) => (
              <span
                key={check.name}
                data-check-status={check.status}
                className={CHECK_TONE[check.status]}
              >
                {text.studyCheckName[check.name] ?? check.name} ·{" "}
                {text.studyCheckStatus[check.status]}
              </span>
            ))}
          </div>
        ) : null}
        <p className="min-w-0 break-words text-muted-foreground">
          {text.studyPlacementLabel}:{" "}
          <MetricText unit={props.unit}>{run.placementReason}</MetricText>
        </p>
        {run.transportState ? (
          <p
            data-transport-state={run.transportState}
            className="min-w-0 break-words text-muted-foreground"
          >
            {text.studyTransport[run.transportState] ?? run.transportState}
            {transportDetail(run, text, locale)}
          </p>
        ) : null}
        {run.workspace ? (
          <p className="min-w-0 break-all font-mono text-2xs text-muted-foreground">
            {text.studyRunWorkspace}: {run.workspace}
          </p>
        ) : null}
      </section>
      {(run.stdoutTail || run.stderrTail) && (
        <details className="min-w-0">
          <DisclosureSummary>
            {locale === "ko" ? "실행 출력 끝부분" : "Output tail"}
          </DisclosureSummary>
          {[
            ["stdout", run.stdoutTail],
            ["stderr", run.stderrTail],
          ].map(([name, tail]) =>
            tail ? (
              <div key={name} className="mt-2">
                <span className="text-muted-foreground">{name}</span>
                <pre className="max-h-44 overflow-auto rounded-md bg-muted p-2 font-mono whitespace-pre-wrap wrap-anywhere">
                  {tail}
                </pre>
              </div>
            ) : null,
          )}
        </details>
      )}
    </div>
  );
}
