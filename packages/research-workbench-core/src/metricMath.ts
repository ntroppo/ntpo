export type Direction = "lower" | "higher";
export type Metric = {
  value: number;
  unit: string;
  direction: Direction;
  conditions: Record<string, string>;
};
const aliases = new Map([
  ["sec", "s"],
  ["secs", "s"],
  ["seconds", "s"],
  ["usec", "us"],
  ["usecs", "us"],
  ["µs", "us"],
  ["μs", "us"],
  ["nsec", "ns"],
  ["nsecs", "ns"],
  ["msec", "ms"],
  ["msecs", "ms"],
  ["mins", "min"],
  ["minute", "min"],
  ["minutes", "min"],
  ["percent", "%"],
  ["pct", "%"],
  ["fraction", "ratio"],
]);
const nanoseconds = new Map([
  ["ns", 1],
  ["us", 1_000],
  ["ms", 1_000_000],
  ["s", 1_000_000_000],
  ["min", 60_000_000_000],
]);

export function normalizeUnit(unit: string): string {
  const key = unit.trim().toLowerCase();
  return aliases.get(key) ?? key;
}

export function unitsComparable(from: string, to: string): boolean {
  return convert(1, from, to) !== null;
}

export function convert(value: number, from: string, to: string): number | null {
  if (!Number.isFinite(value)) return null;
  const trimmedFrom = from.trim();
  const trimmedTo = to.trim();
  if (!trimmedFrom || !trimmedTo) return null;
  if (trimmedFrom === trimmedTo) return value;
  const source = normalizeUnit(trimmedFrom);
  const target = normalizeUnit(trimmedTo);
  if (!source || !target) return null;
  // Unknown units may be case-sensitive (MB vs Mb). Only exact identity is safe for them.
  if (source === target && (nanoseconds.has(source) || source === "%" || source === "ratio"))
    return value;
  let result: number;
  if (source === "%" && target === "ratio") result = value / 100;
  else if (source === "ratio" && target === "%") result = value * 100;
  else {
    const a = nanoseconds.get(source);
    const b = nanoseconds.get(target);
    if (a === undefined || b === undefined) return null;
    result = a > b ? value * (a / b) : value / (b / a);
  }
  return Number.isFinite(result) ? result : null;
}
export function calculate(base: Metric, next: Metric) {
  const b = base.value,
    c = convert(next.value, next.unit, base.unit);
  if (c === null || !Number.isFinite(b) || base.direction !== next.direction)
    throw Error("INCOMPARABLE_PAIR");
  const diff = c - b;
  const relative = b > 0 ? (100 * diff) / b : null;
  const improvement = relative === null ? null : base.direction === "lower" ? -relative : relative;
  const unit = normalizeUnit(base.unit);
  const isTime = nanoseconds.has(unit) || unit === "ms/req" || unit === "ms/token";
  const speedup = b > 0 && c > 0 && isTime ? b / c : null;
  if ([relative, diff, speedup].some((n) => n !== null && !Number.isFinite(n)))
    throw Error("OUT_OF_RANGE");
  return { diff, unit: unit === "%" ? "%p" : base.unit, relative, improvement, speedup };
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
