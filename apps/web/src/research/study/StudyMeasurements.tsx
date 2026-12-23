import type { ResearchStudyRun, ResearchStudyState, ScopedThreadRef } from "@ntpo/contracts";
import { scopedThreadKey } from "@ntpo/client-runtime/environment";
import { useReadingChoice } from "../shell/readingPosition";
import { originalCommands } from "./repeats";
import { useThreadProjection } from "~/state/entities";
import { ChoiceSelect } from "~/components/ui/choice-select";
import { useResearchLocale, useResearchText } from "../i18n";
import { StudyBarComparisonSvg, StudyProgressionSvg } from "./StudyMetricChart";

export function suggestion(text: string | undefined, id: string) {
  if (!text) return null;
  const structured = text.match(/<!--\s*ntpo:view\s+(\{[^\n]+\})\s*-->/u);
  if (structured?.[1]) {
    try {
      const parsed = JSON.parse(structured[1]) as { runId?: unknown; view?: unknown };
      if (
        parsed.runId === id &&
        (parsed.view === "chart" || parsed.view === "table" || parsed.view === "summary")
      ) {
        return parsed.view;
      }
    } catch {
      // Ignore malformed structured view tag and fall back to legacy line check.
    }
  }
  const line = text.trimEnd().split("\n").at(-1);
  for (const kind of ["chart", "table", "summary"] as const) {
    if (line === "NTPO_VIEW " + id + " " + kind) return kind;
  }
  return null;
}

