import { describe, expect, it } from "vite-plus/test";

import {
  buildCsvExplorerChartSpec,
  computeCsvSeriesStats,
  defaultExplorerChartKind,
  detectCsvExplorerColumns,
  formatCsvStatLine,
} from "./csvExplorerModel";
import { formatCompactNumber, parseChartSpec } from "./markdownChartModel";
import { parseDelimitedResultPreview } from "./remoteResultFilesModel";

const csv = (...lines: ReadonlyArray<string>) =>
  parseDelimitedResultPreview(`${lines.join("\n")}\n`, ",");

const build = (
  table: ReturnType<typeof csv>,
  xColumn: string,
  yColumns: ReadonlyArray<string>,
  chartType: "line" | "bar" = "line",
) => buildCsvExplorerChartSpec({ table, xColumn, yColumns, chartType, title: "run.csv" });

describe("detectCsvExplorerColumns", () => {
  it("puts the step or epoch on X wherever it is, and the first two metrics on Y", () => {
    const table = csv("loss,Epoch,val_loss,acc,note", "0.9,1,1.0,70,a", "0.4,2,0.6,80,b");
    const columns = detectCsvExplorerColumns(table);
    expect(columns).toEqual({
      xCandidates: ["loss", "Epoch", "val_loss", "acc", "note"],
      yCandidates: ["loss", "Epoch", "val_loss", "acc"],
      defaultX: "Epoch",
      defaultY: ["loss", "val_loss"],
    });
    expect(defaultExplorerChartKind(table, columns)).toBe("line");
  });

  it("falls back to the first text column, then to the first column", () => {
    const named = csv("score,optimizer", "1,adam", "2,sgd");
    const columns = detectCsvExplorerColumns(named);
    expect(columns).toMatchObject({ defaultX: "optimizer", defaultY: ["score"] });
    expect(defaultExplorerChartKind(named, columns)).toBe("bar");
    expect(detectCsvExplorerColumns(csv("a,b", "1,2", "3,4"))).toMatchObject({
      defaultX: "a",
      defaultY: ["b"],
    });
    expect(detectCsvExplorerColumns(csv("loss", "3", "2"))).toMatchObject({
      defaultX: "loss",
      defaultY: ["loss"],
    });
  });

  it("needs two numbers in a column, or one when the table has one row", () => {
    expect(detectCsvExplorerColumns(csv("name,x", "a,1", "b,n/a")).yCandidates).toEqual([]);
    expect(detectCsvExplorerColumns(csv("name,x", "a,1")).yCandidates).toEqual(["x"]);
    expect(detectCsvExplorerColumns(csv("name,x", "a,nan", "b,inf"))).toMatchObject({
      yCandidates: [],
      defaultY: [],
    });
  });

  it("starts with one metric when the first two are logged on separate rows", () => {
    const table = csv("step,train,val", "1,0.9,", "1,,1.0", "2,0.5,", "2,,0.7");
    expect(detectCsvExplorerColumns(table).defaultY).toEqual(["train"]);
    expect(build(table, "step", ["train", "val"])).toBeNull();
  });
});

