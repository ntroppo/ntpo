import type { ResearchStudyRun } from "@ntpo/contracts";
import { describe, expect, it } from "vite-plus/test";
import {
  buildRunAutoCompareMatrix,
  type RunCompareMatrix,
  runCompareCellText,
  runCompareSummary,
} from "./runAutoCompareModel";

const run = (id: number, overrides: Partial<ResearchStudyRun> = {}) =>
  ({
    runId: `run-${id}`,
    questionId: `question-${id}`,
    conditionLabel: `condition ${id}`,
    status: "completed",
    baselineValue: 100,
    conditionValue: 100 - id * 10,
    unit: "ms",
    startedAt: id * 60_000,
    finishedAt: id * 60_000 + 5_000,
    ...overrides,
  }) as ResearchStudyRun;

const row = (matrix: RunCompareMatrix | null, key: string) =>
  matrix?.rows.find((entry) => entry.key === key);
const ids = (matrix: RunCompareMatrix | null) => matrix?.runs.map((entry) => entry.runId);

describe("buildRunAutoCompareMatrix", () => {
  it("needs two completed runs with a finite result", () => {
    expect(buildRunAutoCompareMatrix({ runs: [] })).toBeNull();
    expect(
      buildRunAutoCompareMatrix({
        runs: [
          run(1),
          run(2, { status: "running" }),
          run(3, { status: "failed" }),
          run(4, { conditionValue: null }),
          run(5, { conditionValue: Number.NaN }),
        ],
      }),
    ).toBeNull();
  });

  it("shows the five latest runs, newest first, and says how many it left out", () => {
    const matrix = buildRunAutoCompareMatrix({ runs: [3, 1, 7, 5, 2, 6, 4].map((id) => run(id)) });
    expect(ids(matrix)).toEqual(["run-7", "run-6", "run-5", "run-4", "run-3"]);
    expect(matrix && runCompareSummary(matrix, "Time", "ms", false)).toBe(
      "Time (ms) · latest 5 of 7 runs",
    );
  });

  it.each([
    [true, 0],
    [false, 2],
    [undefined, null],
  ])("picks the best result when lowerIsBetter is %s", (lowerIsBetter, best) => {
    const matrix = buildRunAutoCompareMatrix({
      runs: [run(1), run(2), run(3)],
      lowerIsBetter,
      unit: "ms",
    });
    expect(matrix?.bestIndex).toBe(best);
    expect(row(matrix, "result")?.bestIndex).toBe(best);
    expect(row(matrix, "change")?.bestIndex).toBe(best);
    expect(row(matrix, "baseline")?.bestIndex).toBeNull();
  });

  it("ranks the change apart from the result when baselines differ", () => {
    const matrix = buildRunAutoCompareMatrix({
      runs: [
        run(1, { baselineValue: 100, conditionValue: 50 }),
        run(2, { baselineValue: 45, conditionValue: 40 }),
      ],
      lowerIsBetter: true,
      unit: "ms",
    });
    expect(matrix?.bestIndex).toBe(0);
    expect(row(matrix, "change")?.bestIndex).toBe(1);
  });

  it("keeps a failed run's values but never calls it the best or states its change", () => {
    const matrix = buildRunAutoCompareMatrix({
      runs: [
        run(1),
        run(2),
        run(3, {
          checks: [
            { name: "Units", status: "failed" },
            { name: "Exit", status: "passed" },
          ],
        }),
      ],
      lowerIsBetter: true,
      unit: "ms",
    });
    expect(matrix?.runs[matrix.bestIndex ?? -1]?.runId).toBe("run-2");
    expect(row(matrix, "result")?.values).toEqual([70, 80, 90]);
    expect(row(matrix, "change")?.values).toEqual([null, -20, -10]);
    const checks = row(matrix, "checks");
    expect(matrix && checks && runCompareCellText(matrix, checks, 0, "ms", false)).toBe("1/2");
  });

  it("puts secondary metrics on the reported run only and names no best among one value", () => {
    const input = {
      runs: [run(1), run(2), run(3)],
      lowerIsBetter: true,
      secondaryMetrics: [
        { metric: "accuracy", unit: "%", baseline: 80, condition: 79, lowerIsBetter: false },
      ],
    };
    const matrix = buildRunAutoCompareMatrix({ ...input, decisionId: "question-2" });
    expect(row(matrix, "secondary:accuracy")).toMatchObject({
      values: [null, 79, null],
      bestIndex: null,
    });
    const other = buildRunAutoCompareMatrix({ ...input, decisionId: "question-9" });
    expect(row(other, "secondary:accuracy")).toBeUndefined();
  });
});
