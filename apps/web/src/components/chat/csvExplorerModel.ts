import { commonUnit, convertUnit, parseMeasuredCell } from "./csvUnits";
import {
  type BarChartItem,
  computeBarDeltaPercent,
  type InlineChartSpec,
} from "./markdownChartModel";
import type { DelimitedResultPreview } from "./remoteResultFilesModel";

export type ExplorerChartKind = "line" | "bar";

export const CSV_CHART_MAX_SERIES = 3;
/** `parseChartSpec` rejects more points, so a larger chart could not be pinned. */
export const CSV_CHART_MAX_POINTS = 50;
const MAX_LABEL_LENGTH = 80;
/** Leaves room in a label for a repeat's number and a unit. */
const MAX_COLUMN_NAME_LENGTH = 64;
/** `parseChartSpec` cuts a longer one. */
const MAX_SUBTITLE_LENGTH = 140;

export interface CsvColumn {
  /** The header, numbered when it repeats: `loss`, `loss (2)`. Unique within the table. */
  readonly key: string;
  readonly index: number;
  /** The key, or empty for a column without a header. */
  readonly label: string;
  /** Cells that hold a number. */
  readonly count: number;
  /** What `values` are in: empty for plain numbers, null when the cells cannot be compared. */
  readonly unit: string | null;
  /** One per row, null where a cell has no number and throughout a column without one unit. */
  readonly values: ReadonlyArray<number | null>;
}

/** Columns are named by `CsvColumn.key`. */
export interface CsvExplorerColumns {
  readonly xCandidates: ReadonlyArray<string>;
  readonly yCandidates: ReadonlyArray<string>;
  readonly defaultX: string | null;
  readonly defaultY: ReadonlyArray<string>;
}

export type CsvSeriesStat = { readonly column: string; readonly count: number } & (
  | {
      readonly mixedUnits?: undefined;
      readonly unit?: string;
      readonly min: number;
      readonly max: number;
      readonly first: number;
      readonly last: number;
      readonly deltaPct: number | null;
    }
  | { readonly mixedUnits: true; readonly deltaPct: null }
);

const X_HEADER =
  /^(?:step|epoch|iter|iteration|round|run|name|model|experiment|id|time|date|timestamp)$/i;
const TIME_HEADER = /time|date/i;

function readColumns(table: DelimitedResultPreview): ReadonlyMap<string, CsvColumn> {
  const names = table.headers.map((header) => header.trim().slice(0, MAX_COLUMN_NAME_LENGTH));
  const headerNames = new Set(names);
  const repeats = new Map<string, number>();
  const columns = new Map<string, CsvColumn>();
  for (const [index, name] of names.entries()) {
    const base = name || `#${index + 1}`;
    let key = base;
    let repeat = repeats.get(base) ?? 1;
    // A file can also have a real header called "loss (2)".
    while (columns.has(key) || (key !== base && headerNames.has(key))) {
      repeat += 1;
      key = `${base} (${repeat})`;
    }
    repeats.set(base, repeat);
    const cells = table.rows.map((row) => parseMeasuredCell(row[index] ?? ""));
    const units = cells.flatMap((cell) => (cell ? [cell.unit] : []));
    const unit = commonUnit(units);
    columns.set(key, {
      key,
      index,
      label: name && key,
      count: units.length,
      unit,
      values: cells.map((cell) =>
        cell === null || unit === null ? null : convertUnit(cell.value, cell.unit, unit),
      ),
    });
  }
  return columns;
}

const columnsByTable = new WeakMap<DelimitedResultPreview, ReadonlyMap<string, CsvColumn>>();

/** Every column by key, parsed once per table. */
export function csvColumns(table: DelimitedResultPreview): ReadonlyMap<string, CsvColumn> {
  const known = columnsByTable.get(table);
  if (known) return known;
  const columns = readColumns(table);
  columnsByTable.set(table, columns);
  return columns;
}

const pickColumns = (table: DelimitedResultPreview, keys: ReadonlyArray<string>) =>
  Array.from(new Set(keys)).flatMap((key) => {
    const column = csvColumns(table).get(key);
    return column && column.count > 0 ? [column] : [];
  });

