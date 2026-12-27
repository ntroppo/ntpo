import type { StudyView } from "@ntpo/contracts";
import { describe, expect, it } from "vite-plus/test";
import {
  buildStandaloneHtmlReport,
  buildStudyChartSvg,
  buildStudyCsv,
  buildStudyLatexTable,
  escapeHtml,
  escapeLatex,
} from "./studyReportExport";

const view: StudyView = {
  digest: "d".repeat(64),
  comparable: true,
  assessment: "supported",
  history: [{ version: 1, shellDigest: "a".repeat(64) }],
  evidenceText: null,
  material: {
    schema: 1,
    synthetic: false,
    question: 'Does <script>alert("xss")</script> batching help?',
    execution: "completed",
    interpretation: "Latency fell cleanly.",
    changes: "Enabled batching.",
    limitation: "Provisional result.",
    next: "Replicate once.",
    proposedAssessment: "supported",
    replication: "not_requested",
    comparison: {
      compatible: true,
      explanation: "Same inputs",
      baseline: {
        condition: "baseline",
        metric: "p95_ms",
        unit: "ms",
        value: 100,
        evaluator: "ntpo",
        inputVersion: "worktree",
        codeVersion: "recipe 1",
        source: "ev-baseline",
      },
      condition: {
        condition: "batched",
        metric: "p95_ms",
        unit: "ms",
        value: 70,
        evaluator: "ntpo",
        inputVersion: "worktree",
        codeVersion: "recipe 1",
        source: "ev-condition",
      },
    },
    checks: [
      { name: "Metric present", evaluator: "ntpo", status: "passed", source: "ev-condition" },
    ],
    sources: [],
  },
  proposal: {
    previous: null,
    revision: 1,
    target: "local",
    generation: 1,
    enrollment: "e".repeat(64),
    project: "proj-1",
    account: "acct-1",
    recipe: "f".repeat(64),
    digest: "c".repeat(64),
    purpose: "exploration",
    unit: "cpu_ms",
    ceiling: 1000,
    expires: 0,
    direction: 1,
    evaluation: "p95_ms lower is better",
    evaluationRevision: 1,
    directionDigest: "b".repeat(64),
    decision: "dec-1",
    validFrom: 0,
    accounting: "completed",
    policy: "fast-result",
  },
} as unknown as StudyView;

