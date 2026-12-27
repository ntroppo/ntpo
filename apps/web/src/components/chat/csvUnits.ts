import { parseNumericCell } from "./markdownChartModel";

/** Sizes in each family's smallest unit. Only units within one family convert to each other. */
const UNIT_FAMILIES: ReadonlyArray<ReadonlyMap<string, number>> = [
  new Map([
    ["ns", 1],
    ["µs", 1e3],
    ["ms", 1e6],
    ["s", 1e9],
    ["min", 60e9],
    ["h", 3600e9],
  ]),
  new Map([
    ["B", 1],
    ["KB", 1e3],
    ["MB", 1e6],
    ["GB", 1e9],
    ["TB", 1e12],
  ]),
  new Map([
    ["B", 1],
    ["KiB", 1024],
    ["MiB", 1024 ** 2],
    ["GiB", 1024 ** 3],
    ["TiB", 1024 ** 4],
  ]),
];

const UNIT_BY_SPELLING: ReadonlyMap<string, string> = new Map([
  ...UNIT_FAMILIES.flatMap((family) =>
    Array.from(family.keys(), (unit) => [unit.toLowerCase(), unit] as const),
  ),
  ...["%", "x", "x/s", "tok/s", "fps"].map((unit) => [unit, unit] as const),
  ["us", "µs"],
  // The Greek letter, which looks like the micro sign above.
  ["μs", "µs"],
]);

const MEASURED_NUMBER = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(\D\S*)?$/i;

export interface MeasuredCell {
  readonly value: number;
  /** Empty for a plain number. */
  readonly unit: string;
}

export function parseMeasuredCell(raw: string): MeasuredCell | null {
  const cleaned = raw.trim().replaceAll(",", "");
  const match = MEASURED_NUMBER.exec(cleaned);
  if (!match) {
    const currency = parseNumericCell(cleaned);
    return currency && { value: currency.value, unit: currency.unit ?? "" };
  }
  const value = Number(match[1]);
  const spelling = match[2] ?? "";
  // A lowercase "b" counts bits or billions, never bytes.
  if (!Number.isFinite(value) || spelling === "b") return null;
  const unit = spelling === "" ? "" : UNIT_BY_SPELLING.get(spelling.toLowerCase());
  return unit === undefined ? null : { value, unit };
}

/**
 * The unit every given one converts to: seconds when present, otherwise the largest.
 * Null when they cannot be compared, which includes a plain number beside a measured one.
 */
export function commonUnit(units: Iterable<string>): string | null {
  const distinct = Array.from(new Set(units));
  const [only = ""] = distinct;
  if (distinct.length <= 1) return only;
  const family = UNIT_FAMILIES.find((sizes) => distinct.every((unit) => sizes.has(unit)));
  if (family === undefined) return null;
  if (distinct.includes("s")) return "s";
  return distinct.reduce((largest, unit) =>
    (family.get(unit) ?? 0) > (family.get(largest) ?? 0) ? unit : largest,
  );
}

/** Both units must share a `commonUnit`. */
export function convertUnit(value: number, from: string, to: string): number {
  if (from === to) return value;
  const family = UNIT_FAMILIES.find((sizes) => sizes.has(from) && sizes.has(to));
  return (value * (family?.get(from) ?? 1)) / (family?.get(to) ?? 1);
}
