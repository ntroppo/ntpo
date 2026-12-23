import "~/index.css";
import type { ResearchStudyRun, ResearchStudyState } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { StudyLineageTimeline } from "./StudyLineageTimeline";

const run = (
  runId: string,
  conditionLabel: string,
  baselineValue: number,
  conditionValue: number,
  startedAt: number,
): ResearchStudyRun => ({
  runId,
  studyId: "s1",
  questionId: "q1",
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
});

it("renders runs, branches, and decisions in chronological order and inspects runs", async () => {
  const r1 = run("r1", "baseline-opt", 100, 82, 1000);
  const r2 = run("r2", "follow-up-opt", 100, 74, 3000);
  const onSelectRun = vi.fn();
  const state = {
    study: {
      studyId: "s1",
      metricUnit: "ms",
      metricDirection: "lower_is_better",
    },
    relatedStudyIds: ["s2", "s3"],
    runs: [r2, r1],
    journal: [
      {
        entryId: "e1",
        kind: "branch",
        text: "Branched to test cache eviction",
        createdAt: 2000,
      },
      {
        entryId: "e2",
        kind: "keep",
        text: "Locked batch-32 as default",
        createdAt: 4000,
      },
    ],
  } as unknown as ResearchStudyState;

  await using screen = await render(
    <StudyLineageTimeline state={state} ko onSelectRun={onSelectRun} />,
  );
  const kinds = Array.from(screen.container.querySelectorAll("[data-lineage-node]"), (el) =>
    el.getAttribute("data-lineage-node"),
  );
  expect(kinds).toEqual(["run", "branch", "run", "keep"]);
  await expect.element(screen.getByText("분기", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("채택", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("연결된 연구 2개")).toBeVisible();
  await screen.getByRole("button", { name: "보기" }).first().click();
  expect(onSelectRun).toHaveBeenCalledExactlyOnceWith(r1);
});

it("translates run status and hides the change when a check did not pass", async () => {
  const passed = { ...run("r1", "ok", 100, 80, 1000), checks: [{ name: "a", status: "passed" }] };
  const state = {
    study: { studyId: "s1", metricUnit: "ms", metricDirection: "lower_is_better" },
    runs: [
      passed,
      { ...run("r2", "over", 100, 70, 2000), checks: [{ name: "a", status: "failed" }] },
      { ...run("r3", "gone", 100, 60, 3000), checks: [{ name: "a", status: "missing" }] },
    ],
  } as unknown as ResearchStudyState;
  await using screen = await render(<StudyLineageTimeline state={state} ko={false} />);
  await expect.element(screen.getByText("Run completed").first()).toBeVisible();
  const rows = Array.from(
    screen.container.querySelectorAll('[data-lineage-node="run"]'),
    (row) => row.textContent,
  );
  expect(rows.map((row) => row.includes("Δ"))).toEqual([true, false, false]);
});
