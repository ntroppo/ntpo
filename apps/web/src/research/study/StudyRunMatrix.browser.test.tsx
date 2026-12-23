import "~/index.css";
import type { ResearchStudyRun } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { StudyRunMatrix } from "./StudyRunMatrix";

const makeRun = (
  runId: string,
  conditionLabel: string,
  baselineValue: number,
  conditionValue: number,
  startedAt: number,
  targetId = "local",
): ResearchStudyRun => ({
  runId,
  studyId: "study-1",
  questionId: "q-1",
  jobId: "j-" + runId,
  attemptId: "a-" + runId,
  dispatchId: "d-" + runId,
  operationKey: "k-" + runId,
  targetId,
  targetMode: targetId === "local" ? "local" : "ssh",
  policy: "fast-result",
  placementReason: targetId,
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

it("sorts runs and flags target parity differences", async () => {
  const onSelectRun = vi.fn();
  const r1 = makeRun("r1", "batch-8", 100, 90, 1000, "local");
  const r2 = makeRun("r2", "batch-32", 100, 60, 2000, "ssh-gpu");
  const r3 = makeRun("r3", "batch-16", 100, 80, 3000, "local");
  await using screen = await render(
    <StudyRunMatrix
      runs={[r1, r2, r3]}
      metric="p95_ms"
      unit="ms"
      lowerIsBetter
      ko={false}
      activeRunId="r3"
      onSelectRun={onSelectRun}
    />,
  );
  const ids = () =>
    Array.from(screen.container.querySelectorAll("tbody tr"), (tr) =>
      tr.getAttribute("data-run-id"),
    );
  expect(ids()).toEqual(["r3", "r2", "r1"]);
  expect(screen.container.querySelector('tr[data-run-id="r2"]')?.getAttribute("data-parity")).toBe(
    "diff",
  );
  expect(screen.container.querySelector('tr[data-run-id="r3"]')?.getAttribute("data-parity")).toBe(
    "same",
  );

  await screen.getByRole("button", { name: "Best result" }).click();
  expect(ids()).toEqual(["r2", "r3", "r1"]);

  const bestRow = screen.container.querySelector('tr[data-run-id="r2"]');
  expect(bestRow?.textContent).toContain("Best");
  await expect.element(screen.getByRole("button", { name: "Copy table" })).toBeVisible();

  await screen.getByRole("button", { name: "batch-32 · Inspect" }).click();
  expect(onSelectRun).toHaveBeenCalledExactlyOnceWith(r2);
});
