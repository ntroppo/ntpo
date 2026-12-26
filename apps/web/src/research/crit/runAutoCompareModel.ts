import type { ResearchStudyRun } from "@ntpo/contracts";
import { formatDuration } from "@ntpo/shared/orchestrationTiming";
import {
  changeLabel,
  hasFailedCheck,
  measureText,
  metricChange,
  type SecondaryMetricView,
} from "../study/studyStats";

export const MAX_COMPARED_RUNS = 5;

type RunCompareRowKind = "result" | "baseline" | "change" | "duration" | "checks" | "secondary";

export interface RunCompareRow {
  readonly key: string;
  readonly kind: RunCompareRowKind;
  /** Set on a secondary metric's row only. */
  readonly secondary?: SecondaryMetricView;
  /** One per column; null where the run recorded nothing. */
  readonly values: ReadonlyArray<number | null>;
  /** The column to mark, or null when no direction is known or fewer than two runs qualify. */
  readonly bestIndex: number | null;
}

export interface RunCompareMatrix {
  /** The columns, newest first. */
  readonly runs: ReadonlyArray<ResearchStudyRun>;
  /** How many runs could be compared, including those past the column limit. */
  readonly comparableCount: number;
  readonly rows: ReadonlyArray<RunCompareRow>;
  /** The best primary result among the columns. */
  readonly bestIndex: number | null;
}

const finiteOrNull = (value: number | null | undefined): number | null =>
  value != null && Number.isFinite(value) ? value : null;

/** The first best value, so a tie goes to the newest run as in the study's run matrix. */
function bestOf(
  values: ReadonlyArray<number | null>,
  lowerIsBetter: boolean | undefined,
): number | null {
  const measured = values.filter((value) => value !== null);
  if (lowerIsBetter === undefined || measured.length < 2) return null;
  return values.indexOf(lowerIsBetter ? Math.min(...measured) : Math.max(...measured));
}

/**
 * Lines up the latest completed runs, one column each. `runs` must share the study's metric and
 * unit. A run with a failed check keeps its values but is never the best.
 */
export function buildRunAutoCompareMatrix({
  runs,
  secondaryMetrics = [],
  lowerIsBetter,
  unit = "",
  decisionId,
}: {
  readonly runs: ReadonlyArray<ResearchStudyRun>;
  readonly secondaryMetrics?: ReadonlyArray<SecondaryMetricView> | undefined;
  readonly lowerIsBetter?: boolean | undefined;
  readonly unit?: string | undefined;
  /** The report's approved decision, which names its run. Without it, the newest run is used. */
  readonly decisionId?: string | undefined;
}): RunCompareMatrix | null {
  const comparable = runs
    .filter((run) => run.status === "completed" && finiteOrNull(run.conditionValue) !== null)
    .toSorted((a, b) => b.startedAt - a.startedAt);
  if (comparable.length < 2) return null;
  const columns = comparable.slice(0, MAX_COMPARED_RUNS);
  const trusted = columns.map((run) => !hasFailedCheck(run.checks));
  const onlyTrusted = (values: ReadonlyArray<number | null>) =>
    values.map((value, index) => (trusted[index] ? value : null));

  const results = columns.map((run) => finiteOrNull(run.conditionValue));
  const baselines = columns.map((run) => finiteOrNull(run.baselineValue));
  const changes = onlyTrusted(
    columns.map((_, index) => {
      const from = baselines[index] ?? null;
      const to = results[index] ?? null;
      return from === null || to === null
        ? null
        : (metricChange(from, to, unit, false)?.amount ?? null);
    }),
  );
  const durations = columns.map((run) =>
    run.finishedAt !== null && run.finishedAt >= run.startedAt
      ? run.finishedAt - run.startedAt
      : null,
  );
  const checks = columns.map((run) =>
    run.checks?.length ? run.checks.filter((check) => check.status === "passed").length : null,
  );
  // A run records its primary metric only. Secondary metrics come from the report of one run.
  const reported =
    decisionId === undefined ? 0 : columns.findIndex((run) => run.questionId === decisionId);

  const bestIndex = bestOf(onlyTrusted(results), lowerIsBetter);
  const rows: ReadonlyArray<RunCompareRow> = [
    { key: "result", kind: "result", values: results, bestIndex },
    { key: "baseline", kind: "baseline", values: baselines, bestIndex: null },
    { key: "change", kind: "change", values: changes, bestIndex: bestOf(changes, lowerIsBetter) },
    ...(reported < 0 ? [] : secondaryMetrics).map((secondary): RunCompareRow => {
      const values = columns.map((_, index) =>
        index === reported ? finiteOrNull(secondary.condition) : null,
      );
      return {
        key: `secondary:${secondary.metric}`,
        kind: "secondary",
        secondary,
        values,
        bestIndex: bestOf(onlyTrusted(values), secondary.lowerIsBetter),
      };
    }),
    { key: "duration", kind: "duration", values: durations, bestIndex: null },
    { key: "checks", kind: "checks", values: checks, bestIndex: null },
  ];
  return {
    runs: columns,
    comparableCount: comparable.length,
    rows: rows.filter((row) => row.values.some((value) => value !== null)),
    bestIndex,
  };
}

