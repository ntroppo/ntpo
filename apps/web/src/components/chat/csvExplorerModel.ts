import {
  type BarChartItem,
  computeBarDeltaPercent,
  type InlineChartSpec,
  parseNumericCell,
} from "./markdownChartModel";
import type { DelimitedResultPreview } from "./remoteResultFilesModel";

export type ExplorerChartKind = "line" | "bar";

export const CSV_CHART_MAX_SERIES = 3;
/** `parseChartSpec` rejects more points, so a larger chart could not be pinned. */
export const CSV_CHART_MAX_POINTS = 50;
const MAX_LABEL_LENGTH = 80;

export interface CsvExplorerColumns {
  readonly xCandidates: ReadonlyArray<string>;
  readonly yCandidates: ReadonlyArray<string>;
  readonly defaultX: string | null;
  readonly defaultY: ReadonlyArray<string>;
}

export interface CsvSeriesStat {
  readonly column: string;
  readonly count: number;
  readonly min: number;
  readonly max: number;
  readonly first: number;
  readonly last: number;
  readonly deltaPct: number | null;
}

const X_HEADER =
  /^(?:step|epoch|iter|iteration|round|run|name|model|experiment|id|time|date|timestamp)$/i;
const TIME_HEADER = /time|date/i;
const PLAIN_NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;

function parseCell(raw: string | undefined): { value: number; unit?: string } | null {
  const cleaned = (raw ?? "").trim().replaceAll(",", "");
  if (!PLAIN_NUMBER.test(cleaned)) return parseNumericCell(cleaned);
  const value = Number(cleaned);
  return Number.isFinite(value) ? { value } : null;
}

const columnCells = (table: DelimitedResultPreview, column: string) => {
  const index = table.headers.indexOf(column);
  return table.rows.map((row) => (index < 0 ? null : parseCell(row[index])));
};

export function detectCsvExplorerColumns(table: DelimitedResultPreview): CsvExplorerColumns {
  const xCandidates = Array.from(new Set(table.headers));
  const required = table.rows.length === 1 ? 1 : 2;
  const yCandidates = xCandidates.filter(
    (column) =>
      column.trim() !== "" &&
      columnCells(table, column).filter((cell) => cell !== null).length >= required,
  );
  const defaultX =
    xCandidates.find((column) => X_HEADER.test(column.trim())) ??
    xCandidates.find((column) => !yCandidates.includes(column)) ??
    xCandidates[0] ??
    null;
  const [first = yCandidates[0], second] = yCandidates.filter((column) => column !== defaultX);
  if (first === undefined) return { xCandidates, yCandidates, defaultX, defaultY: [] };
  // Some loggers write training and validation metrics on separate rows, which no line can join.
  const pairs = second === undefined ? [] : plotRows(table, null, [first, second]);
  const shared = pairs.filter(({ values }) => !values.includes(null)).length;
  return {
    xCandidates,
    yCandidates,
    defaultX,
    defaultY: second !== undefined && shared >= required ? [first, second] : [first],
  };
}

/** Bars for names such as models, a line for anything that runs in order. */
export function defaultExplorerChartKind(
  table: DelimitedResultPreview,
  { yCandidates, defaultX }: CsvExplorerColumns,
): ExplorerChartKind {
  if (table.rows.length < 2 || defaultX === null) return "bar";
  return yCandidates.includes(defaultX) || TIME_HEADER.test(defaultX) ? "line" : "bar";
}

interface PlotRow {
  readonly label: string;
  readonly values: ReadonlyArray<number | null>;
}

function plotRows(
  table: DelimitedResultPreview,
  xColumn: string | null,
  yColumns: ReadonlyArray<string>,
): ReadonlyArray<PlotRow> {
  const xIndex = xColumn === null ? -1 : table.headers.indexOf(xColumn);
  const cells = yColumns.map((column) => columnCells(table, column));
  return table.rows.map((row, index) => ({
    label: (row[xIndex] ?? "").trim().slice(0, MAX_LABEL_LENGTH) || `#${index + 1}`,
    values: cells.map((column) => column[index]?.value ?? null),
  }));
}

