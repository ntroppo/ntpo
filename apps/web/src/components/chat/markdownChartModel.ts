export interface ChartAction {
  readonly label: string;
  readonly prompt: string;
  readonly variant?: "primary" | "secondary" | undefined;
}

export interface BarChartItem {
  readonly label: string;
  readonly value: number;
  readonly baseline?: number | undefined;
  readonly note?: string | undefined;
}

export interface BarChartSpec {
  readonly kind: "bar";
  readonly title?: string | undefined;
  readonly subtitle?: string | undefined;
  readonly unit?: string | undefined;
  readonly items: ReadonlyArray<BarChartItem>;
  readonly actions?: ReadonlyArray<ChartAction> | undefined;
}

export interface LineChartSeries {
  readonly name: string;
  /** One per label. Null is a missing measurement, which breaks the line. */
  readonly values: ReadonlyArray<number | null>;
}

export interface LineChartSpec {
  readonly kind: "line";
  readonly title?: string | undefined;
  readonly subtitle?: string | undefined;
  readonly unit?: string | undefined;
  readonly labels: ReadonlyArray<string>;
  readonly series: ReadonlyArray<LineChartSeries>;
  readonly actions?: ReadonlyArray<ChartAction> | undefined;
}

export type KpiTone = "positive" | "negative" | "neutral";

export interface KpiChartItem {
  readonly label: string;
  readonly value: string;
  readonly delta?: string | undefined;
  readonly tone?: KpiTone | undefined;
}

export interface KpiChartSpec {
  readonly kind: "kpi";
  readonly title?: string | undefined;
  readonly subtitle?: string | undefined;
  readonly items: ReadonlyArray<KpiChartItem>;
  readonly actions?: ReadonlyArray<ChartAction> | undefined;
}

export interface CompareChartItem {
  readonly label: string;
  readonly before: string;
  readonly after: string;
  readonly delta?: string | undefined;
  readonly tone?: KpiTone | undefined;
}

export interface CompareChartSpec {
  readonly kind: "compare";
  readonly title?: string | undefined;
  readonly subtitle?: string | undefined;
  readonly beforeLabel?: string | undefined;
  readonly afterLabel?: string | undefined;
  readonly summary?: string | undefined;
  readonly items: ReadonlyArray<CompareChartItem>;
  readonly actions?: ReadonlyArray<ChartAction> | undefined;
}

export type MonitorStatus = "running" | "completed" | "warning";

export interface MonitorMetric {
  readonly label: string;
  readonly value: string;
}

/** A training or batch job's state when the message was written. */
export interface MonitorChartSpec {
  readonly kind: "monitor";
  readonly title?: string | undefined;
  readonly subtitle?: string | undefined;
  readonly status?: MonitorStatus | undefined;
  /** From 0 to 100. */
  readonly progressPct?: number | undefined;
  readonly stepLabel?: string | undefined;
  readonly eta?: string | undefined;
  readonly metrics?: ReadonlyArray<MonitorMetric> | undefined;
  readonly loss?: ReadonlyArray<number> | undefined;
  readonly lossLabel?: string | undefined;
  readonly actions?: ReadonlyArray<ChartAction> | undefined;
}

export type InlineChartSpec =
  | BarChartSpec
  | LineChartSpec
  | KpiChartSpec
  | CompareChartSpec
  | MonitorChartSpec;

const MAX_POINTS = 50;
const MAX_SERIES = 6;
const MAX_LABEL_LENGTH = 80;
const MAX_ACTIONS = 4;
const MAX_MONITOR_METRICS = 8;
const MAX_LOSS_POINTS = 200;
const MAX_ACTION_LABEL_LENGTH = 40;
const MAX_ACTION_PROMPT_LENGTH = 2_000;
const MIN_NUMERIC_RATIO = 0.7;

const UNIT_PATTERN = /^([+-]?\d+(?:\.\d+)?)\s*(%|ms|s|GiB|MB|GB|KB|TB|x\/s|tok\/s|fps|x)?$/i;
const PREFIX_CURRENCY_PATTERN = /^(\$)\s*([+-]?\d+(?:\.\d+)?)$/;

const SVG_PALETTE = ["#47739a", "#52525b", "#4b8066", "#a87032", "#a64c56", "#73736f"] as const;
// Ink at 30% on white, opaque so exported files look the same in every viewer.
const SVG_NEUTRAL_BAR = "#bbbbbb";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asTrimmedString(value: unknown, maxLength = MAX_LABEL_LENGTH): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0) return undefined;
  return trimmed.length > maxLength ? trimmed.slice(0, maxLength) : trimmed;
}

function asFiniteNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const cleaned = value.trim().replaceAll(",", "");
    if (cleaned.length === 0) return undefined;
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function asKpiTone(value: unknown): KpiTone | undefined {
  if (value === "positive" || value === "negative" || value === "neutral") return value;
  return undefined;
}

function inferKpiTone(delta: string | undefined): KpiTone {
  if (!delta) return "neutral";
  const trimmed = delta.trim();
  if (trimmed.startsWith("+")) return "positive";
  if (trimmed.startsWith("-")) return "negative";
  return "neutral";
}

/** Skips unusable entries, so a bad action never costs the reader the chart. */
function parseActions(raw: unknown): { readonly actions?: ReadonlyArray<ChartAction> } {
  if (!Array.isArray(raw)) return {};
  const actions: ChartAction[] = [];
  for (const entry of raw) {
    if (actions.length === MAX_ACTIONS) break;
    const row = asRecord(entry);
    const label = asTrimmedString(row?.label, MAX_ACTION_LABEL_LENGTH);
    const prompt = asTrimmedString(row?.prompt, MAX_ACTION_PROMPT_LENGTH);
    if (!label || !prompt) continue;
    const variant = row?.variant;
    actions.push({
      label,
      prompt,
      ...(variant === "primary" || variant === "secondary" ? { variant } : {}),
    });
  }
  return actions.length > 0 ? { actions } : {};
}

function parseBarSpec(obj: Record<string, unknown>): BarChartSpec | null {
  const rawItems = Array.isArray(obj.items) ? obj.items : Array.isArray(obj.data) ? obj.data : null;
  if (!rawItems || rawItems.length === 0 || rawItems.length > MAX_POINTS) return null;

  const items: BarChartItem[] = [];
  for (const entry of rawItems) {
    const row = asRecord(entry);
    if (!row) return null;
    const label = asTrimmedString(row.label ?? row.name ?? row.x);
    const value = asFiniteNumber(row.value ?? row.y);
    if (!label || value === undefined) return null;
    const baseline = asFiniteNumber(row.baseline);
    const note = asTrimmedString(row.note, 120);
    items.push({
      label,
      value,
      ...(baseline !== undefined ? { baseline } : {}),
      ...(note !== undefined ? { note } : {}),
    });
  }

  return {
    kind: "bar",
    ...(asTrimmedString(obj.title) ? { title: asTrimmedString(obj.title) } : {}),
    ...(asTrimmedString(obj.subtitle, 140) ? { subtitle: asTrimmedString(obj.subtitle, 140) } : {}),
    ...(asTrimmedString(obj.unit, 16) ? { unit: asTrimmedString(obj.unit, 16) } : {}),
    items,
    ...parseActions(obj.actions),
  };
}

function parseLineSpec(obj: Record<string, unknown>): LineChartSpec | null {
  if (!Array.isArray(obj.labels) || !Array.isArray(obj.series)) return null;
  if (
    obj.labels.length < 2 ||
    obj.labels.length > MAX_POINTS ||
    obj.series.length === 0 ||
    obj.series.length > MAX_SERIES
  ) {
    return null;
  }

  const labels: string[] = [];
  for (const entry of obj.labels) {
    const label =
      typeof entry === "number" && Number.isFinite(entry) ? String(entry) : asTrimmedString(entry);
    if (!label) return null;
    labels.push(label);
  }

  const series: LineChartSeries[] = [];
  for (const entry of obj.series) {
    const row = asRecord(entry);
    if (!row || !Array.isArray(row.values) || row.values.length !== labels.length) return null;
    const name = asTrimmedString(row.name ?? row.label);
    if (!name) return null;
    const values: Array<number | null> = [];
    for (const rawValue of row.values) {
      const value = rawValue === null ? null : asFiniteNumber(rawValue);
      if (value === undefined) return null;
      values.push(value);
    }
    series.push({ name, values });
  }
  if (series.every(({ values }) => values.every((value) => value === null))) return null;

  return {
    kind: "line",
    ...(asTrimmedString(obj.title) ? { title: asTrimmedString(obj.title) } : {}),
    ...(asTrimmedString(obj.subtitle, 140) ? { subtitle: asTrimmedString(obj.subtitle, 140) } : {}),
    ...(asTrimmedString(obj.unit, 16) ? { unit: asTrimmedString(obj.unit, 16) } : {}),
    labels,
    series,
    ...parseActions(obj.actions),
  };
}