export function runCompareHeading(ko: boolean): string {
  return ko ? "최근 실행 자동 비교" : "Latest runs side by side";
}

export function runCompareSummary(
  matrix: RunCompareMatrix,
  metric: string,
  unit: string,
  ko: boolean,
): string {
  const shown = matrix.runs.length;
  const total = matrix.comparableCount;
  const count = ko
    ? total > shown
      ? `전체 ${total}개 중 최근 ${shown}개 실행`
      : `${shown}개 실행`
    : total > shown
      ? `latest ${shown} of ${total} runs`
      : `${shown} runs`;
  return `${metric}${unit ? ` (${unit})` : ""} · ${count}`;
}

/** Explains the blank cells of secondary rows, when there are any. */
export function runCompareNote(matrix: RunCompareMatrix, ko: boolean): string | null {
  if (!matrix.rows.some((row) => row.kind === "secondary")) return null;
  return ko
    ? "보조 지표는 이 보고서가 다룬 실행에만 표시해요."
    : "Secondary metrics are shown only for the run this report covers.";
}

export function runCompareRowLabel(row: RunCompareRow, ko: boolean): string {
  switch (row.kind) {
    case "result":
      return ko ? "실험 결과" : "Result";
    case "baseline":
      return ko ? "기준선" : "Baseline";
    case "change":
      return ko ? "기준선 대비 변화" : "Change from baseline";
    case "duration":
      return ko ? "소요 시간" : "Duration";
    case "checks":
      return ko ? "통과한 검사" : "Checks passed";
    case "secondary":
      return row.secondary?.metric ?? "";
  }
}

export function runCompareCellText(
  matrix: RunCompareMatrix,
  row: RunCompareRow,
  index: number,
  unit: string,
  ko: boolean,
): string {
  const run = matrix.runs[index];
  const value = row.values[index] ?? null;
  if (!run || value === null) return "-";
  switch (row.kind) {
    case "result":
    case "baseline":
      return measureText(value, unit);
    case "change":
      return run.baselineValue !== null && run.conditionValue !== null
        ? (changeLabel(run.baselineValue, run.conditionValue, unit, ko) ?? "-")
        : "-";
    case "duration":
      return formatDuration(value);
    case "checks":
      return `${value}/${run.checks?.length ?? value}`;
    case "secondary":
      return measureText(value, row.secondary?.unit ?? "", row.secondary?.conditionStdDev);
  }
}

/** Repeated runs often share a condition name, so each column also carries its start time. */
export function runStartedText(run: ResearchStudyRun, ko: boolean): string {
  const date = new Date(run.startedAt);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat(ko ? "ko-KR" : "en-US", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