/** Evenly spaced rows, plus both ends and each column's extremes, so no peak disappears. */
function sampleRows(rows: ReadonlyArray<PlotRow>, limit: number): ReadonlyArray<PlotRow> {
  if (rows.length <= limit) return rows;
  const kept = new Set([0, rows.length - 1]);
  for (const column of rows[0]?.values.keys() ?? []) {
    let low = { index: -1, value: Infinity };
    let high = { index: -1, value: -Infinity };
    for (const [index, { values }] of rows.entries()) {
      const value = values[column] ?? null;
      if (value === null) continue;
      if (value < low.value) low = { index, value };
      if (value > high.value) high = { index, value };
    }
    kept.add(low.index).add(high.index);
  }
  const spread = limit - kept.size;
  for (let slot = 1; slot <= spread; slot += 1) {
    kept.add(Math.round((slot * (rows.length - 1)) / (spread + 1)));
  }
  return rows.filter((_, index) => kept.has(index));
}

function sharedUnit(table: DelimitedResultPreview, yColumns: ReadonlyArray<string>) {
  const units = new Set(
    yColumns.flatMap((column) =>
      columnCells(table, column).flatMap((cell) => (cell ? [cell.unit ?? ""] : [])),
    ),
  );
  const [unit] = units;
  return units.size === 1 && unit ? { unit } : {};
}

/**
 * Lines only use rows where every selected column has a value, because a gap would have to be
 * drawn as an invented number. Bars skip just the missing value.
 */
export function buildCsvExplorerChartSpec(input: {
  readonly table: DelimitedResultPreview;
  readonly xColumn: string;
  readonly yColumns: ReadonlyArray<string>;
  readonly chartType: ExplorerChartKind;
  readonly title: string;
}): InlineChartSpec | null {
  const { table, xColumn, chartType, title } = input;
  const columns = Array.from(new Set(input.yColumns))
    .filter((column) => table.headers.includes(column))
    .slice(0, CSV_CHART_MAX_SERIES);
  if (columns.length === 0) return null;
  const all = plotRows(table, xColumn, columns);
  const names = columns.map((column) => column.trim().slice(0, MAX_LABEL_LENGTH));
  const base = { title, ...sharedUnit(table, columns) };

  if (chartType === "line") {
    const complete = all.filter(({ values }) => !values.includes(null));
    if (complete.length === 0) return null;
    const rows = sampleRows(complete, CSV_CHART_MAX_POINTS);
    return {
      kind: "line",
      ...base,
      labels: rows.map(({ label }) => label),
      series: names.map((name, column) => ({
        name,
        values: rows.map(({ values }) => values[column] ?? 0),
      })),
    };
  }

  const filled = all.filter(({ values }) => values.some((value) => value !== null));
  const rows = sampleRows(filled, Math.floor(CSV_CHART_MAX_POINTS / columns.length));
  const items = rows.flatMap(({ label, values }) =>
    values.flatMap((value, column): BarChartItem[] =>
      value === null
        ? []
        : [{ label: columns.length > 1 ? `${label} · ${names[column]}` : label, value }],
    ),
  );
  if (items.length === 0) return null;
  return { kind: "bar", ...base, subtitle: names.join(" · "), items };
}

/** Skips a column without numbers. */
export function computeCsvSeriesStats(
  table: DelimitedResultPreview,
  yColumns: ReadonlyArray<string>,
): ReadonlyArray<CsvSeriesStat> {
  return yColumns.flatMap((column) => {
    const values = columnCells(table, column).flatMap((cell) => (cell ? [cell.value] : []));
    const first = values[0];
    const last = values.at(-1);
    if (first === undefined || last === undefined) return [];
    return [
      {
        column,
        count: values.length,
        min: Math.min(...values),
        max: Math.max(...values),
        first,
        last,
        deltaPct: computeBarDeltaPercent(last, first),
      },
    ];
  });
}

function formatStatNumber(value: number): string {
  const abs = Math.abs(value);
  if (abs !== 0 && (abs < 0.001 || abs >= 1e9)) {
    return Number(value.toPrecision(3)).toExponential();
  }
  if (abs >= 1000) return Math.round(value).toLocaleString("en-US");
  return String(Number(value.toPrecision(4)));
}

export function formatCsvStatLine(stat: CsvSeriesStat, ko: boolean): string {
  const parts = [
    `${ko ? "최소" : "min"} ${formatStatNumber(stat.min)}`,
    `${ko ? "최대" : "max"} ${formatStatNumber(stat.max)}`,
  ];
  if (stat.deltaPct !== null) {
    const delta = stat.deltaPct.toFixed(1).replace(/^-0\.0$/, "0.0");
    parts.push(`${ko ? "변화" : "Δ"} ${Number(delta) > 0 ? "+" : ""}${delta}%`);
  }
  return `${stat.column.trim()}: ${parts.join(" · ")}`;
}