function parseKpiSpec(obj: Record<string, unknown>): KpiChartSpec | null {
  const rawItems = Array.isArray(obj.items)
    ? obj.items
    : Array.isArray(obj.metrics)
      ? obj.metrics
      : null;
  if (!rawItems || rawItems.length === 0 || rawItems.length > MAX_POINTS) return null;

  const items: KpiChartItem[] = [];
  for (const entry of rawItems) {
    const row = asRecord(entry);
    if (!row) return null;
    const label = asTrimmedString(row.label ?? row.name);
    const rawValue = row.value;
    const value =
      typeof rawValue === "number" && Number.isFinite(rawValue)
        ? formatCompactNumber(rawValue)
        : asTrimmedString(rawValue, 40);
    if (!label || !value) return null;
    const delta = asTrimmedString(row.delta, 32);
    const tone = asKpiTone(row.tone) ?? inferKpiTone(delta);
    items.push({
      label,
      value,
      ...(delta !== undefined ? { delta } : {}),
      tone,
    });
  }

  return {
    kind: "kpi",
    ...(asTrimmedString(obj.title) ? { title: asTrimmedString(obj.title) } : {}),
    ...(asTrimmedString(obj.subtitle, 140) ? { subtitle: asTrimmedString(obj.subtitle, 140) } : {}),
    items,
    ...parseActions(obj.actions),
  };
}

function parseCompareValue(raw: unknown): string | undefined {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return formatCompactNumber(raw);
  }
  return asTrimmedString(raw, 48);
}

function parseCompareSpec(obj: Record<string, unknown>): CompareChartSpec | null {
  const rawItems = Array.isArray(obj.items) ? obj.items : Array.isArray(obj.rows) ? obj.rows : null;
  if (!rawItems || rawItems.length === 0 || rawItems.length > 20) return null;

  const items: CompareChartItem[] = [];
  for (const entry of rawItems) {
    const row = asRecord(entry);
    if (!row) return null;
    const label = asTrimmedString(row.label ?? row.metric ?? row.name);
    const before = parseCompareValue(row.before);
    const after = parseCompareValue(row.after);
    if (!label || !before || !after) return null;
    const delta = asTrimmedString(row.delta, 32);
    const tone = asKpiTone(row.tone) ?? inferKpiTone(delta);
    items.push({
      label,
      before,
      after,
      ...(delta !== undefined ? { delta } : {}),
      tone,
    });
  }

  return {
    kind: "compare",
    ...(asTrimmedString(obj.title) ? { title: asTrimmedString(obj.title) } : {}),
    ...(asTrimmedString(obj.subtitle, 140) ? { subtitle: asTrimmedString(obj.subtitle, 140) } : {}),
    ...(asTrimmedString(obj.beforeLabel, 32)
      ? { beforeLabel: asTrimmedString(obj.beforeLabel, 32) }
      : {}),
    ...(asTrimmedString(obj.afterLabel, 32)
      ? { afterLabel: asTrimmedString(obj.afterLabel, 32) }
      : {}),
    ...(asTrimmedString(obj.summary, 240) ? { summary: asTrimmedString(obj.summary, 240) } : {}),
    items,
    ...parseActions(obj.actions),
  };
}

/** A job report is written mid-run, so an unusable field is left out instead of failing the card. */
function parseMonitorSpec(obj: Record<string, unknown>): MonitorChartSpec | null {
  const title = asTrimmedString(obj.title);
  const subtitle = asTrimmedString(obj.subtitle, 140);
  const status =
    obj.status === "running" || obj.status === "completed" || obj.status === "warning"
      ? obj.status
      : undefined;
  const progress = asFiniteNumber(obj.progressPct);
  const stepLabel = asTrimmedString(obj.stepLabel);
  const eta = asTrimmedString(obj.eta, 40);
  const metrics = (Array.isArray(obj.metrics) ? obj.metrics : [])
    .flatMap((entry): ReadonlyArray<MonitorMetric> => {
      const row = asRecord(entry);
      const label = asTrimmedString(row?.label ?? row?.name);
      const value = parseCompareValue(row?.value);
      return label && value ? [{ label, value }] : [];
    })
    .slice(0, MAX_MONITOR_METRICS);
  const loss = (Array.isArray(obj.loss) ? obj.loss : [])
    .flatMap((entry) => asFiniteNumber(entry) ?? [])
    .slice(-MAX_LOSS_POINTS);
  const lossLabel = asTrimmedString(obj.lossLabel, 40);

  if (
    status === undefined &&
    progress === undefined &&
    stepLabel === undefined &&
    metrics.length === 0 &&
    loss.length < 2
  ) {
    return null;
  }
  return {
    kind: "monitor",
    ...(title ? { title } : {}),
    ...(subtitle ? { subtitle } : {}),
    ...(status ? { status } : {}),
    ...(progress !== undefined ? { progressPct: Math.min(100, Math.max(0, progress)) } : {}),
    ...(stepLabel ? { stepLabel } : {}),
    ...(eta ? { eta } : {}),
    ...(metrics.length > 0 ? { metrics } : {}),
    ...(loss.length >= 2 ? { loss } : {}),
    ...(lossLabel ? { lossLabel } : {}),
    ...parseActions(obj.actions),
  };
}

