import "~/index.css";
import type { ResearchStudyRun } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { StudyBarComparisonSvg, StudyProgressionSvg } from "./StudyMetricChart";
import { StudySecondaryMetrics } from "./StudySecondaryMetrics";

const run = (
  runId: string,
  conditionLabel: string,
  baselineValue: number,
  conditionValue: number,
  startedAt: number,
): ResearchStudyRun => ({
  runId,
  studyId: "study-1",
  questionId: "q-1",
  jobId: "j-" + runId,
  attemptId: "a-" + runId,
  dispatchId: "d-" + runId,
  operationKey: "k-" + runId,
  targetId: "local",
  targetMode: "local",
  policy: "fast-result",
  placementReason: "Local",
  conditionLabel,
  status: "completed",
  execution: "completed",
  exitCode: 0,
  baselineValue,
  conditionValue,
  unit: "ms",
  stdoutTail: "",
  stderrTail: "",
  startedAt,
  finishedAt: startedAt + 1000,
  checks: [
    { name: "Execution", status: "passed" },
    { name: "Metric", status: "passed" },
  ],
});

it("renders whiskers, individual sample dots, delta badge and interactive readout", async () => {
  const onSelect = vi.fn();
  await using screen = await render(
    <StudyBarComparisonSvg
      board
      metric="p95_ms"
      unit="ms"
      lowerIsBetter
      ko={false}
      onSelect={onSelect}
      bars={[
        {
          label: "Baseline",
          value: 100,
          stdDev: 5,
          sampleCount: 3,
          samples: [95, 100, 105],
        },
        {
          label: "Batched",
          value: 75,
          stdDev: 3,
          sampleCount: 3,
          samples: [72, 75, 78],
          accent: true,
        },
      ]}
    />,
  );
  expect(screen.container.querySelectorAll('[data-mark="whisker"]')).toHaveLength(2);
  expect(screen.container.querySelectorAll('[data-mark="sample"]')).toHaveLength(6);
  await expect.element(screen.getByText("Δ −25% · better")).toBeVisible();
  const batched = screen.getByRole("button", { name: /Batched.*n=3/ });
  await batched.hover();
  await expect.element(screen.getByText(/range 72–78 ms/)).toBeVisible();
  await batched.click();
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(1);
});

it("renders progression baseline reference line and selects runs", async () => {
  const onSelectRun = vi.fn();
  const r1 = run("r1", "v1", 100, 90, 1000);
  const r2 = run("r2", "v2", 100, 115, 2000);
  await using screen = await render(
    <StudyProgressionSvg
      board
      runs={[r1, r2]}
      activeRunId="r2"
      metric="p95_ms"
      unit="ms"
      lowerIsBetter
      ko={false}
      onSelectRun={onSelectRun}
    />,
  );
  expect(screen.container.querySelector('[data-mark="baseline-reference"]')).not.toBeNull();
  expect(screen.container.querySelectorAll('[data-trend="better"]')).toHaveLength(1);
  expect(screen.container.querySelectorAll('[data-trend="worse"]')).toHaveLength(1);
  await screen.getByRole("button", { name: /R1 · v1/ }).click();
  expect(onSelectRun).toHaveBeenCalledExactlyOnceWith(r1);
});

it("renders secondary metric cards with pass and fail guardrails", async () => {
  await using screen = await render(
    <StudySecondaryMetrics
      ko
      comparable
      items={[
        {
          metric: "accuracy",
          unit: "%",
          baseline: 80,
          condition: 76.5,
          guardrail: { operator: ">=", threshold: 77.7, passed: false },
        },
        {
          metric: "memory_mb",
          unit: "MB",
          baseline: 512,
          condition: 480,
          guardrail: { operator: "<=", threshold: 600, passed: true },
        },
      ]}
    />,
  );
  expect(screen.container.querySelector('[data-guardrail="failed"]')?.textContent).toContain(
    "미달",
  );
  expect(screen.container.querySelector('[data-guardrail="passed"]')?.textContent).toContain(
    "통과",
  );
});

it("states no change for a run with a failed check and leaves out runs in another unit", async () => {
  const failed: ResearchStudyRun = {
    ...run("r1", "v1", 100, 50, 1000),
    checks: [{ name: "Units", status: "failed" }],
  };
  const other: ResearchStudyRun = { ...run("r3", "v3", 0.1, 0.09, 3000), unit: "s" };
  await using screen = await render(
    <StudyProgressionSvg
      board
      runs={[failed, run("r2", "v2", 100, 90, 2000), other]}
      activeRunId="r2"
      metric="p95_ms"
      unit="ms"
      lowerIsBetter
      ko={false}
    />,
  );
  const label = (name: RegExp) =>
    screen.getByRole("img", { name }).element().getAttribute("aria-label");
  expect(label(/R1 · v1/)).toContain("100 → 50 ms");
  expect(label(/R1 · v1/)).not.toContain("%");
  expect(label(/R2 · v2/)).toContain("−10% (better)");
  expect(screen.container.querySelectorAll("[data-trend]")).toHaveLength(2);
});

it("keeps secondary values but drops their change when conditions are not comparable", async () => {
  await using screen = await render(
    <StudySecondaryMetrics
      ko={false}
      comparable={false}
      items={[{ metric: "loss", baseline: 0.004, condition: 0.002 }]}
    />,
  );
  await expect.element(screen.getByText("0.002")).toBeVisible();
  expect(screen.getByText(/Δ/).query()).toBeNull();
  const bar = screen.container.querySelector<HTMLElement>("[style*='width']");
  expect(bar?.style.width).toBe("100%");
});

it("reads the reported mean when only part of the samples is kept", async () => {
  await using screen = await render(
    <StudyBarComparisonSvg
      metric="p95_ms"
      unit="ms"
      ko={false}
      bars={[{ label: "Baseline", value: 100, stdDev: 5, sampleCount: 50, samples: [10, 20] }]}
    />,
  );
  const mark = screen.getByRole("img", { name: /n=50/ }).element().getAttribute("aria-label");
  expect(mark).toContain("mean 100 ± 5 ms");
  expect(mark).not.toContain("range");
});