describe("buildCsvExplorerChartSpec", () => {
  it("reads scientific notation and thousands separators into lines", () => {
    const table = csv("step,lr,tokens", '1,1.2e-4,"1,200"', '2,6E-05,"2,400"');
    expect(build(table, "step", ["lr", "tokens"])).toEqual({
      kind: "line",
      title: "run.csv",
      labels: ["1", "2"],
      series: [
        { name: "lr", values: [0.00012, 0.00006] },
        { name: "tokens", values: [1200, 2400] },
      ],
    });
  });

  it("labels bars by column only when there are several, and skips missing values", () => {
    const table = csv("model,p50,p95", "a,10ms,40ms", "b,,20ms");
    expect(build(table, "model", ["p95"], "bar")).toEqual({
      kind: "bar",
      title: "run.csv",
      subtitle: "p95",
      unit: "ms",
      items: [
        { label: "a", value: 40 },
        { label: "b", value: 20 },
      ],
    });
    expect(build(table, "model", ["p50", "p95"], "bar")).toMatchObject({
      items: [
        { label: "a · p50", value: 10 },
        { label: "a · p95", value: 40 },
        { label: "b · p95", value: 20 },
      ],
    });
  });

  it("leaves a row out of a line instead of drawing its gap as zero", () => {
    const table = csv("step,loss", "1,0.9", "2,", "3,0.5");
    expect(build(table, "step", ["loss"])).toMatchObject({
      labels: ["1", "3"],
      series: [{ values: [0.9, 0.5] }],
    });
  });

  it("draws at most three columns", () => {
    const table = csv("step,a,b,c,d", "1,1,1,1,1", "2,2,2,2,2");
    const spec = build(table, "step", ["a", "b", "c", "d"]);
    expect(spec?.kind === "line" && spec.series.map(({ name }) => name)).toEqual(["a", "b", "c"]);
  });

  it("returns null without a column or a number to draw", () => {
    const table = csv("step,note", "1,x", "2,y");
    expect(build(table, "step", [])).toBeNull();
    expect(build(table, "step", ["missing"])).toBeNull();
    expect(build(table, "step", ["note"])).toBeNull();
    expect(build(table, "step", ["note"], "bar")).toBeNull();
  });

  it.each(["line", "bar"] as const)(
    "thins a long table to a %s chart that a pin can load, keeping its ends and peaks",
    (chartType) => {
      const rows = Array.from({ length: 180 }, (_, step) => {
        const a = step === 77 ? 99 : 10;
        const b = step === 131 ? -5 : 1;
        return `${step},${a},${b},${step + 200}`;
      });
      const spec = build(csv("step,a,b,c", ...rows), "step", ["a", "b", "c"], chartType);
      expect(parseChartSpec(JSON.stringify(spec))).toEqual(spec);
      const labels = spec?.kind === "line" ? spec.labels : [];
      const steps =
        spec?.kind === "bar" ? spec.items.map(({ label }) => label.split(" · ")[0]) : labels;
      expect(steps).toEqual(expect.arrayContaining(["0", "77", "131", "179"]));
    },
  );
});

describe("column stats", () => {
  it("summarizes each column and formats the change in both languages", () => {
    const table = csv("epoch,val_loss,note", "1,0.89,a", "2,,b", "3,0.34,c");
    const stats = computeCsvSeriesStats(table, ["val_loss", "note"]);
    expect(stats).toEqual([
      {
        column: "val_loss",
        count: 2,
        min: 0.34,
        max: 0.89,
        first: 0.89,
        last: 0.34,
        deltaPct: expect.closeTo(-61.8, 1),
      },
    ]);
    expect(stats.map((stat) => formatCsvStatLine(stat, true))).toEqual([
      "val_loss: 최소 0.34 · 최대 0.89 · 변화 -61.8%",
    ]);
    expect(stats.map((stat) => formatCsvStatLine(stat, false))).toEqual([
      "val_loss: min 0.34 · max 0.89 · Δ -61.8%",
    ]);
  });

  it("has no percentage when the first value is zero", () => {
    const [stat] = computeCsvSeriesStats(csv("step,acc", "1,0", "2,50"), ["acc"]);
    expect(stat).toMatchObject({ first: 0, last: 50, deltaPct: null });
    expect(stat && formatCsvStatLine(stat, true)).toBe("acc: 최소 0 · 최대 50");
  });

  it("keeps tiny and large values readable", () => {
    const table = csv("step,lr,tokens", "1,0.00012,1234567", "2,0.0003,2345678");
    expect(
      computeCsvSeriesStats(table, ["lr", "tokens"]).map((stat) => formatCsvStatLine(stat, false)),
    ).toEqual([
      "lr: min 1.2e-4 · max 3e-4 · Δ +150.0%",
      "tokens: min 1,234,567 · max 2,345,678 · Δ +90.0%",
    ]);
    expect(formatCompactNumber(0.00012)).toBe("1.2e-4");
  });
});
