import { canonicalJson } from "@ntpo/shared/researchDirectionContext";
import { NUMBER, rounded, summarizeNumbers } from "./secondaryMetrics.ts";

export const TABLE_SUMMARY_MAX_BYTES = 2048;
// Room for the section names and counters around the metric entries.
const ENVELOPE_BYTES = 256;
const MAX_DEPTH = 8;
const MAX_NAME_CHARS = 64;
const REDACTED = "[redacted]";

export type MetricSummary = {
  readonly count: number;
  readonly missing: number;
  readonly min: number;
  readonly median: number;
  readonly mean: number;
  readonly p95: number;
  readonly max: number;
  readonly outlierCount: number;
};
export type TableSection = {
  readonly rows: number;
  readonly invalidRows?: number;
  readonly metrics: { readonly [name: string]: MetricSummary };
};
export type TableSummary = {
  readonly samples?: TableSection;
  readonly metrics?: TableSection;
  readonly omittedMetrics?: number;
  readonly redactedMetrics?: number;
};

// Token counts and rates are ordinary model metrics, so a bare "tokens" is not a secret.
const SECRET_FIELD =
  /(?:api|access|private|signing)[_-]?key|passw(?:or)?d|passphrase|secret|credential|authorization|(?:access|auth|refresh|bearer|session|api|csrf)[_-]?token(?!s)|^token$/iu;
const SECRET_TEXT = [
  /[a-z][a-z0-9+.-]{0,30}:\/\/[^\s/@]+@\S*/giu,
  /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gu,
  /\b(?:bearer|basic)\s+[\w.~+/-]{8,}=*/giu,
  /(?:token|secret|password|passwd|signature|api[_-]?key)\s*[=:]\s*[^\s&]+/giu,
  /(?<![A-Za-z0-9])(?:sk-|gh[pousr]_|github_pat_|glpat-|xox[a-z]-|hf_|AIza)[\w-]{6,}/gu,
  /(?<![A-Za-z0-9])A(?:KI|SI)A[0-9A-Z]{12,}/gu,
  /(?<![A-Za-z0-9])eyJ[\w-]{6,}\.[\w-]+(?:\.[\w-]*)?/gu,
];

const displayName = (path: ReadonlyArray<string>) => {
  const name = path
    .map((segment) =>
      SECRET_TEXT.reduce((text, pattern) => text.replace(pattern, REDACTED), segment.slice(0, 512)),
    )
    .join(".")
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, " ")
    .trim();
  return Array.from(name).slice(0, MAX_NAME_CHARS).join("") || "value";
};

type Series = {
  readonly path: ReadonlyArray<string>;
  readonly values: number[];
  invalid: number;
  rows: number;
  lastRow: number;
};
type Table = {
  rows: number;
  invalidRows: number;
  readonly series: Map<string, Series>;
};

const addRow = (table: Table, row: unknown) => {
  const index = table.rows++;
  const visit = (value: unknown, path: ReadonlyArray<string>, depth: number) => {
    if (typeof value === "object" && value !== null) {
      if (depth >= MAX_DEPTH) return;
      if (Array.isArray(value)) for (const item of value) visit(item, path, depth + 1);
      else for (const [key, item] of Object.entries(value)) visit(item, [...path, key], depth + 1);
      return;
    }
    const key = path.join("\0");
    let series = table.series.get(key);
    if (!series) {
      series = { path, values: [], invalid: 0, rows: 0, lastRow: -1 };
      table.series.set(key, series);
    }
    if (series.lastRow !== index) {
      series.rows++;
      series.lastRow = index;
    }
    if (typeof value === "number" && Number.isFinite(value)) series.values.push(value);
    else series.invalid++;
  };
  visit(row, [], 0);
};

// Python writes NaN and Infinity, which JSON does not allow. They count as missing values.
const parseJson = (text: string): { readonly value: unknown } | undefined => {
  for (const source of [
    text,
    text.replace(/(^|[[:,]\s*)(?:NaN|-?Infinity)(?=\s*(?:[,\]}]|$))/gu, "$1null"),
  ])
    try {
      return { value: JSON.parse(source) };
    } catch {
      // The caller counts the row as invalid when neither form parses.
    }
  return undefined;
};

const PAIR = new RegExp("^([A-Za-z][A-Za-z0-9_.-]{0,63})\\s*[=:]\\s*" + NUMBER + "(?:\\s|$)", "u");