/** `language` is the block's fence, which says what a spec without its own `type` is. */
export function parseChartSpec(raw: string, language?: string): InlineChartSpec | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  const obj = asRecord(parsed);
  if (!obj) return null;

  const declared = asTrimmedString(obj.kind ?? obj.type, 16)?.toLowerCase();
  if (declared === "bar") return parseBarSpec(obj);
  if (declared === "line") return parseLineSpec(obj);
  if (declared === "kpi" || declared === "metrics") return parseKpiSpec(obj);
  if (declared === "compare" || declared === "comparison") return parseCompareSpec(obj);
  if (declared === "monitor" || declared === "training") return parseMonitorSpec(obj);

  if (language === "ntpo-monitor" || language === "ntpo-training") return parseMonitorSpec(obj);
  if (Array.isArray(obj.metrics)) return parseKpiSpec(obj);
  if (Array.isArray(obj.series) && Array.isArray(obj.labels)) return parseLineSpec(obj);
  if (Array.isArray(obj.items) || Array.isArray(obj.data)) return parseBarSpec(obj);
  return null;
}

export function formatCompactNumber(value: number, unit?: string): string {
  const abs = Math.abs(value);
  let formatted: string;
  if (Number.isInteger(value)) {
    formatted = value.toLocaleString("en-US");
  } else if (abs >= 100) {
    formatted = value.toFixed(1);
  } else if (abs >= 1) {
    formatted = value.toFixed(2).replace(/\.?0+$/, "");
  } else if (abs < 0.001 && abs > 1e-12) {
    formatted = Number(value.toPrecision(3)).toExponential();
  } else {
    formatted = value.toFixed(3).replace(/\.?0+$/, "");
  }
  if (!unit) return formatted;
  if (unit === "$") return `${value < 0 ? "-" : ""}$${formatted.replace(/^-/, "")}`;
  return `${formatted}${unit}`;
}

export function parseNumericCell(raw: string): { value: number; unit?: string } | null {
  const cleaned = raw.trim().replaceAll(",", "").replaceAll("\u00a0", " ");
  if (cleaned.length === 0) return null;

  const currencyMatch = PREFIX_CURRENCY_PATTERN.exec(cleaned);
  if (currencyMatch && currencyMatch[1]) {
    const value = Number(currencyMatch[2]);
    if (Number.isFinite(value)) return { value, unit: currencyMatch[1] };
  }

  const match = UNIT_PATTERN.exec(cleaned);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;
  const unit = match[2];
  return unit ? { value, unit } : { value };
}

function readTableMatrix(table: HTMLTableElement): {
  headers: ReadonlyArray<string>;
  rows: ReadonlyArray<ReadonlyArray<string>>;
} | null {
  const theadRows = table.querySelectorAll("thead tr");
  const tbodyRows = table.querySelectorAll("tbody tr");
  const allRows = table.querySelectorAll("tr");

  const headerRow = theadRows[0] ?? allRows[0];
  if (!headerRow) return null;
  const headers = Array.from(headerRow.querySelectorAll("th, td"), (cell) =>
    (cell.textContent ?? "").trim(),
  );
  if (headers.length < 2) return null;

  const dataRowElements =
    tbodyRows.length > 0 ? Array.from(tbodyRows) : Array.from(allRows).slice(1);
  if (dataRowElements.length < 2 || dataRowElements.length > MAX_POINTS) return null;

  const rows = dataRowElements.map((row) =>
    Array.from(row.querySelectorAll("th, td"), (cell) => (cell.textContent ?? "").trim()),
  );
  return { headers, rows };
}

