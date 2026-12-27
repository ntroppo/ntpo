import { describe, expect, it } from "vite-plus/test";

import {
  buildChartSvgMarkup,
  computeBarDeltaPercent,
  escapeXml,
  extractChartFromMatrix,
  leadingBarIndex,
  lineSpecToBarSpec,
  parseChartSpec,
  parseNumericCell,
} from "./markdownChartModel";

describe("parseChartSpec", () => {
  it("parses valid bar, line, and kpi specs", () => {
    const bar = parseChartSpec(
      JSON.stringify({
        type: "bar",
        title: "Latency",
        unit: "ms",
        items: [
          { label: "Baseline", value: 120 },
          { label: "Batched", value: 84, baseline: 120 },
        ],
      }),
    );
    expect(bar).toEqual({
      kind: "bar",
      title: "Latency",
      unit: "ms",
      items: [
        { label: "Baseline", value: 120 },
        { label: "Batched", value: 84, baseline: 120 },
      ],
    });

    const line = parseChartSpec(
      JSON.stringify({
        kind: "line",
        labels: ["Ep 1", "Ep 2", "Ep 3"],
        series: [{ name: "loss", values: [1.2, 0.8, 0.5] }],
      }),
    );
    expect(line?.kind).toBe("line");

    const kpi = parseChartSpec(
      JSON.stringify({
        metrics: [
          { label: "Accuracy", value: "94.2%", delta: "+2.1%" },
          { label: "Latency", value: "84ms", delta: "-30%" },
        ],
      }),
    );
    expect(kpi).toEqual({
      kind: "kpi",
      items: [
        { label: "Accuracy", value: "94.2%", delta: "+2.1%", tone: "positive" },
        { label: "Latency", value: "84ms", delta: "-30%", tone: "negative" },
      ],
    });

    const compare = parseChartSpec(
      JSON.stringify({
        type: "compare",
        title: "Before / After",
        beforeLabel: "Baseline",
        afterLabel: "Optimized",
        items: [{ label: "p95", before: "142ms", after: "61ms", delta: "-57%", tone: "positive" }],
        summary: "Cut latency in half.",
      }),
    );
    expect(compare).toEqual({
      kind: "compare",
      title: "Before / After",
      beforeLabel: "Baseline",
      afterLabel: "Optimized",
      items: [{ label: "p95", before: "142ms", after: "61ms", delta: "-57%", tone: "positive" }],
      summary: "Cut latency in half.",
    });
  });

  it("rejects invalid JSON, non-finite numbers, and oversized series", () => {
    expect(parseChartSpec("{broken")).toBeNull();
    expect(parseChartSpec("")).toBeNull();
    expect(
      parseChartSpec(JSON.stringify({ type: "bar", items: [{ label: "A", value: "NaN" }] })),
    ).toBeNull();
    expect(
      parseChartSpec(
        JSON.stringify({
          type: "bar",
          items: Array.from({ length: 51 }, (_, i) => ({ label: `Item ${i}`, value: i })),
        }),
      ),
    ).toBeNull();
  });
});

describe("follow-up actions", () => {
  const rows = {
    bar: { items: [{ label: "A", value: 1 }] },
    line: { labels: ["1", "2"], series: [{ name: "loss", values: [2, 1] }] },
    kpi: { metrics: [{ label: "Accuracy", value: "94%" }] },
    compare: { items: [{ label: "p95", before: "142ms", after: "61ms" }] },
  };

  it.each(Object.entries(rows))("parses trimmed actions on a %s chart", (type, body) => {
    const actions = [{ label: " Tune ", prompt: " Tune the batch size ", variant: "primary" }];
    expect(parseChartSpec(JSON.stringify({ type, ...body, actions }))?.actions).toEqual([
      { label: "Tune", prompt: "Tune the batch size", variant: "primary" },
    ]);
  });

  it("keeps the first four usable actions and the chart itself", () => {
    const actions = [
      null,
      { label: "No prompt" },
      { label: "  ", prompt: "blank label" },
      ...["1", "2", "3", "4", "5"].map((label) => ({ label, prompt: label, variant: "loud" })),
    ];
    const spec = parseChartSpec(JSON.stringify({ type: "bar", ...rows.bar, actions }));
    expect(spec?.actions).toEqual(["1", "2", "3", "4"].map((label) => ({ label, prompt: label })));
    const withoutActions = parseChartSpec(
      JSON.stringify({ type: "bar", ...rows.bar, actions: "nope" }),
    );
    expect(withoutActions).toEqual({ kind: "bar", items: [{ label: "A", value: 1 }] });
  });
});

