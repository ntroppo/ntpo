import { expect, it } from "vite-plus/test";
import { compare, csvRows, sampleStudy, statisticsStudy, type Metric } from "./index.ts";
import { designFields, exportPlan, prefillPlanDesign } from "./handoff.ts";
import type { Comparison, FileMeta } from "./model.ts";

it.each(["latency", "general", "none"] as const)("builds an exportable plan for %s", (kind) => {
  const [columns, ...rows] = [
    ...csvRows((kind === "general" ? statisticsStudy() : sampleStudy()).csv),
  ];
  const [a, b] = rows.map((row): Metric => ({
    value: Number(row[1]),
    unit: row[2]!,
    direction: kind === "general" ? "higher" : "lower",
    conditions: Object.fromEntries(columns!.map((key, i) => [key, row[i]!])),
  }));
  const file: FileMeta = {
    name: kind === "general" ? "regression.csv" : "timings.csv",
    columns: columns!,
    sha: "",
    size: 1,
    kind: "csv",
    encoding: "",
    mime: "",
  };
  const base = {
    file: file.name,
    record: 2,
    column: 2,
    unit: a!.unit,
    direction: a!.direction,
    conditions: {},
  };
  const comparisons: Comparison[] =
    kind === "none"
      ? []
      : [
          {
            id: "check",
            version: "v",
            claim: "claim",
            question: kind,
            base,
            candidates: [{ ...base, record: 3 }],
            vary: ["model"],
            metrics: [a!, b!],
            results: compare(kind, a!, [b!], ["model"]),
          },
        ];
  const design = prefillPlanDesign({ comparisons }, "claim", {
    files: kind === "none" ? [] : [file],
  });
  expect(Object.keys(design)).toEqual(Object.keys(designFields));
  expect(exportPlan("p", 1, "Why?", ["claim"], design, true)).toMatchObject({
    schemaVersion: 1,
    executionAuthorized: false,
    ...design,
  });
  if (kind === "none")
    expect(design).toMatchObject({ baseline: "현재 기준", candidate: "개선 후보" });
  if (kind === "latency")
    expect(design).toMatchObject({
      baseline: "기준",
      candidate: "후보",
      fixed: "깊이 비용 동일하게 통일",
      metric: "time (ms, 낮을수록 좋음)",
      return: file.name,
    });
  if (kind === "general")
    expect(design).toMatchObject({
      baseline: "기본 회귀",
      candidate: "연령 보정",
      fixed: "데이터/표본, 측정 범위 동일하게 통일",
      metric: "coefficient (%p, 높을수록 좋음)",
      return: file.name,
    });
});