export function extractChartFromMatrix(
  headers: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<string>>,
): InlineChartSpec | null {
  if (headers.length < 2 || rows.length < 2 || rows.length > MAX_POINTS) return null;
  const numericColumns: Array<{
    index: number;
    name: string;
    values: Array<number | null>;
    unit?: string;
  }> = [];

  for (let col = 1; col < headers.length; col += 1) {
    const name = headers[col];
    if (!name) continue;
    const values: Array<number | null> = [];
    const units = new Set<string>();
    let validCount = 0;
    for (const row of rows) {
      const cell = row[col] ?? "";
      const parsed = parseNumericCell(cell);
      if (parsed) {
        values.push(parsed.value);
        if (parsed.unit) units.add(parsed.unit);
        validCount += 1;
      } else {
        values.push(null);
      }
    }
    if (validCount >= 2 && validCount / rows.length >= MIN_NUMERIC_RATIO) {
      const unit = units.size === 1 ? Array.from(units)[0] : undefined;
      numericColumns.push({ index: col, name, values, ...(unit ? { unit } : {}) });
    }
    if (numericColumns.length >= MAX_SERIES) break;
  }

  if (numericColumns.length === 0) return null;

  const labels = rows.map((row, idx) => (row[0] ?? "").trim() || `#${idx + 1}`);

  if (numericColumns.length === 1) {
    const col = numericColumns[0];
    if (!col) return null;
    const items: BarChartItem[] = [];
    for (let i = 0; i < rows.length; i += 1) {
      const value = col.values[i];
      if (value === null || value === undefined) continue;
      items.push({ label: labels[i] ?? `#${i + 1}`, value });
    }
    if (items.length < 2) return null;
    return {
      kind: "bar",
      title: col.name,
      ...(col.unit ? { unit: col.unit } : {}),
      items,
    };
  }

  const sharedUnits = new Set(numericColumns.flatMap((col) => (col.unit ? [col.unit] : [])));
  const unit =
    sharedUnits.size === 1 && numericColumns.every((col) => col.unit === Array.from(sharedUnits)[0])
      ? Array.from(sharedUnits)[0]
      : undefined;

  const series: LineChartSeries[] = numericColumns.map((col) => ({
    name: col.name,
    values: col.values,
  }));

  return {
    kind: "line",
    labels,
    series,
    ...(unit ? { unit } : {}),
  };
}

export function extractChartFromTable(table: HTMLTableElement): InlineChartSpec | null {
  const matrix = readTableMatrix(table);
  if (!matrix) return null;
  return extractChartFromMatrix(matrix.headers, matrix.rows);
}

export function lineSpecToBarSpec(spec: LineChartSpec, seriesIndex = 0): BarChartSpec {
  const active = spec.series[seriesIndex] ?? spec.series[0];
  const items: BarChartItem[] = active
    ? spec.labels.flatMap((label, idx) => {
        const value = active.values[idx] ?? null;
        return value === null ? [] : [{ label, value }];
      })
    : [];
  return {
    kind: "bar",
    ...(spec.title ? { title: spec.title } : {}),
    ...(active ? { subtitle: active.name } : {}),
    ...(spec.unit ? { unit: spec.unit } : {}),
    items,
  };
}

/** The one bar worth the accent: the highest value, or null when it is alone or tied. */
export function leadingBarIndex(items: ReadonlyArray<BarChartItem>): number | null {
  if (items.length < 2) return null;
  const highest = Math.max(...items.map((item) => item.value));
  const index = items.findIndex((item) => item.value === highest);
  return items.some((item, idx) => idx !== index && item.value === highest) ? null : index;
}

export function computeBarDeltaPercent(value: number, baseline: number): number | null {
  if (!Number.isFinite(value) || !Number.isFinite(baseline) || baseline === 0) return null;
  return ((value - baseline) / Math.abs(baseline)) * 100;
}