const readSamples = (text: string): Table => {
  const table: Table = { rows: 0, invalidRows: 0, series: new Map() };
  for (const raw of text.split("\n")) {
    const line = raw.trim().replace(/^NTPO_METRICS_JSON:\s*/u, "");
    if (!line) continue;
    const pair = PAIR.exec(line);
    const parsed = pair?.[1] ? { value: { [pair[1]]: Number(pair[2]) } } : parseJson(line);
    if (parsed) addRow(table, parsed.value);
    else table.invalidRows++;
  }
  return table;
};

const readMetrics = (text: string): Table => {
  const table: Table = { rows: 0, invalidRows: 0, series: new Map() };
  const parsed = parseJson(text);
  if (!parsed) return table;
  for (const row of Array.isArray(parsed.value) ? parsed.value : [parsed.value]) addRow(table, row);
  return table;
};

const quantile = (sorted: ReadonlyArray<number>, fraction: number) => {
  const position = (sorted.length - 1) * fraction;
  const low = sorted[Math.floor(position)] ?? 0;
  const high = sorted[Math.ceil(position)] ?? low;
  const weight = position - Math.floor(position);
  return low === high ? low : low * (1 - weight) + high * weight;
};

const summarizeSeries = (
  { values, invalid, rows }: Series,
  tableRows: number,
): MetricSummary | undefined => {
  const sorted = values.toSorted((a, b) => a - b);
  const min = sorted[0];
  const max = sorted.at(-1);
  if (min === undefined || max === undefined) return undefined;
  const plain = summarizeNumbers(sorted);
  const mean =
    plain.mean !== null && Number.isFinite(plain.mean)
      ? plain.mean
      : sorted.reduce((sum, value) => sum + value / sorted.length, 0);
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  // Quartiles say nothing about spread when most values are equal, so 3 sigma takes over.
  const [center, reach] =
    sorted.length >= 4 && q3 > q1
      ? [q1 / 2 + q3 / 2, 2 * (q3 - q1)]
      : [mean, 3 * (plain.stdDev ?? 0)];
  return {
    count: sorted.length,
    missing: invalid + tableRows - rows,
    min: rounded(min),
    median: rounded(quantile(sorted, 0.5)),
    mean: rounded(mean),
    p95: rounded(quantile(sorted, 0.95)),
    max: rounded(max),
    outlierCount:
      min === max ? 0 : sorted.filter((value) => Math.abs(value - center) > reach).length,
  };
};

/**
 * Describes the numbers a run wrote without keeping its rows. Names that look like credentials are
 * masked, and metrics that do not fit in the byte limit are counted in `omittedMetrics`.
 */
export function summarizeTable(input: {
  readonly samplesJsonl?: string | null | undefined;
  readonly metricsJson?: string | null | undefined;
}): TableSummary | null {
  let room = TABLE_SUMMARY_MAX_BYTES - ENVELOPE_BYTES;
  let omitted = 0;
  let redacted = 0;
  const section = (table: Table): TableSection | undefined => {
    const metrics = new Map<string, MetricSummary>();
    for (const series of table.series.values()) {
      const summary = summarizeSeries(series, table.rows);
      if (!summary) continue;
      if (series.path.some((segment) => SECRET_FIELD.test(segment))) {
        redacted++;
        continue;
      }
      // Later metrics are left out too, so what remains is a prefix in file order.
      if (omitted > 0) {
        omitted++;
        continue;
      }
      const base = displayName(series.path);
      let name = base;
      for (let n = 2; metrics.has(name); n++) name = `${base}#${n}`;
      const bytes = Buffer.byteLength(canonicalJson({ [name]: summary }));
      if (bytes > room) {
        omitted++;
        continue;
      }
      room -= bytes;
      metrics.set(name, summary);
    }
    if (metrics.size === 0) return undefined;
    return {
      rows: table.rows,
      ...(table.invalidRows > 0 ? { invalidRows: table.invalidRows } : {}),
      metrics: Object.fromEntries(metrics),
    };
  };
  const samples = input.samplesJsonl ? section(readSamples(input.samplesJsonl)) : undefined;
  const metrics = input.metricsJson ? section(readMetrics(input.metricsJson)) : undefined;
  if (!samples && !metrics) return null;
  return {
    ...(samples ? { samples } : {}),
    ...(metrics ? { metrics } : {}),
    ...(omitted > 0 ? { omittedMetrics: omitted } : {}),
    ...(redacted > 0 ? { redactedMetrics: redacted } : {}),
  };
}
