import { expect, it } from "vite-plus/test";
import { render } from "../../../test/render";
import { StudyStatsSummary } from "./StudyStatsSummary";

it("renders 95% CI, Welch p-value, and Hedges g for multi-sample comparisons", async () => {
  await using screen = await render(
    <StudyStatsSummary
      baseline={{ mean: 100, stdDev: 4, n: 6 }}
      condition={{ mean: 80, stdDev: 3, n: 6 }}
      unit="ms"
      ko
    />,
  );
  await expect.element(screen.getByText(/95% CI/)).toBeVisible();
  await expect.element(screen.getByText("< 0.001")).toBeVisible();
  await expect.element(screen.getByText(/Hedges' g/)).toBeVisible();
  await expect.element(screen.getByText(/큼/)).toBeVisible();
  expect(screen.getByText(/표본이 적어/).query()).toBeNull();
});

it("adds an honest small-sample caveat when n < 5 and hides when n < 2", async () => {
  await using screen = await render(
    <StudyStatsSummary
      baseline={{ mean: 100, stdDev: 4, n: 3 }}
      condition={{ mean: 92, stdDev: 3, n: 3 }}
      unit="ms"
      ko
    />,
  );
  await expect.element(screen.getByText("표본이 적어(n<5) 참고용 지표예요.")).toBeVisible();

  await screen.rerender(
    <StudyStatsSummary
      baseline={{ mean: 100, stdDev: null, n: 1 }}
      condition={{ mean: 92, stdDev: null, n: 1 }}
      unit="ms"
      ko
    />,
  );
  expect(screen.getByText(/95% CI/).query()).toBeNull();
});

it("reports no p-value for identical repeats, which leave no variance to test", async () => {
  await using screen = await render(
    <StudyStatsSummary
      baseline={{ mean: 100, stdDev: 0, n: 3 }}
      condition={{ mean: 92, stdDev: 0, n: 3 }}
      unit="ms"
      ko
    />,
  );
  expect(screen.container.textContent).toBe("");
});