export function escapeXml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderSvgHeader(width: number, height: number, title?: string, subtitle?: string): string {
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="system-ui, -apple-system, sans-serif">`,
    `<rect width="${width}" height="${height}" rx="12" fill="#ffffff" stroke="#e5e5e2"/>`,
  ];
  if (title) {
    parts.push(
      `<text x="24" y="34" font-size="16" font-weight="600" fill="#1c1c1b">${escapeXml(title)}</text>`,
    );
  }
  if (subtitle) {
    parts.push(
      `<text x="24" y="${title ? 54 : 34}" font-size="12" fill="#666662">${escapeXml(subtitle)}</text>`,
    );
  }
  return parts.join("");
}

/** The value axis of a line chart, with a little room past both ends. */
export function lineValueAxis(series: ReadonlyArray<LineChartSeries>): {
  readonly min: number;
  readonly range: number;
} {
  const values = series.flatMap((s) => s.values.filter((value) => value !== null));
  const lowest = Math.min(...values);
  const span = Math.max(...values) - lowest || 1;
  return { min: lowest - span * 0.08, range: span * 1.16 };
}

/** Path data that starts over after a gap, so no line crosses a missing value. */
export function linePathData(
  values: ReadonlyArray<number | null>,
  xFor: (index: number) => number,
  yFor: (value: number) => number,
): string {
  return values
    .flatMap((value, idx) => {
      if (value === null) return [];
      const command = (values[idx - 1] ?? null) === null ? "M" : "L";
      return [`${command} ${xFor(idx).toFixed(1)},${yFor(value).toFixed(1)}`];
    })
    .join(" ");
}

/** Polyline points for `values` across a box, lowest value at the bottom. */
export function sparklinePoints(
  values: ReadonlyArray<number>,
  box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): string {
  const min = Math.min(...values);
  const range = Math.max(...values) - min;
  const step = values.length > 1 ? box.width / (values.length - 1) : 0;
  return values
    .map((value, idx) => {
      const ratio = range === 0 ? 0.5 : (value - min) / range;
      const y = box.y + box.height - ratio * box.height;
      return `${(box.x + idx * step).toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

export function lossRangeText(loss: ReadonlyArray<number>): string {
  const first = loss[0];
  const last = loss.at(-1);
  if (first === undefined || last === undefined) return "";
  return `${formatCompactNumber(first)} → ${formatCompactNumber(last)}`;
}

const MONITOR_SVG_STATUS = {
  running: { label: "Running", color: "#47739a" },
  completed: { label: "Completed", color: "#4b8066" },
  warning: { label: "Needs attention", color: "#a87032" },
} as const satisfies Record<MonitorStatus, { label: string; color: string }>;

function buildMonitorSvgMarkup(spec: MonitorChartSpec): string {
  const width = 640;
  const left = 24;
  const right = width - 24;
  const parts: string[] = [];
  let y = spec.title || spec.subtitle ? 72 : 24;

  const status = spec.status ? MONITOR_SVG_STATUS[spec.status] : undefined;
  const detail = [spec.stepLabel, spec.eta ? `ETA ${spec.eta}` : undefined]
    .filter((part) => part !== undefined)
    .join(" · ");
  if (status || detail) {
    if (status) {
      parts.push(
        `<circle cx="${left + 4}" cy="${y + 10}" r="4" fill="${status.color}"/>`,
        `<text x="${left + 16}" y="${y + 14}" font-size="12" font-weight="600" fill="#1c1c1b">${status.label}</text>`,
      );
    }
    if (detail) {
      parts.push(
        `<text x="${right}" y="${y + 14}" text-anchor="end" font-size="12" fill="#666662">${escapeXml(detail)}</text>`,
      );
    }
    y += 28;
  }
  if (spec.progressPct !== undefined) {
    const trackWidth = right - left - 56;
    const filled = (spec.progressPct / 100) * trackWidth;
    parts.push(
      `<rect x="${left}" y="${y + 2}" width="${trackWidth}" height="10" rx="4" fill="#f2f2ef"/>`,
      `<rect x="${left}" y="${y + 2}" width="${filled.toFixed(1)}" height="10" rx="4" fill="${SVG_PALETTE[0]}"/>`,
      `<text x="${right}" y="${y + 12}" text-anchor="end" font-size="12" font-weight="600" fill="#1c1c1b">${escapeXml(formatCompactNumber(spec.progressPct, "%"))}</text>`,
    );
    y += 32;
  }
  const metrics = spec.metrics ?? [];
  const columns = Math.min(metrics.length, 4);
  metrics.forEach((metric, idx) => {
    const x = left + (idx % columns) * ((right - left) / columns);
    const rowY = y + Math.floor(idx / columns) * 48;
    parts.push(
      `<text x="${x}" y="${rowY + 12}" font-size="11" fill="#666662">${escapeXml(metric.label.slice(0, 20))}</text>`,
      `<text x="${x}" y="${rowY + 31}" font-size="15" font-weight="600" fill="#1c1c1b">${escapeXml(metric.value.slice(0, 16))}</text>`,
    );
  });
  if (columns > 0) y += Math.ceil(metrics.length / columns) * 48;
  if (spec.loss) {
    parts.push(
      `<text x="${left}" y="${y + 12}" font-size="11" fill="#666662">${escapeXml(spec.lossLabel ?? "Loss")}</text>`,
      `<text x="${right}" y="${y + 12}" text-anchor="end" font-size="11" fill="#1c1c1b">${escapeXml(lossRangeText(spec.loss))}</text>`,
      `<polyline fill="none" stroke="${SVG_PALETTE[0]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="${sparklinePoints(spec.loss, { x: left, y: y + 24, width: right - left, height: 64 })}"/>`,
    );
    y += 96;
  }
  return `${renderSvgHeader(width, y + 16, spec.title, spec.subtitle)}${parts.join("")}</svg>`;
}

export function buildChartSvgMarkup(spec: InlineChartSpec): string {
  if (spec.kind === "monitor") return buildMonitorSvgMarkup(spec);

  if (spec.kind === "bar") {
    const width = 640;
    const headerHeight = spec.title || spec.subtitle ? 72 : 28;
    const rowHeight = 36;
    const height = headerHeight + spec.items.length * rowHeight + 24;
    const maxVal = Math.max(...spec.items.map((item) => Math.abs(item.value)), 1e-9);
    const labelX = 24;
    const barX = 180;
    const maxBarWidth = 340;
    const leading = leadingBarIndex(spec.items);
    const rows = spec.items
      .map((item, idx) => {
        const y = headerHeight + idx * rowHeight;
        const barWidth = Math.max(2, (Math.abs(item.value) / maxVal) * maxBarWidth);
        const valueText = formatCompactNumber(item.value, spec.unit);
        return [
          `<text x="${labelX}" y="${y + 18}" font-size="12" fill="#3f3f3c">${escapeXml(item.label.slice(0, 22))}</text>`,
          `<rect x="${barX}" y="${y + 6}" width="${maxBarWidth}" height="16" rx="4" fill="#f2f2ef"/>`,
          `<rect x="${barX}" y="${y + 6}" width="${barWidth.toFixed(1)}" height="16" rx="4" fill="${idx === leading ? SVG_PALETTE[0] : SVG_NEUTRAL_BAR}"/>`,
          `<text x="${barX + maxBarWidth + 12}" y="${y + 18}" font-size="12" font-weight="600" fill="#1c1c1b">${escapeXml(valueText)}</text>`,
        ].join("");
      })
      .join("");
    return `${renderSvgHeader(width, height, spec.title, spec.subtitle)}${rows}</svg>`;
  }

  if (spec.kind === "line") {
    const width = 680;
    const headerHeight = spec.title || spec.subtitle ? 72 : 28;
    const plotTop = headerHeight + 12;
    const plotLeft = 64;
    const plotRight = width - 28;
    const plotWidth = plotRight - plotLeft;
    const plotHeight = 200;
    const plotBottom = plotTop + plotHeight;
    const height = plotBottom + 56;
    const { min, range } = lineValueAxis(spec.series);
    const xStep = spec.labels.length > 1 ? plotWidth / (spec.labels.length - 1) : 0;
    const xFor = (idx: number) => plotLeft + idx * xStep;
    const yFor = (value: number) => plotBottom - ((value - min) / range) * plotHeight;

    const grid = [0, 0.25, 0.5, 0.75, 1]
      .map((ratio) => {
        const y = plotBottom - ratio * plotHeight;
        const val = min + ratio * range;
        return [
          `<line x1="${plotLeft}" y1="${y.toFixed(1)}" x2="${plotRight}" y2="${y.toFixed(1)}" stroke="#e5e5e2" stroke-dasharray="3 3"/>`,
          `<text x="${plotLeft - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#666662">${escapeXml(formatCompactNumber(val, spec.unit))}</text>`,
        ].join("");
      })
      .join("");

    const lines = spec.series
      .map((s, sIdx) => {
        const color = SVG_PALETTE[sIdx % SVG_PALETTE.length] ?? SVG_PALETTE[0];
        // A value between two gaps has no line to show it.
        const alone = s.values
          .map((value, idx) =>
            value !== null &&
            (s.values[idx - 1] ?? null) === null &&
            (s.values[idx + 1] ?? null) === null
              ? `<circle cx="${xFor(idx).toFixed(1)}" cy="${yFor(value).toFixed(1)}" r="2.5" fill="${color}"/>`
              : "",
          )
          .join("");
        return `<path fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" d="${linePathData(s.values, xFor, yFor)}"/>${alone}`;
      })
      .join("");

    const xLabels = spec.labels
      .map((label, idx) => {
        if (
          spec.labels.length > 10 &&
          idx !== 0 &&
          idx !== spec.labels.length - 1 &&
          idx % Math.ceil(spec.labels.length / 6) !== 0
        ) {
          return "";
        }
        return `<text x="${xFor(idx).toFixed(1)}" y="${plotBottom + 18}" text-anchor="middle" font-size="11" fill="#666662">${escapeXml(label.slice(0, 12))}</text>`;
      })
      .join("");

    const legend = spec.series
      .map((s, sIdx) => {
        const color = SVG_PALETTE[sIdx % SVG_PALETTE.length] ?? SVG_PALETTE[0];
        const lx = plotLeft + sIdx * 110;
        const ly = plotBottom + 40;
        return `<rect x="${lx}" y="${ly - 7}" width="10" height="3" rx="1.5" fill="${color}"/><text x="${lx + 14}" y="${ly - 2}" font-size="11" fill="#3f3f3c">${escapeXml(s.name.slice(0, 14))}</text>`;
      })
      .join("");

    return `${renderSvgHeader(width, height, spec.title, spec.subtitle)}${grid}${lines}${xLabels}${legend}</svg>`;
  }

  if (spec.kind === "compare") {
    const width = 640;
    const headerHeight = spec.title || spec.subtitle ? 72 : 24;
    const colHeaderHeight = 24;
    const rowHeight = 36;
    const summaryHeight = spec.summary ? 36 : 0;
    const height =
      headerHeight + colHeaderHeight + spec.items.length * rowHeight + summaryHeight + 20;
    const colHeaders = [
      `<text x="24" y="${headerHeight + 14}" font-size="11" fill="#666662">Metric</text>`,
      `<text x="250" y="${headerHeight + 14}" font-size="11" fill="#666662">${escapeXml(spec.beforeLabel ?? "Before")}</text>`,
      `<text x="390" y="${headerHeight + 14}" font-size="11" fill="#666662">${escapeXml(spec.afterLabel ?? "After")}</text>`,
      `<line x1="24" y1="${headerHeight + 22}" x2="${width - 24}" y2="${headerHeight + 22}" stroke="#e5e5e2"/>`,
    ].join("");
    const rows = spec.items
      .map((item, idx) => {
        const y = headerHeight + colHeaderHeight + idx * rowHeight;
        const deltaColor =
          item.tone === "positive" ? "#335c48" : item.tone === "negative" ? "#82353e" : "#666662";
        return [
          `<text x="24" y="${y + 22}" font-size="13" fill="#1c1c1b">${escapeXml(item.label)}</text>`,
          `<text x="250" y="${y + 22}" font-size="13" fill="#666662">${escapeXml(item.before)}</text>`,
          `<text x="390" y="${y + 22}" font-size="13" font-weight="600" fill="#1c1c1b">${escapeXml(item.after)}</text>`,
          item.delta
            ? `<text x="530" y="${y + 22}" font-size="12" font-weight="600" fill="${deltaColor}">${escapeXml(item.delta)}</text>`
            : "",
          `<line x1="24" y1="${y + rowHeight}" x2="${width - 24}" y2="${y + rowHeight}" stroke="#f2f2ef"/>`,
        ].join("");
      })
      .join("");
    const summaryMarkup = spec.summary
      ? `<text x="24" y="${headerHeight + colHeaderHeight + spec.items.length * rowHeight + 24}" font-size="12" fill="#52525b">${escapeXml(spec.summary)}</text>`
      : "";
    return `${renderSvgHeader(width, height, spec.title, spec.subtitle)}${colHeaders}${rows}${summaryMarkup}</svg>`;
  }

  const width = 640;
  const cols = Math.min(spec.items.length, 3);
  const rowsCount = Math.ceil(spec.items.length / cols);
  const headerHeight = spec.title || spec.subtitle ? 72 : 24;
  const cellWidth = (width - 48) / cols;
  const cellHeight = 76;
  const height = headerHeight + rowsCount * cellHeight + 24;
  const cards = spec.items
    .map((item, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = 24 + col * cellWidth;
      const y = headerHeight + row * cellHeight;
      const deltaColor =
        item.tone === "positive" ? "#335c48" : item.tone === "negative" ? "#82353e" : "#666662";
      return [
        `<text x="${x}" y="${y + 18}" font-size="12" fill="#666662">${escapeXml(item.label)}</text>`,
        `<text x="${x}" y="${y + 44}" font-size="22" font-weight="600" fill="#1c1c1b">${escapeXml(item.value)}</text>`,
        item.delta
          ? `<text x="${x}" y="${y + 62}" font-size="12" font-weight="500" fill="${deltaColor}">${escapeXml(item.delta)}</text>`
          : "",
      ].join("");
    })
    .join("");
  return `${renderSvgHeader(width, height, spec.title, spec.subtitle)}${cards}</svg>`;
}