describe("studyReportExport", () => {
  it("escapes HTML cleanly and embeds inline SVG and secondary metrics", () => {
    expect(escapeHtml('<a href="x">&\'</a>')).toBe(
      "&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;",
    );
    const html = buildStandaloneHtmlReport({
      view,
      runs: [],
      secondaryMetrics: [
        {
          metric: "accuracy",
          unit: "%",
          baseline: 80,
          condition: 76,
          guardrail: { operator: ">=", threshold: 77.7, passed: false },
        },
      ],
      ko: false,
    });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");
    expect(html).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(html).toContain("accuracy");
    expect(html).toContain("Fail");
  });

  it("exports RFC 4180 escaped CSV with secondary metrics", () => {
    const csv = buildStudyCsv({
      view,
      runs: [],
      secondaryMetrics: [
        {
          metric: "accuracy",
          unit: "%",
          baseline: 80,
          condition: 79.5,
          guardrail: { operator: ">=", threshold: 77.7, passed: true },
        },
      ],
    });
    expect(csv).toContain("comparison,baseline,p95_ms,100,ms");
    expect(csv).toContain("secondary,condition,accuracy,79.5,%");
    expect(csv).toContain("guardrail >= 77.7 (pass)");
  });

  it("builds a standalone XSS-safe SVG chart with delta, whiskers, samples, and progression", () => {
    const multiSampleView = {
      ...view,
      material: {
        ...view.material,
        comparison: {
          ...view.material.comparison,
          baseline: {
            ...view.material.comparison.baseline!,
            stdDev: 4.5,
            sampleCount: 5,
            samples: [94, 97, 100, 103, 106],
          },
          condition: {
            ...view.material.comparison.condition!,
            stdDev: 2.1,
            sampleCount: 5,
            samples: [67, 69, 70, 71, 73],
          },
        },
      },
    } as unknown as StudyView;
    const htmlWithStats = buildStandaloneHtmlReport({ view: multiSampleView, runs: [], ko: false });
    expect(htmlWithStats).toContain("95% CI");
    expect(htmlWithStats).toContain("Welch p &lt; 0.001");
    expect(htmlWithStats).toContain("Hedges' g =");
    const runs = [
      { startedAt: 1, baselineValue: 100, conditionValue: 85 },
      { startedAt: 2, baselineValue: 100, conditionValue: 70 },
    ] as unknown as Parameters<typeof buildStudyChartSvg>[0]["runs"];

    const svg = buildStudyChartSvg({ view: multiSampleView, runs, ko: true });
    expect(svg).not.toBeNull();
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");
    expect(svg).toContain("Δ −30%");
    expect(svg).toContain("실행 추이");
    expect(svg).toContain("<circle");

    const emptyView = {
      ...view,
      material: {
        ...view.material,
        comparison: { ...view.material.comparison, baseline: null, condition: null },
      },
    } as unknown as StudyView;
    expect(buildStudyChartSvg({ view: emptyView, runs: [], ko: false })).toBeNull();
  });

  it("escapes LaTeX characters and generates a booktabs table with stats and guardrails", () => {
    expect(escapeLatex("p95_ms & acc% #1")).toBe("p95\\_ms \\& acc\\% \\#1");
    const multiView = {
      ...view,
      material: {
        ...view.material,
        comparison: {
          ...view.material.comparison,
          baseline: {
            ...view.material.comparison.baseline!,
            stdDev: 4,
            sampleCount: 5,
            samples: [95, 98, 100, 102, 105],
          },
          condition: {
            ...view.material.comparison.condition!,
            stdDev: 2,
            sampleCount: 5,
            samples: [68, 69, 70, 71, 72],
          },
        },
      },
    } as unknown as StudyView;
    const tex = buildStudyLatexTable({
      view: multiView,
      secondaryMetrics: [
        {
          metric: "accuracy",
          unit: "%",
          baseline: 80,
          condition: 79.5,
          guardrail: { operator: ">=", threshold: 78, passed: true },
        },
      ],
      ko: false,
    });
    expect(tex).toContain("\\begin{table}[t]");
    expect(tex).toContain("\\toprule");
    expect(tex).toContain("p95\\_ms (ms) & 100 $\\pm$ 4 & 70 $\\pm$ 2 & -30\\% \\\\");
    expect(tex).toContain("accuracy (\\%) [pass]");
    expect(tex).toContain("% 95% CI");
    expect(tex).toContain("Welch p < 0.001");
  });

  it("includes print/PDF CSS and KPI cards without scripts, and omits delta when incomparable", () => {
    const html = buildStandaloneHtmlReport({ view, runs: [], ko: true });
    expect(html).toContain("@media print");
    expect(html).toContain("@page");
    expect(html).toContain("break-inside: avoid");
    expect(html).toContain("kpi-grid");
    expect(html).toContain("변화량 (Δ)");
    expect(html).not.toContain("<script>");

    const incomparableView = {
      ...view,
      comparable: false,
      material: {
        ...view.material,
        comparison: {
          ...view.material.comparison,
          compatible: false,
          baseline: {
            ...view.material.comparison.baseline!,
            stdDev: 4,
            sampleCount: 5,
            samples: [95, 98, 100, 102, 105],
          },
          condition: {
            ...view.material.comparison.condition!,
            stdDev: 2,
            sampleCount: 5,
            samples: [68, 69, 70, 71, 72],
          },
        },
      },
    } as unknown as StudyView;
    const incompHtml = buildStandaloneHtmlReport({ view: incomparableView, runs: [], ko: true });
    expect(incompHtml).toContain("kpi-grid");
    expect(incompHtml).not.toContain("변화량 (Δ)");
    expect(incompHtml).not.toContain("Δ ");
    expect(incompHtml).not.toContain("Welch p");
    expect(incompHtml).not.toContain("<script>");
  });

  const withComparison = (material: object, baseline: object = {}, condition: object = {}) =>
    ({
      ...view,
      material: {
        ...view.material,
        ...material,
        comparison: {
          ...view.material.comparison,
          baseline: { ...view.material.comparison.baseline!, ...baseline },
          condition: { ...view.material.comparison.condition!, ...condition },
        },
      },
    }) as unknown as StudyView;
  const repeats = { stdDev: 4, sampleCount: 5 };

  it("escapes LaTeX in one pass and maps symbols that pdfLaTeX misprints or rejects", () => {
    expect(escapeLatex("a\\b{c}")).toBe("a\\textbackslash{}b\\{c\\}");
    expect(escapeLatex("~^$&")).toBe("\\textasciitilde{}\\textasciicircum{}\\$\\&");
    expect(escapeLatex("−5 µs < 3 ≥ 1 | x")).toBe(
      "$-$5 $\\mu$s \\textless{} 3 $\\geq$ 1 \\textbar{} x",
    );
    expect(escapeLatex("one\n\ntwo")).toBe("one two");
  });

  it("protects a LaTeX row that opens with a bracket and marks an unmeasured guardrail", () => {
    const tex = buildStudyLatexTable({
      view: withComparison({
        secondaryMetrics: [
          {
            metric: "[x] acc",
            baseline: 1,
            condition: null,
            guardrail: { operator: ">=", threshold: 1, passed: false },
          },
        ],
      }),
      ko: false,
    });
    expect(tex).toContain("\n{}[x] acc [not measured] & 1 & -- & --");
  });

  it("exports no change or statistics from any format once a check failed", () => {
    const failed = withComparison(
      { checks: [{ name: "Units", evaluator: "ntpo", status: "failed", source: null }] },
      repeats,
      repeats,
    );
    const secondaryMetrics = [{ metric: "accuracy", unit: "%", baseline: 80, condition: 70 }];
    const outputs = [
      buildStandaloneHtmlReport({ view: failed, runs: [], secondaryMetrics, ko: false }),
      buildStudyChartSvg({ view: failed, runs: [], ko: false }) ?? "",
      buildStudyLatexTable({ view: failed, secondaryMetrics, ko: false }),
    ];
    for (const output of outputs) expect(output).not.toMatch(/30\\?%|-10 pp|Δ |Welch|95% CI/u);
  });

  it("reports percentage intervals in points, flags small samples and tests no zero variance", () => {
    const small = { unit: "%", stdDev: 1, sampleCount: 3 };
    const html = buildStandaloneHtmlReport({
      view: withComparison({}, small, small),
      runs: [],
      ko: false,
    });
    expect(html).toMatch(/95% CI [^<]* pp ·/u);
    expect(html).toContain("Small sample (n&lt;5)");
    const identical = { stdDev: 0, sampleCount: 3 };
    expect(
      buildStandaloneHtmlReport({
        view: withComparison({}, identical, identical),
        runs: [],
        ko: false,
      }),
    ).not.toContain("Welch");
  });

  it("labels synthetic data in every figure and report", () => {
    const demo = withComparison({ synthetic: true });
    const label = "Demo · Synthetic data";
    expect(buildStandaloneHtmlReport({ view: demo, runs: [], ko: false })).toContain(label);
    expect(buildStudyChartSvg({ view: demo, runs: [], ko: false })).toContain(label);
    expect(buildStudyLatexTable({ view: demo, ko: false })).toContain(label);
  });

  it("keeps CSV text that looks like a formula from running, and negative numbers numeric", () => {
    const csv = buildStudyCsv({
      view: withComparison({}, { condition: '=HYPERLINK("x","y")', value: -5 }),
      runs: [],
    });
    expect(csv).toContain(`comparison,"'=HYPERLINK(""x"",""y"")",p95_ms,-5,ms`);
  });

  it("draws extreme values without NaN, clipped digits or a label for every run", () => {
    const runs = Array.from({ length: 60 }, (_, i) => ({
      startedAt: i,
      baselineValue: 0,
      conditionValue: 1e12,
    })) as unknown as Parameters<typeof buildStudyChartSvg>[0]["runs"];
    const svg = buildStudyChartSvg({
      view: withComparison({}, { value: 0 }, { value: 1e12, stdDev: 1e11, sampleCount: 5 }),
      runs,
      ko: true,
    });
    expect(svg).not.toMatch(/NaN|Infinity/u);
    expect(svg).toContain('lengthAdjust="spacingAndGlyphs"');
    expect(svg).toContain("1.00e+12");
    expect(svg?.match(/>R\d+</gu)?.length).toBeLessThan(30);
    expect(svg).toContain(">R60<");
    const zero = buildStudyChartSvg({
      view: withComparison({}, { value: 0 }, { value: 0 }),
      runs: [],
      ko: true,
    });
    expect(zero).not.toMatch(/NaN|Infinity/u);
  });

  const runs = [
    { questionId: "old", conditionLabel: "<b>first</b>", conditionValue: 85, startedAt: 1 },
    { questionId: "dec-1", conditionLabel: "second", conditionValue: 70, startedAt: 2 },
  ].map((run) => ({
    runId: run.questionId,
    status: "completed",
    baselineValue: 100,
    finishedAt: null,
    ...run,
  })) as unknown as Parameters<typeof buildStandaloneHtmlReport>[0]["runs"];

  it("adds the run comparison once two runs can be compared, with labels escaped", () => {
    const report = (count: number) =>
      buildStandaloneHtmlReport({
        view: withComparison({}, { metric: "<i>p95</i>" }, { metric: "<i>p95</i>" }),
        runs: runs.slice(0, count),
        secondaryMetrics: [{ metric: "<img src=x>", unit: "<u>", baseline: 1, condition: 2 }],
        lowerIsBetter: true,
        ko: false,
      });
    expect(report(1)).not.toContain("Latest runs side by side");
    const html = report(2);
    expect(html).toContain("Latest runs side by side");
    expect(html).toContain("&lt;b&gt;first&lt;/b&gt;");
    expect(html).not.toMatch(/<(?:b|i|u|img)[ >]/u);
    expect(html).toMatch(/class="best"><span class="best-label">Best<\/span>second/u);
    expect(html).toContain('<td class="best row-best">70 ms</td>');
    expect(html).toContain('<td class="best">2 &lt;u&gt;</td>');
  });

  it("sanitizes pinned drawings, escapes pinned text and notes a visual it cannot read", () => {
    const pin = (id: string, kind: "chart" | "svg", code: string, title = id) => ({
      id,
      kind,
      code,
      title,
      language: kind === "svg" ? "svg" : "ntpo-chart",
      pinnedAt: 0,
    });
    const html = buildStandaloneHtmlReport({
      view,
      runs: [],
      pinnedVisuals: [
        pin(
          "drawing",
          "svg",
          `<svg viewBox="0 0 10 10" onload="alert(1)"><script>alert(2)</script><foreignObject><p>raw</p></foreignObject><rect width="5" height="5" onclick="alert(3)" fill="url(https://evil.example/x)"/><text>&lt;img src=x onerror=alert(4)&gt;</text></svg>`,
          `<img src=x onerror="alert(5)">`,
        ),
        pin(
          "chart",
          "chart",
          JSON.stringify({ type: "bar", items: [{ label: "<script>x</script>", value: 3 }] }),
        ),
        pin("broken", "chart", "<script>alert(6)</script>"),
      ],
      ko: true,
    });
    expect(html).toContain("대화에서 고정한 시각화");
    expect(html).not.toMatch(/<script|<img|<foreignObject|onload=|onclick=|evil\.example/iu);
    expect(html).toContain("&lt;img src=x onerror=alert(4)&gt;");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(5)&quot;&gt;");
    expect(html).toContain("&lt;script&gt;x&lt;/script&gt;");
    expect(html).not.toContain("alert(6)");
    expect(html).toContain("이 시각화를 표시할 수 없어요.");
  });

  it("keeps gradients of separate pinned drawings apart in one document", () => {
    const code = (color: string) =>
      `<svg viewBox="0 0 10 10"><defs><linearGradient id="g"><stop stop-color="${color}"/></linearGradient></defs><rect width="9" height="9" fill="url(#g)"/></svg>`;
    const html = buildStandaloneHtmlReport({
      view,
      runs: [],
      pinnedVisuals: ["red", "blue"].map((color) => ({
        id: color,
        kind: "svg" as const,
        title: color,
        code: code(color),
        language: "svg",
        pinnedAt: 0,
      })),
      ko: false,
    });
    for (const prefix of ["pin1-", "pin2-"]) {
      expect(html.split(`id="${prefix}g"`)).toHaveLength(2);
      expect(html).toContain(`fill="url(#${prefix}g)"`);
    }
  });

  it("adds the experiment log timeline oldest first with its text escaped, and omits an empty one", () => {
    const base = { projectKey: "mine", doNotRetry: false } as const;
    const decisionEntries = [
      {
        ...base,
        id: "b",
        verdict: "failure" as const,
        doNotRetry: true,
        title: "<img src=x onerror=alert(1)>",
        change: "<script>alert(2)</script>",
        result: "out of <b>memory</b>",
        serverLabel: "gpu-private",
        createdAt: "2026-12-21T00:00:00.000Z",
      },
      {
        ...base,
        id: "a",
        verdict: "success" as const,
        title: "Cache & reuse",
        createdAt: "2026-12-20T00:00:00.000Z",
      },
    ];
    const report = (entries?: typeof decisionEntries) =>
      buildStandaloneHtmlReport({ view, runs: [], decisionEntries: entries, ko: true });
    const html = report(decisionEntries);
    expect(html).toContain("<h2>실험 기록 시간순</h2>");
    expect(html).toContain("총 시도 2건 · 개선 1건 · 실패 기록 1건 · 보류 0건");
    expect(html).toMatch(/#1 <strong>Cache &amp; reuse<[\s\S]*#2 <strong>&lt;img src=x/u);
    expect(html).toContain("실패 기록 · 재시도 금지");
    expect(html).toMatch(
      /&lt;script&gt;alert\(2\)&lt;\/script&gt;<\/span> → <span class="outcome">.*out of &lt;b&gt;memory/u,
    );
    expect(html).not.toMatch(/<(?:script|img|b)[ >]/u);
    expect(html).not.toContain("gpu-private");
    for (const empty of [report([]), report()]) expect(empty).not.toContain("실험 기록 시간순");
  });

  it("states a recorded action and outcome once, and marks an action still awaiting its result", () => {
    const report = (result?: string) =>
      buildStandaloneHtmlReport({
        view,
        runs: [],
        decisionEntries: [
          {
            id: "a",
            projectKey: "mine",
            doNotRetry: false,
            verdict: "hold",
            title: "Batch size",
            change: "raise batch to 64",
            lesson: "Check logs",
            ...(result ? { result } : {}),
            createdAt: "2026-12-20T00:00:00.000Z",
          },
        ],
        ko: false,
      });
    const finished = report("throughput doubled");
    expect(finished).toContain("<h2>Experiment log timeline</h2>");
    expect(finished.split("raise batch to 64")).toHaveLength(2);
    expect(finished.split("throughput doubled")).toHaveLength(2);
    const pending = report();
    expect(pending).toContain('<span class="label">Note</span> Check logs');
    expect(pending).not.toContain('<span class="label">Outcome</span>');
    expect(pending).toContain('<p class="meta">raise batch to 64 (awaiting result)</p>');
  });
});
