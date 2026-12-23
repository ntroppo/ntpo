import { it, expect } from "vite-plus/test";
import { summarizeTable } from "../../../../../packages/research-workbench-core/src/tableBrief.ts";
import {
  calculate,
  type Metric,
} from "../../../../../packages/research-workbench-core/src/metricMath.ts";
import type { Comparison } from "../../../../../packages/research-workbench-core/src/model.ts";
import { mathRuns, equation } from "./reportMath";
import { flagColumn, resolveViews } from "./reportView";

function pair(
  a: number,
  b: number,
  unit = "ms",
  nextUnit = unit,
  direction: Metric["direction"] = "lower",
): Comparison {
  const base = { value: a, direction, unit, conditions: {} },
    next = { ...base, value: b, unit: nextUnit };
  const ref = { record: 2, column: 2, file: "a.csv", ...base };
  return {
    id: "x",
    claim: "a",
    version: "v",
    question: "general",
    vary: [],
    base: ref,
    candidates: [{ ...ref, record: 3 }],
    metrics: [base, next],
    results: [{ status: "comparable", checks: [], math: calculate(base, next) }],
  };
}
it("renders converted, direction-aware fractions without rounding the input to the calculation", () => {
  expect(equation(pair(207.94624417127733, 0.190213318048045, "ms", "s"), 0)?.tex).toBe(
    "\\frac{207.95 - 190.21}{207.95}\\times 100 \\approx 8.53\\%",
  );
  expect(equation(pair(10, 11, "QPS", "QPS", "higher"), 0)?.tex).toContain("\\frac{11 - 10}{10}");
  expect(equation(pair(0, 1), 0)?.tex).not.toContain("frac");
  expect(equation(pair(80, 82, "%"), 0)?.tex).toContain("82 - 80 \\approx 2\\,\\%\\mathrm{p}");
  const invalid = pair(2, 1);
  invalid.results = invalid.results.map((p) => ({ ...p, status: "incompatible" }));
  expect(equation(invalid, 0)).toBeNull();
});
it("leaves code, escaped dollars and incomplete math alone and preserves source offsets", () => {
  const text = "단위 $x_1$ / \\(a^2\\)\n$$\n\\frac{a}{b}\n$$\n~~~\n$x$\n~~~\n`$y$` \\$9 $broken";
  const runs = mathRuns(text);
  expect(runs.map((r) => text.slice(r.start, r.end))).toEqual([
    "$x_1$",
    "\\(a^2\\)",
    "$$\n\\frac{a}{b}\n$$",
  ]);
  expect(runs.map((r) => r.display)).toEqual([false, false, true]);
});
const columns = ["group", "mean", "flag"];
const rows = [
  ["one · A", "13", "yes"],
  ["one · B", "10", "no"],
];
const file = {
  name: "a.csv",
  sha: "abc",
  kind: "csv" as const,
  size: 123,
  mime: "text/plain",
  encoding: "utf-8",
  columns,
  rows,
};
const tables = [{ file, summary: summarizeTable([columns, ...rows], [], 2) }];
function layout(props: object) {
  return JSON.stringify({
    version: 1,
    blocks: [
      {
        file: "a.csv",
        column: "mean",
        after: "body",
        kind: "paired",
        base: "A",
        next: "B",
        ...props,
      },
    ],
  });
}
it("binds model layout to the verified column and the unique source sentence", () => {
  expect(resolveViews(layout({ value: 999 }), "header\nbody", tables)).toMatchObject([
    { line: 2, chart: { points: [{ label: "one", value: 3 }] } },
  ]);
  expect(resolveViews(layout({ next: "C" }), "body", tables)).toEqual([]);
  expect(resolveViews(layout({}), "body body", tables)).toEqual([]);
  expect(resolveViews(layout({ kind: "html" }), "body", tables)).toEqual([]);
  expect(resolveViews("invalid", "body", tables)).toEqual([]);
});
it("only emphasizes a real unmasked flag, with all rows still visible", () => {
  const spec = layout({ kind: "bars", emphasis: { column: "flag", value: "yes" } });
  expect(flagColumn(spec, file)).toBe(2);
  expect(summarizeTable([columns, ...rows], [2], 2).flags).toBeUndefined();
  expect(resolveViews(spec, "body", tables)).toMatchObject([
    { chart: { points: [{ accent: true }, { accent: false }] } },
  ]);
  expect(resolveViews(spec, "body", tables, { abc: [2] })).toEqual([]);
});
