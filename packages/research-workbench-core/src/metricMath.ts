export type Direction = "lower" | "higher";
export type Metric = {
  value: number;
  unit: string;
  direction: Direction;
  conditions: Record<string, string>;
};
export function convert(value: number, from: string, to: string) {
  if (!Number.isFinite(value) || !from || !to) return null;
  if (from === to) return value;
  if (from === "s" && to === "ms") return value * 1000;
  if (from === "ms" && to === "s") return value / 1000;
  return null;
}
export function calculate(base: Metric, next: Metric) {
  const b = base.value,
    c = convert(next.value, next.unit, base.unit);
  if (c === null || !Number.isFinite(b) || base.direction !== next.direction)
    throw Error("INCOMPARABLE_PAIR");
  const diff = c - b;
  const relative = b > 0 ? (100 * diff) / b : null;
  const improvement = relative === null ? null : base.direction === "lower" ? -relative : relative;
  const speedup =
    b > 0 && c > 0 && ["ms", "s", "ms/req", "ms/token"].includes(base.unit) ? b / c : null;
  if ([relative, diff, speedup].some((n) => n !== null && !Number.isFinite(n)))
    throw Error("OUT_OF_RANGE");
  return { diff, unit: base.unit === "%" ? "%p" : base.unit, relative, improvement, speedup };
}
export function signed(n: number, unit = "%") {
  const sign = n < 0 ? "−" : n > 0 ? "+" : "";
  if (n !== 0 && Math.abs(n) < 0.1) return sign + "0.1" + unit + " 미만";
  return sign + Math.abs(n).toFixed(1) + (unit.startsWith("%") ? "" : " ") + unit;
}
export function summarize(
  samples: readonly number[],
  kind: "independent" | "repeated",
  stat: string,
) {
  if (!samples.length || stat !== "raw" || samples.some((n) => !Number.isFinite(n)))
    throw Error("INVALID_AGGREGATION");
  return { kind, count: samples.length, mean: samples.reduce((a, b) => a + b, 0) / samples.length };
}