describe("monitor specs", () => {
  const job = {
    title: "ResNet-50",
    status: "running",
    progressPct: 42,
    stepLabel: "Epoch 21/50",
    eta: "1h 20m",
    metrics: [{ label: "LR", value: "3e-4" }],
    loss: [2.31, 1.4, 0.92],
    lossLabel: "Train loss",
  };

  it.each(["monitor", "training"])("reads a job declared as %s", (type) => {
    expect(parseChartSpec(JSON.stringify({ type, ...job }))).toEqual({ kind: "monitor", ...job });
  });

  it("takes the kind from the fence only when the spec declares none", () => {
    const raw = JSON.stringify(job);
    expect(parseChartSpec(raw, "ntpo-monitor")?.kind).toBe("monitor");
    expect(parseChartSpec(raw, "ntpo-training")?.kind).toBe("monitor");
    expect(parseChartSpec(raw)?.kind).toBe("kpi");
    const bar = JSON.stringify({ type: "bar", items: [{ label: "A", value: 1 }] });
    expect(parseChartSpec(bar, "ntpo-monitor")?.kind).toBe("bar");
  });

  it("clamps progress and leaves out unusable fields", () => {
    const spec = parseChartSpec(
      JSON.stringify({
        type: "monitor",
        status: "exploded",
        progressPct: 140,
        metrics: [null, { label: "LR" }, { label: "Step", value: 1200 }],
        loss: [null, 0.5],
      }),
    );
    expect(spec).toEqual({
      kind: "monitor",
      progressPct: 100,
      metrics: [{ label: "Step", value: "1,200" }],
    });
  });

  it("rejects a monitor with nothing to show", () => {
    expect(parseChartSpec(JSON.stringify({ type: "monitor", title: "Job" }))).toBeNull();
  });

  it("exports escaped SVG that draws the loss inside the canvas", () => {
    const svg = buildChartSvgMarkup({
      kind: "monitor",
      status: "running",
      progressPct: 42,
      stepLabel: "<b>",
      metrics: [{ label: "LR", value: "3e-4" }],
      loss: [1, 1, 1],
    });
    expect(svg).toContain("&lt;b&gt;");
    expect(svg).toContain("42%");
    const height = Number(/height="(\d+)"/.exec(svg)?.[1]);
    const points = /points="([^"]+)"/.exec(svg)?.[1]?.split(" ") ?? [];
    expect(points).toHaveLength(3);
    for (const point of points) expect(Number(point.split(",")[1])).toBeLessThan(height);
  });
});

