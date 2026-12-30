import type { ResearchStudyState, StudyView } from "@ntpo/contracts";
import { describe, expect, it } from "vite-plus/test";
import { explainStudyResult } from "./resultExplainer";

function makeView(
  overrides: Partial<StudyView["material"]> & {
    comparable?: boolean;
    assessment?: StudyView["assessment"];
  } = {},
): StudyView {
  return {
    digest: "d",
    comparable: overrides.comparable ?? true,
    assessment: overrides.assessment ?? "supported",
    material: {
      synthetic: overrides.synthetic ?? false,
      question: "배칭 효과가 있나요?",
      execution: overrides.execution ?? "completed",
      interpretation: "",
      limitation: "",
      next: "",
      comparison: overrides.comparison ?? {
        compatible: true,
        explanation: "동일 시드",
        baseline: {
          condition: "baseline",
          metric: "latency",
          value: 140,
          stdDev: 5,
          sampleCount: 5,
          samples: [134, 138, 140, 142, 146],
          unit: "ms",
          source: "s1",
        },
        condition: {
          condition: "batch-8",
          metric: "latency",
          value: 98,
          stdDev: 4,
          sampleCount: 5,
          samples: [93, 96, 98, 100, 103],
          unit: "ms",
          source: "s2",
        },
      },
      checks: overrides.checks ?? [{ name: "정확도", status: "passed" }],
      sources: [],
      ...(overrides.secondaryMetrics ? { secondaryMetrics: overrides.secondaryMetrics } : {}),
    },
    proposal: { target: "local", digest: "p", recipe: "r", evaluation: "" },
  } as unknown as StudyView;
}

const studyState = {
  study: {
    studyId: "s1",
    metric: "latency",
    metricUnit: "ms",
    metricDirection: "lower_is_better",
  },
  questions: [
    {
      id: "q1",
      question: "배칭을 적용할까요?",
      chosenOptionId: "o1",
      options: [{ id: "o1", label: "batch-8 실험 승인" }],
      freeTextAnswer: null,
    },
  ],
  runs: [
    {
      runId: "r1",
      questionId: "q1",
      conditionLabel: "batch-8",
      status: "completed",
      startedAt: 100,
      finishedAt: 200,
    },
  ],
  journal: [],
} as unknown as ResearchStudyState;

describe("explainStudyResult", () => {
  it("reports high confidence and links the triggering decision for repeated significant gains", () => {
    const out = explainStudyResult(makeView(), studyState, true);
    expect(out.headlineTone).toBe("success");
    expect(out.reliability.tone).toBe("success");
    expect(out.reliability.label).toBe("통계적 신뢰 높음");
    expect(out.decisionLink).toEqual({
      decisionText: "batch-8 실험 승인",
      conditionLabel: "batch-8",
    });
    expect(out.guardrailSummary?.tone).toBe("success");
    expect(out.reliability.detail).toContain("차이가 없다면 드문 결과예요");
    expect(out.reliability.detail).not.toContain("우연일 가능성이 낮아요");
  });

  it("keeps synthetic or inconclusive results neutral and never claims improvement", () => {
    const synthetic = explainStudyResult(makeView({ synthetic: true }), studyState, true);
    expect(synthetic.headlineTone).toBe("neutral");
    expect(synthetic.headline).not.toContain("좋아졌어요");

    const inconclusive = explainStudyResult(
      makeView({ assessment: "inconclusive" }),
      studyState,
      true,
    );
    expect(inconclusive.headlineTone).toBe("neutral");
    expect(inconclusive.headline).not.toContain("좋아졌어요");
  });

  it("caps n < 5 significant differences as directional instead of high confidence", () => {
    const smallN = makeView({
      comparison: {
        compatible: true,
        explanation: "동일 시드",
        baseline: {
          condition: "baseline",
          metric: "latency",
          value: 140,
          stdDev: 2,
          sampleCount: 3,
          samples: [138, 140, 142],
          unit: "ms",
          evaluator: "eval",
          inputVersion: "v1",
          codeVersion: "c1",
          source: "s1",
        },
        condition: {
          condition: "batch-8",
          metric: "latency",
          value: 98,
          stdDev: 2,
          sampleCount: 3,
          samples: [96, 98, 100],
          unit: "ms",
          evaluator: "eval",
          inputVersion: "v1",
          codeVersion: "c2",
          source: "s2",
        },
      },
    });
    const out = explainStudyResult(smallN, studyState, true);
    expect(out.reliability.tone).toBe("neutral");
    expect(out.reliability.label).toBe("방향성 참고");
  });

  it("warns about single-trial noise when only one sample was recorded", () => {
    const single = makeView({
      comparison: {
        compatible: true,
        explanation: "",
        baseline: {
          condition: "baseline",
          metric: "latency",
          value: 140,
          unit: "ms",
          evaluator: "eval",
          inputVersion: "v1",
          codeVersion: "c1",
          source: "s1",
        },
        condition: {
          condition: "batch-8",
          metric: "latency",
          value: 110,
          unit: "ms",
          evaluator: "eval",
          inputVersion: "v1",
          codeVersion: "c2",
          source: "s2",
        },
      },
    });
    const out = explainStudyResult(single, studyState, true);
    expect(out.reliability.label).toBe("단일 측정 주의");
    expect(out.reliability.tone).toBe("warning");
  });

  it("withholds confidence when a reported mean contradicts its own samples", () => {
    const view = makeView();
    const { comparison } = view.material;
    const contradicted = makeView({
      comparison: { ...comparison, condition: { ...comparison.condition!, value: 80 } },
    });
    const ko = explainStudyResult(contradicted, studyState, true);
    expect(ko.reliability).toMatchObject({ label: "신뢰 보류", tone: "destructive" });
    expect(ko.reliability.detail).toContain("실험 평균: 보고값 80 ms, 표본 계산값 98 ms");
    expect(ko.headlineTone).toBe("destructive");
    const en = explainStudyResult(contradicted, studyState, false);
    expect(JSON.stringify(en)).not.toContain("High confidence");
    expect(en.reliability.detail).toContain("Experiment mean: reported 80 ms, samples give 98 ms");
  });

  it("blocks adopting a raw improvement when a check fails", () => {
    const failed = makeView({
      checks: [{ name: "정확도", evaluator: "eval", status: "failed", source: "s1" }],
    });
    const out = explainStudyResult(failed, studyState, true);
    expect(out.headlineTone).toBe("destructive");
    expect(out.reliability.tone).toBe("destructive");
    expect(out.guardrailSummary?.tone).toBe("destructive");
  });

  it("emits no percent characters when comparison is incompatible", () => {
    const incompatible = makeView({
      comparable: false,
      comparison: {
        compatible: false,
        explanation: "입력 불일치",
        baseline: {
          condition: "baseline",
          metric: "accuracy",
          value: 80,
          unit: "%",
          evaluator: "eval",
          inputVersion: "v1",
          codeVersion: "c1",
          source: "s1",
        },
        condition: {
          condition: "batch-8",
          metric: "accuracy",
          value: 90,
          unit: "%",
          evaluator: "eval",
          inputVersion: "v2",
          codeVersion: "c2",
          source: "s2",
        },
      },
    });
    const out = explainStudyResult(incompatible, studyState, true);
    const joined = JSON.stringify(out);
    expect(joined).not.toContain("%");
  });
});
