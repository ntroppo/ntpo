import "~/index.css";
import type { ResearchStudyRun } from "@ntpo/contracts";
import { expect, it } from "vite-plus/test";
import { render } from "../../../test/render";
import { researchLocaleScope } from "../harness.testkit";
import { RunAutoCompareMatrix } from "./RunAutoCompareMatrix";

const run = (id: number, conditionValue: number, overrides: Partial<ResearchStudyRun> = {}) =>
  ({
    runId: `run-${id}`,
    questionId: `question-${id}`,
    conditionLabel: `batch ${id}`,
    status: "completed",
    baselineValue: 100,
    conditionValue,
    unit: "ms",
    startedAt: id * 60_000,
    finishedAt: id * 60_000 + 65_000,
    ...overrides,
  }) as ResearchStudyRun;

const matrix = (runs: ReadonlyArray<ResearchStudyRun>, lowerIsBetter?: boolean) => (
  <RunAutoCompareMatrix runs={runs} lowerIsBetter={lowerIsBetter} metric="p95" unit="ms" />
);

it("renders nothing until two runs can be compared", async () => {
  using _locale = researchLocaleScope("ko");
  await using screen = await render(matrix([run(1, 90), run(2, 80, { status: "running" })], true));
  expect(screen.container.textContent).toBe("");
});

it.each([
  ["ko", "최근 실행 자동 비교", "최고", "실험 결과", "−40%"],
  ["en", "Latest runs side by side", "Best", "Result", "−40%"],
] as const)(
  "marks the best run's column in %s and reads its cells as the best",
  async (locale, heading, best, result, change) => {
    using _locale = researchLocaleScope(locale);
    await using screen = await render(matrix([run(1, 90), run(2, 60), run(3, 75)], true));
    const table = screen.getByRole("table", { name: heading });
    await expect.element(table).toBeVisible();
    const marked = table.element().querySelectorAll("th[data-best]");
    expect(marked).toHaveLength(1);
    expect(marked[0]?.textContent).toContain(best);
    expect(marked[0]?.textContent).toContain("batch 2");
    await expect.element(table.getByRole("rowheader", { name: result })).toBeVisible();
    await expect.element(table.getByRole("cell", { name: `60 ms (${best})` })).toBeVisible();
    await expect.element(table.getByRole("cell", { name: `${change} (${best})` })).toBeVisible();
  },
);

it("names no best run when the study states no direction", async () => {
  using _locale = researchLocaleScope("en");
  await using screen = await render(matrix([run(1, 90), run(2, 60)]));
  await expect.element(screen.getByRole("table")).toBeVisible();
  expect(screen.container.textContent).not.toContain("Best");
});

it("scrolls inside its own box on a narrow screen", async () => {
  using _locale = researchLocaleScope("ko");
  await using screen = await render(
    <div style={{ width: 320 }}>
      {matrix(
        [1, 2, 3, 4, 5].map((id) => run(id, 100 - id)),
        true,
      )}
    </div>,
  );
  const table = screen.getByRole("table");
  await expect.element(table).toBeVisible();
  const scroller = table.element().parentElement!;
  expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
  expect(scroller.getBoundingClientRect().width).toBeLessThanOrEqual(320);
});
