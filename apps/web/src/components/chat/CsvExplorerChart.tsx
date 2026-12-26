import type { ScopedThreadRef } from "@ntpo/contracts";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { ChoiceSelect } from "../ui/choice-select";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import {
  buildCsvExplorerChartSpec,
  computeCsvSeriesStats,
  CSV_CHART_MAX_SERIES,
  type CsvExplorerColumns,
  type CsvSeriesStat,
  defaultExplorerChartKind,
  detectCsvExplorerColumns,
  type ExplorerChartKind,
  formatCsvStatLine,
} from "./csvExplorerModel";
import { InlineChartView } from "./InlineChartView";
import { type InlineChartSpec, parseChartSpec } from "./markdownChartModel";
import type { DelimitedResultPreview } from "./remoteResultFilesModel";

/** The X column is only offered as Y when the table has no other numbers. */
function yOptionsFor({ yCandidates }: CsvExplorerColumns, xColumn: string) {
  const others = yCandidates.filter((column) => column !== xColumn);
  return others.length > 0 ? others : yCandidates;
}

function coverageText(
  table: DelimitedResultPreview,
  spec: InlineChartSpec,
  stats: ReadonlyArray<CsvSeriesStat>,
  ko: boolean,
): string {
  const drawn =
    spec.kind === "line"
      ? spec.labels.length * spec.series.length
      : spec.kind === "bar"
        ? spec.items.length
        : 0;
  const total = stats.reduce((sum, { count }) => sum + count, 0);
  const rows = table.rows.length.toLocaleString();
  return [
    table.truncated ? (ko ? `처음 ${rows}행 기준` : `First ${rows} rows only`) : "",
    drawn < total
      ? ko
        ? `값 ${total.toLocaleString()}개 중 ${drawn.toLocaleString()}개 표시`
        : `Showing ${drawn.toLocaleString()} of ${total.toLocaleString()} values`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function CsvExplorerChart({
  name,
  table,
  threadRef,
  ko,
}: {
  readonly name: string;
  readonly table: DelimitedResultPreview;
  readonly threadRef: ScopedThreadRef;
  readonly ko: boolean;
}) {
  const columns = detectCsvExplorerColumns(table);
  const [xChoice, setXChoice] = useState<string | null>(null);
  const [yChoice, setYChoice] = useState<ReadonlyArray<string> | null>(null);
  const [kindChoice, setKindChoice] = useState<ExplorerChartKind | null>(null);

  // A reloaded file can lose a chosen column, so choices are checked on every render.
  const xColumn =
    xChoice !== null && columns.xCandidates.includes(xChoice) ? xChoice : (columns.defaultX ?? "");
  const yOptions = yOptionsFor(columns, xColumn);
  const yColumns = (yChoice ?? columns.defaultY).filter((column) => yOptions.includes(column));
  const chartType = kindChoice ?? defaultExplorerChartKind(table, columns);
  const full = yColumns.length >= CSV_CHART_MAX_SERIES;

  const chooseX = (next: string) => {
    const options = yOptionsFor(columns, next);
    const kept = yColumns.filter((column) => options.includes(column));
    setXChoice(next);
    setYChoice(kept.length > 0 ? kept : options.slice(0, 1));
  };

  const stats = computeCsvSeriesStats(table, yColumns);
  const spec = buildCsvExplorerChartSpec({ table, xColumn, yColumns, chartType, title: name });
  const code = spec ? JSON.stringify(spec) : "";
  const coverage = spec ? coverageText(table, spec, stats, ko) : "";

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border/60 px-3 py-1.5 text-meta text-muted-foreground">
        <div className="flex min-w-0 items-center gap-1.5">
          <span aria-hidden className="shrink-0">
            {ko ? "X축" : "X"}
          </span>
          <ChoiceSelect
            inline
            aria-label={ko ? "X축 열" : "X axis column"}
            value={xColumn}
            onValueChange={chooseX}
            options={columns.xCandidates.map((column) => ({
              value: column,
              label:
                column.trim() ||
                (ko
                  ? `${table.headers.indexOf(column) + 1}번째 열`
                  : `Column ${table.headers.indexOf(column) + 1}`),
            }))}
          />
        </div>
        <div
          role="group"
          aria-label={
            ko
              ? `Y축 열, 최대 ${CSV_CHART_MAX_SERIES}개`
              : `Y axis columns, up to ${CSV_CHART_MAX_SERIES}`
          }
          className="flex max-h-24 min-w-0 flex-wrap items-center gap-1 overflow-y-auto"
        >
          <span aria-hidden className="me-0.5 shrink-0 tabular-nums">
            {ko ? "Y축" : "Y"} {yColumns.length}/{CSV_CHART_MAX_SERIES}
          </span>
          {yOptions.map((column) => {
            const active = yColumns.includes(column);
            return (
              <button
                key={column}
                type="button"
                aria-pressed={active}
                disabled={full && !active}
                onClick={() =>
                  setYChoice(
                    active ? yColumns.filter((other) => other !== column) : [...yColumns, column],
                  )
                }
                className={cn(
                  "inline-flex h-6 max-w-full cursor-pointer items-center gap-1.5 rounded-md border px-2 text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-info focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-50 pointer-coarse:h-11",
                  active
                    ? "border-foreground bg-foreground font-medium text-background"
                    : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {active ? (
                  <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-info" />
                ) : null}
                <span className="min-w-0 truncate">{column.trim()}</span>
              </button>
            );
          })}
        </div>
        <ToggleGroup
          aria-label={ko ? "차트 종류" : "Chart type"}
          value={[chartType]}
          onValueChange={([next]) => {
            if (next === "line" || next === "bar") setKindChoice(next);
          }}
        >
          <Toggle value="line">{ko ? "선형" : "Line"}</Toggle>
          <Toggle value="bar">{ko ? "막대" : "Bar"}</Toggle>
        </ToggleGroup>
      </div>
      {stats.length > 0 ? (
        <ul
          aria-label={ko ? "열 요약" : "Column summary"}
          className="flex flex-wrap gap-x-4 gap-y-0.5 px-3 pt-2 text-meta text-muted-foreground tabular-nums"
        >
          {stats.map((stat) => (
            <li key={stat.column} className="min-w-0 wrap-anywhere">
              {formatCsvStatLine(stat, ko)}
            </li>
          ))}
        </ul>
      ) : null}
      {spec ? (
        <div
          role="region"
          aria-label={ko ? `${name} 차트` : `${name} chart`}
          tabIndex={0}
          className="max-h-96 overflow-y-auto outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <InlineChartView
            spec={spec}
            showModeSwitch={false}
            // A one-point line draws here but would not load again as a pin.
            pinContext={
              parseChartSpec(code) ? { code, language: "ntpo-chart", threadRef } : undefined
            }
          />
        </div>
      ) : (
        <p role="status" className="px-3 py-3 text-sm text-muted-foreground">
          {yColumns.length === 0
            ? ko
              ? "차트로 볼 Y축 열을 골라 주세요."
              : "Choose a Y axis column to draw."
            : ko
              ? "고른 열에 값이 함께 있는 행이 없어요. 열을 하나만 고르거나 막대로 바꿔 보세요."
              : "No row has a value in every chosen column. Choose one column or switch to bars."}
        </p>
      )}
      {coverage ? (
        <p className="border-t border-border/60 px-3 py-1.5 text-meta text-muted-foreground tabular-nums">
          {coverage}
        </p>
      ) : null}
    </>
  );
}
