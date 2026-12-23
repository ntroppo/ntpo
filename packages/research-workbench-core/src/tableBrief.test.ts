import { expect, it } from "vite-plus/test";
import { summarizeTable } from "./tableBrief.ts";

it("uses every row, skips a late text value and keeps only compact numeric summaries", () => {
  const rows = [
    ["method", "spec", "trial", "ms"],
    ...Array.from({ length: 150 }, (_, i) => [
      "test" + i,
      "txt",
      i === 140 ? "invalid" : "12",
      String(i / 10),
    ]),
  ];
  const result = summarizeTable(rows);
  expect(result.metrics).toHaveLength(1);
  expect(result.metrics[0]).toMatchObject({
    name: "ms",
    low: { value: 0 },
    high: { value: 14.9, label: "test149", record: 151 },
    points: [],
  });
});
it("respects hidden labels and fields and avoids mixing units", () => {
  const rows = [
    ["method", "private", "ms", "unit"],
    ["private", "8", "2", "ms"],
    ["second", "9", "-3", "ms"],
  ];
  const result = summarizeTable(rows, [0, 1]);
  expect(JSON.stringify(result)).not.toContain("private");
  expect(result.metrics[0]?.low.value).toBe(-3);
  expect(summarizeTable([...rows, ["z", "0", "1", "s"]])).toMatchObject({
    mixed: true,
    metrics: [],
  });
});

it("keeps method labels, experimental conditions and measurements for a 48-row report", () => {
  const rows = [
    ["workload", "method", "n", "e2e_mean_ms", "e2e_p95_ms"],
    ...Array.from({ length: 48 }, (_, i) => [
      i < 24 ? "General" : "Vision",
      "M" + i,
      "400",
      String(i),
      "55",
    ]),
  ];
  const summary = summarizeTable(rows);
  expect(summary.series).toHaveLength(48);
  expect(summary.series?.[24]).toEqual({ condition: "Vision", label: "M24", values: [24, 55] });
  const masked = summarizeTable(rows, [0, 1, 4]);
  expect(masked.series?.[0]).toEqual({ label: "", condition: "", values: [0] });
  expect(JSON.stringify(masked)).not.toContain("Vision");
  expect(
    summarizeTable([["method", "time"], ...Array.from({ length: 513 }, () => ["one", "2"])]).series,
  ).toBeUndefined();
});

it.each(["benchmark", "배양 환경", "evaluation_pool"])(
  "splits repeated treatments by %s, independent of row order",
  (field) => {
    const rows = [
      [field, "comparison", "method", "delta", "lo", "hi", "p", "significant"],
      ...Array.from({ length: 112 }, (_, i) => [
        "group" + (i % 8),
        "M" + Math.floor(i / 8) + " vs ref",
        "M" + Math.floor(i / 8),
        String(-i),
        "-1",
        "1",
        "0.5",
        "False",
      ]),
    ];
    const { series } = summarizeTable(rows);
    expect(new Set(series?.map((r) => r.condition)).size).toBe(8);
    expect(series?.filter((r) => r.condition === "group3")).toHaveLength(14);
    expect(series?.[11]).toMatchObject({
      label: "M1",
      condition: "group3",
      values: [-11, -1, 1, 0.5],
    });
    expect(summarizeTable(rows, [0]).series?.every((r) => !r.condition)).toBe(true);
  },
);
it("does not manufacture a grouping from seeds, boolean flags or equally plausible axes", () => {
  const rows = [
    ["method", "seed", "ok", "score"],
    ["a", "1", "True", "0.2"],
    ["b", "1", "True", "0.8"],
    ["a", "2", "False", "0.1"],
    ["b", "2", "False", "0.6"],
  ];
  expect(summarizeTable(rows).series?.every((r) => !r.condition)).toBe(true);
  const conflicting = rows.map((row, i) => [
    ...row,
    ...(i === 0 ? ["cohort", "arm"] : i <= 2 ? ["x", "left"] : ["y", "right"]),
  ]);
  expect(summarizeTable(conflicting).series?.every((r) => !r.condition)).toBe(true);
});

it("charts agent-formatted benchmark tables and treats failed runs as gaps, not text", () => {
  const failures = ["N/A", "timeout", "ERR", "-", "NaN", "null", ""];
  const rows = [
    ["method", "tokens", "accuracy", "latency", "note"],
    ...Array.from({ length: 24 }, (_, i) => [
      "m" + i,
      (1000 + i).toLocaleString("en-US"),
      i % 2 ? (90 + i / 10).toFixed(1) + "%" : String(0.9 + i / 1000),
      i < failures.length ? failures[i]! : i % 3 ? i + ".5 ms" : i + ".5ms",
      "seed 3",
    ]),
  ];
  const result = summarizeTable(rows);
  expect(result.metrics.map((m) => m.name)).toEqual(["tokens", "accuracy", "latency"]);
  const [tokens, , latency] = result.metrics;
  expect(tokens).toMatchObject({ low: { value: 1000 }, high: { value: 1023, record: 25 } });
  expect(tokens?.points).toHaveLength(24);
  expect(latency).toMatchObject({ count: 24 - failures.length, low: { value: 7.5, record: 9 } });
  expect(result.series?.[0]?.values[2]).toBeNull();
});

it("rejects a measurement column once it holds real text", () => {
  for (const text of ["fast", "1,2", "12 apples", "1.2.3"]) {
    const result = summarizeTable([
      ["method", "score"],
      ["a", "1"],
      ["b", text],
    ]);
    expect(result.metrics).toEqual([]);
  }
});