export function detectCsvExplorerColumns(table: DelimitedResultPreview): CsvExplorerColumns {
  const columns = Array.from(csvColumns(table).values());
  const required = table.rows.length === 1 ? 1 : 2;
  const isNumeric = (column: CsvColumn) => column.label !== "" && column.count >= required;
  const numeric = columns.filter(isNumeric);
  const xColumn =
    columns.find((column) => X_HEADER.test(column.label)) ??
    columns.find((column) => !isNumeric(column)) ??
    columns[0];
  const others = numeric.filter((column) => column !== xColumn);
  const [comparable, second] = others.filter((column) => column.unit !== null);
  const first = comparable ?? others[0] ?? numeric[0];
  // Some loggers write training and validation metrics on separate rows, which no line can join.
  const pairs =
    first !== undefined &&
    second !== undefined &&
    commonUnit([first.unit ?? "", second.unit ?? ""]) !== null &&
    first.values.filter((value, row) => value !== null && second.values[row] !== null).length >=
      required;
  return {
    xCandidates: columns.map(({ key }) => key),
    yCandidates: numeric.map(({ key }) => key),
    defaultX: xColumn?.key ?? null,
    defaultY: first === undefined ? [] : pairs ? [first.key, second.key] : [first.key],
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

/** What part of the file the chart covers. Empty when it draws everything. */
function scopeText(input: {
  readonly table: DelimitedResultPreview;
  readonly partial: boolean;
  readonly drawn: number;
  readonly total: number;
  readonly ko: boolean;
}): string {
  const { table, partial, ko } = input;
  const rows = table.rows.length.toLocaleString("en-US");
  const drawn = input.drawn.toLocaleString("en-US");
  const total = input.total.toLocaleString("en-US");
  return [
    table.truncated || partial ? (ko ? `처음 ${rows}행 기준` : `First ${rows} rows only`) : "",
    table.columnsTruncated
      ? ko
        ? `${table.totalColumns}열 중 ${table.headers.length}열 기준`
        : `First ${table.headers.length} of ${table.totalColumns} columns`
      : "",
    input.drawn < input.total
      ? ko
        ? `값 ${total}개 중 ${drawn}개 표시`
        : `Showing ${drawn} of ${total} values`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Lines keep every row with a value in any chosen column, and leave the others null there.
 * A column whose own cells cannot be compared is not drawn. The subtitle carries the chart's
 * scope, so a pinned copy states it too.
 */
export function buildCsvExplorerChartSpec(input: {
  readonly table: DelimitedResultPreview;
  readonly xColumn: string;
  readonly yColumns: ReadonlyArray<string>;
  readonly chartType: ExplorerChartKind;
  readonly title: string;
  /** The file continues past the text `table` was read from. */
  readonly partial?: boolean | undefined;
  readonly ko: boolean;
}): InlineChartSpec | null {
  const { table, chartType, title, partial = false, ko } = input;
  const chosen = pickColumns(table, input.yColumns).slice(0, CSV_CHART_MAX_SERIES);
  const drawable = chosen.flatMap(({ unit, ...column }) =>
    unit === null ? [] : [{ ...column, unit }],
  );
  const shared = commonUnit(drawable.map(({ unit }) => unit));
  const series = drawable.map(({ key, unit, values }) => ({
    name: shared === null && unit ? `${key} (${unit})` : key,
    values:
      shared === null
        ? values
        : values.map((value) => (value === null ? null : convertUnit(value, unit, shared))),
  }));
  const xIndex = csvColumns(table).get(input.xColumn)?.index ?? -1;
  const filled = table.rows
    .map((row, index): PlotRow => ({
      label: (row[xIndex] ?? "").trim().slice(0, MAX_LABEL_LENGTH) || `#${index + 1}`,
      values: series.map(({ values }) => values[index] ?? null),
    }))
    .filter(({ values }) => values.some((value) => value !== null));
  if (filled.length === 0) return null;

  const isLine = chartType === "line";
  const rows = sampleRows(
    filled,
    isLine ? CSV_CHART_MAX_POINTS : Math.floor(CSV_CHART_MAX_POINTS / series.length),
  );
  const subtitle = [
    scopeText({
      table,
      partial,
      drawn: rows.flatMap(({ values }) => values.filter((value) => value !== null)).length,
      total: chosen.reduce((sum, { count }) => sum + count, 0),
      ko,
    }),
    shared === null || drawable.length < chosen.length
      ? ko
        ? "단위가 다른 열은 각각 확인해 주세요"
        : "Mixed units across columns"
      : "",
    isLine ? "" : series.map(({ name }) => name).join(" · "),
  ]
    .filter(Boolean)
    .join(" · ")
    .slice(0, MAX_SUBTITLE_LENGTH)
    .trim();
  const base = { title, ...(subtitle ? { subtitle } : {}), ...(shared ? { unit: shared } : {}) };

  if (isLine) {
    return {
      kind: "line",
      ...base,
      labels: rows.map(({ label }) => label),
      series: series.map(({ name }, column) => ({
        name,
        values: rows.map(({ values }) => values[column] ?? null),
      })),
    };
  }
  const items = rows.flatMap(({ label, values }) =>
    values.flatMap((value, column): BarChartItem[] =>
      value === null
        ? []
        : [{ label: series.length > 1 ? `${label} · ${series[column]?.name}` : label, value }],
    ),
  );
  return { kind: "bar", ...base, items };
}

/** Skips a column without numbers. */
export function computeCsvSeriesStats(
  table: DelimitedResultPreview,
  yColumns: ReadonlyArray<string>,
): ReadonlyArray<CsvSeriesStat> {
  return pickColumns(table, yColumns).flatMap((picked): ReadonlyArray<CsvSeriesStat> => {
    const { key: column, count, unit, values } = picked;
    if (unit === null) return [{ column, count, mixedUnits: true, deltaPct: null }];
    const numbers = values.filter((value) => value !== null);
    const first = numbers[0];
    const last = numbers.at(-1);
    if (first === undefined || last === undefined) return [];
    return [
      {
        column,
        count,
        ...(unit ? { unit } : {}),
        min: Math.min(...numbers),
        max: Math.max(...numbers),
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
  if (stat.mixedUnits) return `${stat.column}: ${ko ? "단위 혼재" : "mixed units"}`;
  const { unit = "" } = stat;
  const measured = (value: number) =>
    unit === "$" ? `$${formatStatNumber(value)}` : `${formatStatNumber(value)}${unit}`;
  const parts = [
    `${ko ? "최소" : "min"} ${measured(stat.min)}`,
    `${ko ? "최대" : "max"} ${measured(stat.max)}`,
  ];
  if (stat.deltaPct !== null) {
    const delta = stat.deltaPct.toFixed(1).replace(/^-0\.0$/, "0.0");
    parts.push(`${ko ? "변화" : "Δ"} ${Number(delta) > 0 ? "+" : ""}${delta}%`);
  }
  return `${stat.column}: ${parts.join(" · ")}`;
}
