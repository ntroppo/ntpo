import "~/index.css";
import type { ResearchStudyRun } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { buildRunMatrixMarkdown, StudyRunMatrix } from "./StudyRunMatrix";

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

it("keeps a run with a failed check out of the ranking and the stated changes", async () => {
  const failed: ResearchStudyRun = {
    ...makeRun("bad", "broken", 100, 5, 3000),
    checks: [{ name: "Metric", status: "failed" }],
  };
  const runs = [makeRun("r1", "a", 100, 90, 1000), makeRun("r2", "b", 100, 80, 2000), failed];
  await using screen = await render(
    <StudyRunMatrix runs={runs} metric="p95_ms" unit="ms" lowerIsBetter ko={false} />,
  );
  for (const name of ["Best result", "Largest change"]) {
    await screen.getByRole("button", { name }).click();
    expect(
      Array.from(screen.container.querySelectorAll("tbody tr"), (tr) =>
        tr.getAttribute("data-run-id"),
      ),
    ).toEqual(["r2", "r1", "bad"]);
  }
  expect(screen.container.textContent).not.toContain("95%");
  expect(buildRunMatrixMarkdown(runs, "ms", false)).toContain(
    "| broken | 100 ms | 5 ms | - | 0/1 | local |",
  );
});

it("orders percentage runs by points and offers no ranking without a direction", async () => {
  const small = { ...makeRun("small", "a", 1, 2, 2000), unit: "%" };
  const large = { ...makeRun("large", "b", 50, 60, 1000), unit: "%" };
  await using screen = await render(
    <StudyRunMatrix
      runs={[small, large]}
      metric="accuracy"
      unit="%"
      lowerIsBetter={false}
      ko={false}
    />,
  );
  await screen.getByRole("button", { name: "Largest change" }).click();
  expect(screen.container.querySelector("tbody tr")?.getAttribute("data-run-id")).toBe("large");
  await screen.rerender(
    <StudyRunMatrix runs={[small, large]} metric="accuracy" unit="%" ko={false} />,
  );
  expect(screen.getByRole("button", { name: "Best result" }).query()).toBeNull();
});
