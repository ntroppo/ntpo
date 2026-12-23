export interface MeasureStats {
  readonly stdDev: number | null;
  readonly sampleCount: number;
  readonly samples: ReadonlyArray<number>;
}

export type GuardrailOperator = ">=" | "<=" | ">" | "<";

export interface SecondaryMetricView {
  readonly metric: string;
  readonly unit?: string | null | undefined;
  readonly baseline: number | null;
  readonly condition: number | null;
  readonly baselineStdDev?: number | null | undefined;
  readonly conditionStdDev?: number | null | undefined;
  readonly lowerIsBetter?: boolean | undefined;
  readonly guardrail?:
    | {
        readonly operator: GuardrailOperator;
        readonly threshold: number;
        readonly passed: boolean | null;
      }
    | undefined;
}

export type Trend = "better" | "worse" | "neutral";

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;

/** Reads the optional repeat statistics a measurement may carry; older reports have none. */
export function measureStats(measure: unknown): MeasureStats {
  const raw = field(measure, "samples");
  const samples = Array.isArray(raw) ? raw.filter(finite) : [];
  const stdDev = field(measure, "stdDev");
  const count = field(measure, "sampleCount");
  return {
    stdDev: finite(stdDev) && stdDev >= 0 ? stdDev : null,
    sampleCount: finite(count) ? count : samples.length,
    samples,
  };
}

/** Reads optional secondary/guardrail metrics attached to a study material. */
export function secondaryMetricsOf(material: unknown): SecondaryMetricView[] {
  const raw = field(material, "secondaryMetrics");
  if (!Array.isArray(raw)) return [];
  const out: SecondaryMetricView[] = [];
  for (const item of raw) {
    const metric = field(item, "metric") ?? field(item, "name");
    if (typeof metric !== "string" || !metric.trim()) continue;
    const unitRaw = field(item, "unit");
    const baseline = field(item, "baseline");
    const condition = field(item, "condition");
    const baselineStdDev = field(item, "baselineStdDev");
    const conditionStdDev = field(item, "conditionStdDev");
    const lowerIsBetter = field(item, "lowerIsBetter");
    const g = field(item, "guardrail");
    const op = field(g, "operator");
    const threshold = field(g, "threshold");
    const passed = field(g, "passed");
    const validOp = op === ">=" || op === "<=" || op === ">" || op === "<";
    out.push({
      metric,
      unit: typeof unitRaw === "string" ? unitRaw : null,
      baseline: finite(baseline) ? baseline : null,
      condition: finite(condition) ? condition : null,
      baselineStdDev: finite(baselineStdDev) && baselineStdDev >= 0 ? baselineStdDev : null,
      conditionStdDev: finite(conditionStdDev) && conditionStdDev >= 0 ? conditionStdDev : null,
      ...(typeof lowerIsBetter === "boolean" ? { lowerIsBetter } : {}),
      ...(validOp && finite(threshold)
        ? {
            guardrail: {
              operator: op,
              threshold,
              passed: typeof passed === "boolean" ? passed : null,
            },
          }
        : {}),
    });
  }
  return out;
}

export function formatNum(value: number): string {
  if (!Number.isFinite(value)) return "-";
  const abs = Math.abs(value);
  if (abs >= 1000) return value.toFixed(1);
  if (abs >= 10) return Number(value.toFixed(2)).toString();
  return Number(value.toPrecision(4)).toString();
}

export function measureText(value: number, unit: string, stdDev?: number | null): string {
  const spread = stdDev != null && stdDev > 0 ? ` ± ${formatNum(stdDev)}` : "";
  return `${formatNum(value)}${spread}${unit && unit !== "%" ? " " : ""}${unit}`;
}

export function metricChange(from: number, to: number, unit: string, ko: boolean) {
  const points = unit === "%";
  if (!points && from === 0) return null;
  const difference = to - from;
  const delta = points ? difference : (difference / Math.abs(from)) * 100;
  if (!Number.isFinite(delta)) return null;
  // Suppress floating-point noise in percentage points. Keep small relative changes visible.
  const amount = points
    ? Number(delta.toPrecision(12))
    : Math.abs(delta) < 1
      ? Number(delta.toPrecision(2))
      : Number(delta.toFixed(1));
  const suffix = points ? (ko ? " %p" : " pp") : "%";
  return { amount, label: (amount > 0 ? "+" : "") + amount + suffix };
}

export function changeLabel(from: number, to: number, unit: string, ko: boolean): string | null {
  return metricChange(from, to, unit, ko)?.label.replace(/^-/u, "−") ?? null;
}

export function trendOf(from: number, to: number, lowerIsBetter: boolean | undefined): Trend {
  if (lowerIsBetter === undefined || from === to) return "neutral";
  return to < from === lowerIsBetter ? "better" : "worse";
}

export function trendWord(trend: Trend, ko: boolean): string | null {
  if (trend === "neutral") return null;
  return trend === "better" ? (ko ? "개선" : "better") : ko ? "악화" : "worse";
}

export function sampleMean(samples: ReadonlyArray<number>): number {
  return samples.reduce((sum, value) => sum + value / samples.length, 0);
}

/** Spreads marks over [-0.5, 0.5] so repeated values stay countable. */
export function jitter(index: number): number {
  return ((index * 0.618034 + 0.15) % 1) - 0.5;
}
