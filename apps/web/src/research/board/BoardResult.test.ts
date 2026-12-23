import type { ResearchStudyState, StudyView } from "@ntpo/contracts";
import { describe, expect, it } from "vite-plus/test";
import { buildNextRoundPrompt } from "./BoardResult";

const state = {
  study: {
    studyId: "s1",
    hypothesis: "배치 크기 16이 지연을 줄인다",
    metric: "p95_ms",
    metricUnit: "ms",
    metricDirection: "lower_is_better",
    baselineCommand: "echo base",
    experimentCommand: "echo exp",
  },
  runs: [],
  questions: [],
} as unknown as ResearchStudyState;

const baseView: StudyView = {
  digest: "d".repeat(64),
  comparable: true,
  assessment: "supported",
  history: [],
  evidenceText: null,
  material: {
    schema: 1,
    synthetic: false,
    question: "배치 크기 16이 지연을 줄일까요?",
    execution: "completed",
    interpretation: "줄었어요.",
    changes: "batch 1 -> 16",
    limitation: "단일 노드 측정",
    next: "재현 확인",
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
        codeVersion: "v1",
        source: "ev-b",
      },
      condition: {
        condition: "batch=16",
        metric: "p95_ms",
        unit: "ms",
        value: 75,
        evaluator: "ntpo",
        inputVersion: "worktree",
        codeVersion: "v1",
        source: "ev-c",
      },
    },
    checks: [{ name: "Metric present", evaluator: "ntpo", status: "passed", source: "ev-c" }],
    sources: [],
  },
  proposal: {} as StudyView["proposal"],
};

describe("buildNextRoundPrompt", () => {
  it("grounds the prompt in Welch statistics and guardrail metrics when available", () => {
    const rich = {
      ...baseView,
      material: {
        ...baseView.material,
        comparison: {
          ...baseView.material.comparison,
          baseline: {
            ...baseView.material.comparison.baseline!,
            stdDev: 4,
            sampleCount: 5,
            samples: [95, 98, 100, 102, 105],
          },
          condition: {
            ...baseView.material.comparison.condition!,
            stdDev: 2.5,
            sampleCount: 5,
            samples: [72, 74, 75, 76, 78],
          },
        },
        secondaryMetrics: [
          {
            metric: "accuracy",
            unit: "%",
            baseline: 96.4,
            condition: 93.8,
            guardrail: { operator: ">=" as const, threshold: 95, passed: false },
          },
        ],
      },
    } as StudyView;

    const koPrompt = buildNextRoundPrompt(rich, state, true);
    expect(koPrompt).toContain("통계 요약 · n=5/5");
    expect(koPrompt).toContain("Welch p < 0.001");
    expect(koPrompt).toContain("보조·보호 지표 · accuracy: 96.4% → 93.8% (보호 조건 >= 95% 미달)");

    const enPrompt = buildNextRoundPrompt(rich, state, false);
    expect(enPrompt).toContain("Statistics · n=5/5");
    expect(enPrompt).toContain(
      "Secondary & guardrails · accuracy: 96.4% → 93.8% (guardrail >= 95% fail)",
    );
  });

  it("omits optional lines for single-sample runs without guardrails and skips stats when incomparable", () => {
    const plain = buildNextRoundPrompt(baseView, state, true);
    expect(plain).not.toContain("통계 요약 ·");
    expect(plain).not.toContain("보조·보호 지표 ·");

    const incomparable = {
      ...baseView,
      comparable: false,
      material: {
        ...baseView.material,
        comparison: {
          ...baseView.material.comparison,
          baseline: { ...baseView.material.comparison.baseline!, stdDev: 4, sampleCount: 5 },
          condition: { ...baseView.material.comparison.condition!, stdDev: 2, sampleCount: 5 },
        },
      },
    } as StudyView;
    expect(buildNextRoundPrompt(incomparable, state, false)).not.toContain("Statistics ·");
  });

  it("reports an unmeasured guardrail as not measured instead of failed", () => {
    const view = {
      ...baseView,
      material: {
        ...baseView.material,
        secondaryMetrics: [
          {
            metric: "accuracy",
            unit: "%",
            baseline: 96,
            condition: null,
            guardrail: { operator: ">=" as const, threshold: 95, passed: false },
          },
        ],
      },
    } as StudyView;
    expect(buildNextRoundPrompt(view, state, true)).toContain("(보호 조건 >= 95% 측정값 없음)");
    expect(buildNextRoundPrompt(view, state, false)).toContain("(guardrail >= 95% not measured)");
  });
});
