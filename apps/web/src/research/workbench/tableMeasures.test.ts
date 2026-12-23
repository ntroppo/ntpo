import { expect, it } from "vite-plus/test";
import { inferMeasure, initialMeasure, measures, shortMeasure } from "./tableMeasures";

it("skips metadata, masked and empty fields without changing the report", () => {
  const rows = [
    ["method", "spec", "n", "blank", "a", "b"],
    ["A", "desc", "50", "", "0.74", "14"],
    ["B", "other", "50", "", "0.22", "19"],
  ];
  expect(initialMeasure(rows)).toBe(4);
  expect(initialMeasure(rows, [4])).toBe(5);
  expect(
    initialMeasure([
      ["model", "time"],
      ["A", "12"],
    ]),
  ).toBe(1);
  expect(initialMeasure([["name"]])).toBe(0);
  expect(initialMeasure([])).toBe(0);
});
it("shortens decimal labels without rounding small differences to zero or formatting identifiers", () => {
  expect(shortMeasure("72.58666666666667")).toBe("72.59");
  expect(shortMeasure("0.000017631")).toBe("0.0000176");
  expect(shortMeasure("000.123456")).toBe("000.123456");
  expect(shortMeasure("model:v2")).toBe("model:v2");
  expect(shortMeasure("1.23")).toBe("1.23");
});

it.each([
  ["latency_ms", "", "latency", "ms", "lower"],
  ["duration (sec)", "", "latency", "sec", "lower"],
  ["value", "ms", "latency", "ms", "lower"],
  ["acc", "", "accuracy", "%", "higher"],
  ["score", "%", "accuracy", "%", "higher"],
  ["ppl", "", "loss", "1", "lower"],
  ["loss", "", "loss", "1", "lower"],
  ["coefficient", "%p", "general", "%p", "higher"],
] as const)(
  "infers %s with %s from the selected column and row",
  (label, explicit, question, unit, direction) => {
    const rows = [
      ["model", "batch", label, "unit", "second"],
      ["A", "4", "90", explicit, "2"],
    ];
    expect(measures(rows).map((m) => m.i)).toEqual([2, 4]);
    expect(inferMeasure(rows, 3, 2)).toEqual({ question, unit, direction });
  },
);

it("offers agent-formatted columns with failed runs as measures and reads a % suffix as the unit", () => {
  const rows = [
    ["method", "score", "tokens"],
    ["a", "94.2%", "1,200"],
    ["b", "timeout", "N/A"],
    ["c", "88.1%", "980"],
  ];
  expect(measures(rows).map((m) => m.name)).toEqual(["score", "tokens"]);
  expect(inferMeasure(rows, 2, 2)).toEqual({
    question: "accuracy",
    unit: "%",
    direction: "higher",
  });
});