export function StudyMeasurements({
  state,
  run,
  thread,
}: {
  state: ResearchStudyState;
  run: ResearchStudyRun;
  thread: ScopedThreadRef | undefined;
}) {
  const ko = useResearchLocale() === "ko";
  const { studyRunStatus } = useResearchText();
  const projection = useThreadProjection(thread ?? null);
  const last = projection?.projection.messages.findLast((m) => m.role === "assistant");
  const choice = suggestion(last?.text, run.runId);
  const [override, change] = useReadingChoice<"auto" | "chart" | "table" | "summary">(
    thread && state.study
      ? "measurement:" +
          JSON.stringify([
            scopedThreadKey(thread),
            state.study.projectId,
            state.study.studyId,
            run.runId,
          ])
      : null,
    (raw) => (raw === "chart" || raw === "table" || raw === "summary" ? raw : "auto"),
  );
  const samples = state.study ? originalCommands(state.study).samples : null;
  const unit = run.unit ?? state.study?.metricUnit ?? "";
  const delta =
    run.conditionValue != null && run.baselineValue != null
      ? run.conditionValue - run.baselineValue
      : null;
  const changeText =
    delta !== null && Number.isFinite(delta)
      ? (delta < 0 ? "−" : delta > 0 ? "+" : "") + Number(Math.abs(delta).toPrecision(8)).toString()
      : null;
  const complete = run.baselineValue != null && run.conditionValue != null;
  const automatic = choice ?? (!complete ? "summary" : state.runs.length > 1 ? "table" : "chart");
  const selected = override === "chart" && !complete ? "auto" : override;
  const requested = selected === "auto" ? automatic : selected;
  const mode = requested === "chart" && !complete ? "summary" : requested;
  const values = [
    { label: ko ? "기준" : "Baseline", n: run.baselineValue },
    { label: ko ? "실험" : "Experiment", n: run.conditionValue },
  ];
  const labels = {
    auto: ko ? "자동" : "Auto",
    chart: ko ? "그래프" : "Chart",
    table: ko ? "비교표" : "Table",
    summary: ko ? "요약" : "Summary",
  };
  const lower = state.study?.metricDirection === "lower_is_better";
  const result =
    run.baselineValue == null || run.conditionValue == null
      ? ko
        ? "두 측정값이 있어야 차이를 판단할 수 있어요."
        : "Both measurements are needed."
      : run.conditionValue === run.baselineValue
        ? ko
          ? "두 측정값이 같아요."
          : "Equal measurements."
        : run.conditionValue < run.baselineValue === lower
          ? ko
            ? "목표 방향으로 변했어요."
            : "Moved toward the target."
          : ko
            ? "목표와 반대 방향으로 변했어요."
            : "Moved away from the target.";
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1">
        <ChoiceSelect
          inline
          aria-label={ko ? "측정값 표시" : "Display measurements"}
          value={selected}
          options={(["auto", "chart", "table", "summary"] as const).map((m) => ({
            value: m,
            label: labels[m],
            disabled: m === "chart" && !complete,
          }))}
          onValueChange={change}
        />
        <span
          data-measurement-view={mode}
          className="ml-auto text-work-log font-medium text-info-foreground"
        >
          {selected === "auto" &&
            (choice === mode ? (ko ? "AI 제안 · " : "AI · ") : "") + labels[mode]}
        </span>
      </div>
      {changeText !== null && (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-meta tabular-nums">
          <strong className="text-2xl font-bold tabular-nums text-info-foreground">
            {ko ? "변화량" : "Change"} {changeText} {unit === "%" ? (ko ? "%p" : "pp") : unit}
          </strong>
          <span>
            {ko ? "실행" : "Run"} · {studyRunStatus[run.status]}
          </span>
          <span>
            {ko ? "검사" : "Checks"} ·{" "}
            {run.checks?.length
              ? run.checks.filter((c) => c.status === "passed").length + "/" + run.checks.length
              : ko
                ? "미기록"
                : "Unrecorded"}
          </span>
          {samples && (
            <span className="text-muted-foreground">
              {ko ? "계획상 명령별 측정" : "Planned samples per command"} × {samples}
            </span>
          )}
        </div>
      )}
      {mode === "table" ? (
        <div className="max-h-60 overflow-auto rounded-md border">
          <table className="w-full text-right text-work-log tabular-nums [&_td]:p-2 [&_th]:p-2">
            <thead className="sticky top-0 bg-muted text-muted-foreground">
              <tr>
                <th className="text-left">{ko ? "조건" : "Condition"}</th>
                <th>{values[0]?.label}</th>
                <th>{values[1]?.label}</th>
                <th>{ko ? "상태" : "Status"}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {state.runs.map((r) => (
                <tr key={r.runId} className={r.runId === run.runId ? "bg-info/10 font-medium" : ""}>
                  <td className="text-left">
                    {r.conditionLabel} · {r.targetId}
                  </td>
                  <td>{r.baselineValue ?? "–"}</td>
                  <td>{r.conditionValue ?? "–"}</td>
                  <td>{studyRunStatus[r.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : mode === "chart" && run.baselineValue != null && run.conditionValue != null ? (
        <div className="space-y-2">
          <StudyBarComparisonSvg
            metric={state.study?.metric ?? (ko ? "측정 기준" : "Metric")}
            unit={unit}
            lowerIsBetter={lower}
            ko={ko}
            bars={[
              {
                label: values[0]?.label ?? (ko ? "기준" : "Baseline"),
                value: run.baselineValue,
                accent: false,
              },
              {
                label: run.conditionLabel || values[1]?.label || (ko ? "실험" : "Experiment"),
                value: run.conditionValue,
                accent: true,
              },
            ]}
          />
          {state.runs.length >= 2 ? (
            <StudyProgressionSvg
              runs={state.runs}
              activeRunId={run.runId}
              metric={state.study?.metric ?? (ko ? "측정 기준" : "Metric")}
              unit={unit}
              ko={ko}
            />
          ) : null}
        </div>
      ) : (
        <p className="rounded-md bg-info/5 px-3 py-2 leading-relaxed">
          {studyRunStatus[run.status]} · {result}
        </p>
      )}
      {complete && (
        <p className="text-work-log leading-relaxed text-muted-foreground">
          {ko
            ? "단일 실행의 관측값이에요. 반복 측정과 검사 결과를 함께 확인해 주세요."
            : "Check replications and checks before drawing conclusions from a single run."}
        </p>
      )}
    </div>
  );
}