describe("missing values in a line", () => {
  const raw = {
    kind: "line",
    labels: ["1", "2", "3", "4", "5"],
    series: [{ name: "acc", values: [50, 60, null, 80, 90] }],
  };
  const gapped = parseChartSpec(JSON.stringify(raw));
  if (gapped?.kind !== "line") throw new Error("The fixture is a line chart");

  it("parses null as a gap, but not a series without any number", () => {
    expect(gapped).toEqual(raw);
    const empty = { ...raw, series: [{ name: "acc", values: [null, null, null, null, null] }] };
    expect(parseChartSpec(JSON.stringify(empty))).toBeNull();
    const broken = { ...raw, series: [{ name: "acc", values: [1, 2, "n/a", 4, 5] }] };
    expect(parseChartSpec(JSON.stringify(broken))).toBeNull();
  });

  it("breaks the exported line at the gap and scales to the real values", () => {
    const svg = buildChartSvgMarkup(gapped);
    const path = / d="([^"]+)"/.exec(svg)?.[1] ?? "";
    expect(path.replaceAll(/ [\d.,]+/g, "").replaceAll(" ", "")).toBe("MLML");
    expect(svg).not.toMatch(/NaN|Infinity|<circle/);
    // 8% of room below 50: a gap read as zero would pull the axis under it.
    expect(svg).toContain(">46.8<");
  });

  it("marks a value that stands alone between gaps", () => {
    const alone = { ...gapped, series: [{ name: "acc", values: [1, null, 3, null, 5] }] };
    expect(buildChartSvgMarkup(alone).match(/<circle/g)).toHaveLength(3);
  });

  it("leaves the gap out of the bar view", () => {
    expect(lineSpecToBarSpec(gapped).items.map(({ label }) => label)).toEqual(["1", "2", "4", "5"]);
  });

  it("keeps an empty table cell as a gap instead of zero", () => {
    const rows = [
      ["1", "9", "5"],
      ["2", "", "4"],
      ["3", "7", "3"],
      ["4", "6", "2"],
    ];
    expect(extractChartFromMatrix(["step", "a", "b"], rows)).toMatchObject({
      series: [{ values: [9, null, 7, 6] }, { values: [5, 4, 3, 2] }],
    });
  });
});

describe("extractChartFromMatrix", () => {
  it("detects a single numeric column as a bar chart with unit", () => {
    const spec = extractChartFromMatrix(
      ["Model", "Latency"],
      [
        ["Small", "12.5 ms"],
        ["Base", "28.0 ms"],
        ["Large", "61.2 ms"],
      ],
    );
    expect(spec).toEqual({
      kind: "bar",
      title: "Latency",
      unit: "ms",
      items: [
        { label: "Small", value: 12.5 },
        { label: "Base", value: 28 },
        { label: "Large", value: 61.2 },
      ],
    });
  });

  it("detects multiple numeric columns as a line chart", () => {
    const spec = extractChartFromMatrix(
      ["Epoch", "Train", "Val"],
      [
        ["1", "91.2%", "88.0%"],
        ["2", "94.5%", "90.4%"],
        ["3", "96.1%", "91.8%"],
      ],
    );
    expect(spec?.kind).toBe("line");
    if (spec?.kind === "line") {
      expect(spec.unit).toBe("%");
      expect(spec.series).toHaveLength(2);
    }
  });

  it("returns null for non-numeric tables", () => {
    expect(
      extractChartFromMatrix(
        ["Name", "Status", "Owner"],
        [
          ["Alpha", "Ready", "Team A"],
          ["Beta", "Paused", "Team B"],
        ],
      ),
    ).toBeNull();
  });
});

describe("helpers and SVG escaping", () => {
  it("parses numeric cells and computes delta percent safely", () => {
    expect(parseNumericCell("1,240 ms")).toEqual({ value: 1240, unit: "ms" });
    expect(parseNumericCell("$42.50")).toEqual({ value: 42.5, unit: "$" });
    expect(parseNumericCell("hello")).toBeNull();
    expect(computeBarDeltaPercent(112, 100)).toBeCloseTo(12);
    expect(computeBarDeltaPercent(10, 0)).toBeNull();
  });

  it("singles out the highest bar only when it stands alone", () => {
    const bars = (...values: ReadonlyArray<number>) =>
      values.map((value, idx) => ({ label: `Run ${idx + 1}`, value }));
    expect(leadingBarIndex(bars(61, 142, 98))).toBe(1);
    expect(leadingBarIndex(bars(-40, 12))).toBe(1);
    expect(leadingBarIndex(bars(142, 61, 142))).toBeNull();
    expect(leadingBarIndex(bars(142))).toBeNull();
  });

  it("escapes XML special characters in generated SVG markup", () => {
    const svg = buildChartSvgMarkup({
      kind: "bar",
      title: `A & B <script>alert("x")</script>`,
      items: [{ label: "a'b<c>", value: 42 }],
    });
    expect(svg).not.toContain("<script>");
    expect(svg).toContain(escapeXml(`A & B <script>alert("x")</script>`));
    expect(svg).toContain("a&#39;b&lt;c&gt;");
  });
});
