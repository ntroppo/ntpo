import type { StudyView } from "@ntpo/contracts";
import { describe, expect, it } from "vite-plus/test";
import { buildStandaloneHtmlReport, buildStudyCsv, escapeHtml } from "./studyReportExport";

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
});
