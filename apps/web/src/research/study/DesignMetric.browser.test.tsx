import "~/index.css";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { DesignMetric } from "./DesignMetric";
import { initialSetup } from "./setupDraft";

it("previews suggested measurement directions and only saves the selected one on request", async () => {
  await page.viewport(320, 720);
  const patch = vi.fn();
  const metric = "Requests completed within the response time target";
  await using screen = await render(
    <DesignMetric
      ko={false}
      busy={false}
      patch={patch}
      draft={{ ...initialSetup, metricChosen: true, metric: "latency" }}
      suggestions={[{ metric, metricUnit: "%", metricDirection: "higher_is_better" }]}
    />,
  );
  const trigger = screen.getByRole("button", { name: "Measurement metric" });
  const lower = page.getByRole("radio", { name: "Lower is better" });
  const higher = page.getByRole("radio", { name: "Higher is better" });
  const suggested = page.getByRole("button", { name: metric });
  const save = page.getByRole("button", { name: "Save" });
  await trigger.click();
  await expect.element(lower).toBeChecked();
  expect(save.element().getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
  await suggested.click();
  await expect.element(higher).toBeChecked();
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(patch).not.toHaveBeenCalled();

  await trigger.click();
  await expect.element(lower).toBeChecked();
  await expect.element(page.getByRole("textbox", { name: "Metric name" })).toHaveValue("latency");
  await suggested.click();
  higher.element().focus();
  await userEvent.keyboard("{ArrowLeft}");
  await expect.element(lower).toBeChecked();
  await save.click();
  expect(patch).toHaveBeenCalledExactlyOnceWith({
    metric,
    metricUnit: "%",
    metricDirection: "lower_is_better",
    metricChosen: true,
  });
});
