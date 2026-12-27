import {
  computeBarDeltaPercent,
  formatCompactNumber,
  type InlineChartSpec,
  lossRangeText,
} from "~/components/chat/markdownChartModel";
import { DRAFT_RESULT_MAX_CHARS } from "./experimentMemoryModel";

const MAX_BAR_ITEMS = 5;

function deltaText(value: number, baseline: number): string {
  const delta = computeBarDeltaPercent(value, baseline)
    ?.toFixed(1)
    .replace(/^-0\.0$/, "0.0");
  return delta === undefined ? "" : ` (${Number(delta) > 0 ? "+" : ""}${delta}%)`;
}

/**
 * The measured values, then the chart's scope. Values give way first, because a draft cuts a long
 * result at the end and would otherwise lose which rows the values cover.
 */
function resultText(
  values: ReadonlyArray<string>,
  scope: string | undefined,
  ko: boolean,
  limit = values.length,
) {
  const more = (hidden: number) => (ko ? ` 외 ${hidden}개` : ` and ${hidden} more`);
  const room = DRAFT_RESULT_MAX_CHARS - (scope ? scope.length + 2 : 0) - more(values.length).length;
  const shown: string[] = [];
  for (const value of values.slice(0, limit)) {
    if (shown.length > 0 && [...shown, value].join(", ").length > room) break;
    shown.push(value);
  }
  const hidden = values.length - shown.length;
  return [`${shown.join(", ")}${hidden > 0 ? more(hidden) : ""}`, scope]
    .filter(Boolean)
    .join(". ")
    .replace(/\s+/g, " ");
}

/**
 * The chart as text `extractMemoryDraftFromMessage` can read. Null for charts
 * without a measured value to record, and for a job that still runs.
 */
export function chartMemoryText(spec: InlineChartSpec, ko: boolean): string | null {
  const resultLabel = ko ? "결과" : "Result";
  if (spec.kind === "line") {
    const values = spec.series.flatMap(({ name, values: points }) => {
      const measured = points.filter((value) => value !== null && Number.isFinite(value));
      const first = measured[0] ?? null;
      const last = measured.at(-1) ?? null;
      if (first === null || last === null) return [];
      const end = formatCompactNumber(last, spec.unit);
      return measured.length === 1
        ? [`${name} ${end}`]
        : [`${name} ${formatCompactNumber(first, spec.unit)} → ${end}${deltaText(last, first)}`];
    });
    if (values.length === 0) return null;
    return [
      `# ${spec.title ?? (ko ? "지표 변화" : "Metric trend")}`,
      `${resultLabel}: ${resultText(values, spec.subtitle, ko)}`,
    ].join("\n");
  }
  if (spec.kind === "bar") {
    if (spec.items.length === 0) return null;
    const values = spec.items.map(
      ({ label, value, baseline }) =>
        `${label} ${formatCompactNumber(value, spec.unit)}${baseline === undefined ? "" : deltaText(value, baseline)}`,
    );
    return [
      `# ${spec.title ?? (ko ? "지표 비교" : "Metric comparison")}`,
      `${resultLabel}: ${resultText(values, spec.subtitle, ko, MAX_BAR_ITEMS)}`,
    ].join("\n");
  }
  if (spec.kind === "compare") {
    const values = spec.items
      .map(
        ({ label, before, after, delta }) =>
          `${label} ${before} → ${after}${delta ? ` (${delta})` : ""}`,
      )
      .join(", ");
    return [
      `# ${spec.title ?? (ko ? "전후 비교" : "Before and after")}`,
      `${resultLabel}: ${[values, spec.summary].filter(Boolean).join(". ")}`,
    ].join("\n");
  }
  if (spec.kind === "monitor" && spec.status !== "running") {
    const loss = spec.loss ? lossRangeText(spec.loss) : "";
    const values = [
      spec.stepLabel,
      ...(spec.metrics ?? []).map(({ label, value }) => `${label} ${value}`),
      loss ? `${spec.lossLabel ?? "Loss"} ${loss}` : "",
    ].filter(Boolean);
    return [
      `# ${spec.title ?? (ko ? "학습 작업" : "Training job")}`,
      ...(values.length > 0 ? [`${resultLabel}: ${values.join(", ")}`] : []),
    ].join("\n");
  }
  return null;
}
