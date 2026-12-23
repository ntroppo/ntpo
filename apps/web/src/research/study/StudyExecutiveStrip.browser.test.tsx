import type { StudyView } from "@ntpo/contracts";
import { expect, it } from "vite-plus/test";
import { render } from "../../../test/render";
import { StudyExecutiveStrip } from "./StudyExecutiveStrip";
import { secondaryMetricsOf } from "./studyStats";

const baseView = {
  digest: "d".repeat(64),
  comparable: true,
  assessment: "supported",
  history: [],
  evidenceText: null,
  material: {
    schema: 1,
    synthetic: false,
    question: "배치 처리로 p95 지연이 줄어들까요?",
    execution: "completed",
    interpretation: "줄었어요.",
    changes: "배치 켜기",
    limitation: "잠정 결과",
    next: "재현 확인",
    proposedAssessment: "supported",
    replication: "not_requested",
    comparison: {
      compatible: true,
      explanation: "same",
      baseline: {
        condition: "baseline",
        metric: "p95_ms",
        unit: "ms",
        value: 100,
        stdDev: 4.2,
        sampleCount: 5,
        samples: [95, 98, 100, 102, 105],
        evaluator: "ntpo",
        inputVersion: "worktree",
        codeVersion: "v1",
        source: "ev-b",
      },
      condition: {
        condition: "batched",
        metric: "p95_ms",
        unit: "ms",
        value: 72,
        stdDev: 2.5,
        sampleCount: 5,
        samples: [69, 71, 72, 73, 75],
        evaluator: "ntpo",
        inputVersion: "worktree",
        codeVersion: "v2",
        source: "ev-c",
      },
    },
    checks: [
      { name: "Metric present", evaluator: "ntpo", status: "passed", source: "ev-c" },
      { name: "Guardrail", evaluator: "ntpo", status: "passed", source: "ev-c" },
    ],
    sources: [],
  },
  proposal: {
    target: "gpu-box-1",
  },
} as unknown as StudyView;

it("renders primary delta, checks, guardrail pass summary, and target", async () => {
  await using screen = await render(
    <StudyExecutiveStrip
      view={baseView}
      secondaryMetrics={[
        {
          metric: "accuracy",
          unit: "%",
          baseline: 96.2,
          condition: 96.0,
          guardrail: { operator: ">=", threshold: 95, passed: true },
        },
      ]}
      lowerIsBetter
      ko
    />,
  );
  await expect.element(screen.getByText("100 → 72 ms")).toBeVisible();
  await expect.element(screen.getByText(/−28%/)).toBeVisible();
  await expect.element(screen.getByText("2/2")).toBeVisible();
  await expect.element(screen.getByText("1/1 통과")).toBeVisible();
  await expect.element(screen.getByText("gpu-box-1")).toBeVisible();
});

it("falls back to sample count when no guardrails are present", async () => {
  await using screen = await render(
    <StudyExecutiveStrip view={baseView} secondaryMetrics={[]} lowerIsBetter ko />,
  );
  await expect.element(screen.getByText("n=5")).toBeVisible();
  await expect.element(screen.getByText("±2.5 ms")).toBeVisible();
});

it("withholds the change when a check failed and reports an unmeasured guardrail as unmeasured", async () => {
  const view = {
    ...baseView,
    material: {
      ...baseView.material,
      checks: [{ name: "Units", evaluator: "ntpo", status: "failed", source: "ev-c" }],
      secondaryMetrics: [
        {
          metric: "accuracy",
          unit: "%",
          baseline: 96,
          condition: null,
          guardrail: { operator: ">=", threshold: 95, passed: false },
        },
      ],
    },
  } as unknown as StudyView;
  await using screen = await render(
    <StudyExecutiveStrip
      view={view}
      secondaryMetrics={secondaryMetricsOf(view.material)}
      lowerIsBetter
      ko
    />,
  );
  await expect.element(screen.getByText("비교 불가")).toBeVisible();
  expect(screen.getByText(/28%/).query()).toBeNull();
  await expect.element(screen.getByText("측정하지 못한 항목 있음")).toBeVisible();
});

it("names both sample counts when they differ and claims no measurement without one", async () => {
  const strip = (comparison: object) => (
    <StudyExecutiveStrip
      view={
        {
          ...baseView,
          material: {
            ...baseView.material,
            comparison: { ...baseView.material.comparison, ...comparison },
          },
        } as unknown as StudyView
      }
      secondaryMetrics={[]}
      ko
    />
  );
  const { baseline } = baseView.material.comparison;
  await using screen = await render(
    strip({ baseline: { ...baseline, stdDev: null, sampleCount: 1, samples: [100] } }),
  );
  await expect.element(screen.getByText("n=1/5")).toBeVisible();
  await screen.rerender(strip({ baseline: null, condition: null }));
  await expect.element(screen.getByText("측정값 없음")).toBeVisible();
  expect(screen.getByText("단일 측정").query()).toBeNull();
});
