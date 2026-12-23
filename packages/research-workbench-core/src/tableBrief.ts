import { missingCell, numeric } from "./locators.ts";

type Point = { label: string; value: number; record: number };
type Range = {
  column: number;
  name: string;
  low: Point;
  high: Point;
  count: number;
  points: Point[];
};
export type Brief = {
  rows: number;
  unit: string;
  metrics: Range[];
  mixed: boolean;
  // A bounded display projection. Keep the small-table points used by report.view unchanged.
  series?: { label: string; condition: string; values: (number | null)[] }[];
  flags?: { column: number; values: string[] };
};

// An unfamiliar category is useful only if it gives each recurring label the
// same set of distinct conditions. Do not choose between competing partitions.
function repeatedCategory(
  header: string[],
  rows: string[][],
  method: number,
  hidden: readonly number[],
  flag: number,
) {
  if (method < 0 || rows.length < 4) return;
  const labels = rows.map((row) => row[method]?.trim() ?? "");
  const distinct = new Set(labels);
  if (distinct.size < 2 || distinct.has("") || distinct.size * 2 > rows.length) return;
  let found: number | undefined;
  for (let i = 0; i < Math.min(128, header.length); i++) {
    const name = header[i]?.trim();
    if (
      !name ||
      i === method ||
      i === flag ||
      hidden.includes(i) ||
      /^(?:id|.*_id|unit|seed|repeats?|trial|replicate|run|index|status|flag|significant.*)$/iu.test(
        name,
      )
    )
      continue;
    const groups = new Map<string, Set<string>>();
    for (const [j, row] of rows.entries()) {
      const key = row[i]?.trim();
      if (
        !key ||
        key.length > 80 ||
        /^(?:true|false|yes|no|예|아니요)$/iu.test(key) ||
        numeric(key).kind !== "invalid"
      )
        break;
      const seen = groups.get(key) ?? new Set<string>();
      const label = labels[j];
      if (!label || seen.has(label)) break;
      seen.add(label);
      groups.set(key, seen);
    }
    if (
      groups.size < 2 ||
      groups.size * distinct.size !== rows.length ||
      [...groups.values()].some((group) => group.size !== distinct.size)
    )
      continue;
    if (found !== undefined) return;
    found = i;
  }
  return found;
}

// Per-row points (and emphasis flags) are kept only for tables a bar chart can still show.
const chartRows = 32;

export function summarizeTable(
  rows: Iterable<string[]>,
  hidden: readonly number[] = [],
  flagColumn = -1,
): Brief {
  const values: string[] = [];
  const sample: string[][] = [];
  let method = -1;
  let conditions: number[] = [];
  let header: string[] | undefined;
  let columns: number[] = [];
  let count = 0,
    unitIndex = -1,
    unit = "",
    mixed = false;
  const ranges = new Map<number, Range>();
  for (const row of rows) {
    if (!header) {
      header = row;
      const fields = header.slice(0, 128).map((name, i) => (hidden.includes(i) ? "" : name.trim()));
      method = fields.findIndex((name) => /^(?:method|algorithm|variant|방법|기법)$/iu.test(name));
      if (method < 0 && !/^(?:id|run|name)$/iu.test(fields[0] ?? ""))
        method = fields.findIndex((name) => /^(?:model|모델)$/iu.test(name));
      if (method < 0 && !hidden.includes(0)) method = 0;
      conditions = fields.flatMap((name, i) =>
        i !== method &&
        /^(?:workload|dataset|benchmark|condition|scenario|task|device|session|batch|워크로드|조건|데이터셋|벤치마크)$/iu.test(
          name,
        )
          ? [i]
          : [],
      );
      unitIndex = header.findIndex((x) => /^unit$/iu.test(x.trim()));
      columns = header
        .slice(0, 128)
        .flatMap((name, i) =>
          !name.trim() ||
          hidden.includes(i) ||
          /^(?:id|index|rank|n|count|repeats|batch|seed|warmup|unit|.*_id)$/iu.test(name.trim())
            ? []
            : [i],
        );
      continue;
    }
    count++;
    // Do not retain the entire input or send truncated series as complete measurements.
    if (count <= 512) sample.push(row.slice(0, 128));
    else if (count === 513) sample.length = 0;
    if (count <= chartRows && flagColumn >= 0 && flagColumn < 128 && !hidden.includes(flagColumn)) {
      const flag = row[flagColumn];
      if (flag !== undefined && flag.length <= 80) values.push(flag);
    }
    if (unitIndex >= 0) {
      const u = row[unitIndex]?.trim() ?? "";
      if (count === 1) unit = u;
      else if (u !== unit) mixed = true;
    }
    const valid: number[] = [];
    for (const i of columns) {
      const n = numeric(row[i]);
      if (n.kind === "invalid" && !missingCell(row[i])) {
        ranges.delete(i);
        continue;
      }
      valid.push(i);
      if (n.kind !== "number") continue;
      const point = {
        label: i === 0 || hidden.includes(0) ? "" : (row[0] ?? "").slice(0, 80),
        value: n.value,
        record: count + 1,
      };
      const range: Range = ranges.get(i) ?? {
        column: i + 1,
        name: (header[i] ?? "").slice(0, 80),
        low: point,
        high: point,
        count: 0,
        points: [],
      };
      if (point.value < range.low.value) range.low = point;
      if (point.value > range.high.value) range.high = point;
      range.count++;
      if (count <= chartRows) range.points.push(point);
      else range.points = [];
      ranges.set(i, range);
    }
    columns = valid;
  }
  if (!mixed && header && !conditions.length && sample.length) {
    const inferred = repeatedCategory(header, sample, method, hidden, flagColumn);
    if (inferred !== undefined) conditions.push(inferred);
  }
  const metrics = mixed
    ? []
    : columns
        .filter((i) => !conditions.includes(i))
        .flatMap((i) => ranges.get(i) ?? [])
        .slice(0, 8);
  const series =
    sample.length && metrics.length
      ? sample.map((row) => {
          const label = (row[method] ?? "").trim().slice(0, 80);
          const condition = conditions
            .map((i) => (row[i] ?? "").trim().slice(0, 80))
            .filter(Boolean)
            .join(" · ");
          return {
            label: metrics.some((m) => m.column === method + 1) ? "" : label,
            condition,
            values: metrics.map((m) => {
              const n = numeric(row[m.column - 1]);
              return n.kind === "number" ? n.value : null;
            }),
          };
        })
      : undefined;
  return {
    ...(series ? { series } : {}),
    rows: count,
    ...(values.length && values.length === count && !mixed
      ? { flags: { column: flagColumn, values } }
      : {}),
    unit: mixed || hidden.includes(unitIndex) ? "" : unit.slice(0, 24),
    metrics,
    mixed,
  };
}
