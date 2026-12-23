import type { StudyView } from "@ntpo/contracts";
import { expect, it } from "vite-plus/test";
import { render } from "../../../test/render";
import { StudyExecutiveStrip } from "./StudyExecutiveStrip";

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
