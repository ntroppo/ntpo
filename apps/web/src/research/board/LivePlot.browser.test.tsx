import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { captureBoard } from "../shell/researchBoard.testkit";
import { LivePlot } from "./LivePlot";
import type { PlotSpec } from "./liveMonitorSpec";

const linked: PlotSpec = { axis: "extent", layers: ["baseline", "link", "points"] };
const bars: PlotSpec = { axis: "zero", layers: ["bars", "points", "experiment"] };
const props = {
  metric: "elapsed_ms",
  unit: "ms",
  baseline: 42,
  condition: 29,
  ko: true,
  spec: linked,
};

it("draws chosen layers in order and pads the two values on an extent axis", async () => {
  await page.viewport(640, 320);
  await using screen = await render(
    <main className="bg-background p-6 text-foreground">
      <LivePlot {...props} />
    </main>,
  );
  const plot = screen.getByRole("figure", { name: "측정값 비교 그림" }).element();
  const marks = plot.querySelectorAll("[data-layer]");
  expect([...marks].map((mark) => mark.getAttribute("data-layer"))).toEqual(linked.layers);
  const line = plot.querySelector('[data-layer="link"]')!;
  const ticks = [...plot.querySelectorAll("[data-plot-axis] span")].map((node) =>
    Number.parseFloat(node.textContent!),
  );
  expect(ticks).toEqual([25, 35, 45]);
  const low = ticks[0]!;
  const high = ticks[2]!;
  expect(low).toBeLessThan(props.condition);
  expect(high).toBeGreaterThan(props.baseline);
  expect(line.getAttribute("y1")).toBe(line.getAttribute("y2"));
  const measurement = (key: string) =>
    low + (Number.parseFloat(line.getAttribute(key)!) / 100) * (high - low);
  expect(measurement("x1")).toBeCloseTo(props.baseline);
  expect(measurement("x2")).toBeCloseTo(props.condition);
  await captureBoard("extent");
});

it("places bars on opposite sides of zero and lets the legend reveal exact values", async () => {
  await page.viewport(420, 320);
  await using screen = await render(
    <main className="bg-background p-5 text-foreground">
      <LivePlot {...props} spec={bars} baseline={-4.123456789} condition={8.246913578} ko={false} />
    </main>,
  );
  const plot = screen.getByRole("figure", { name: "Measurement comparison plot" });
  const [left, right] = plot.element().querySelectorAll('[data-layer="bars"] rect');
  const start = Number.parseFloat(left!.getAttribute("x")!);
  const width = Number.parseFloat(left!.getAttribute("width")!);
  const zero = Number.parseFloat(right!.getAttribute("x")!);
  expect(start + width).toBeCloseTo(zero);
  expect(zero).toBeCloseTo(100 / 3);
  expect(Number.parseFloat(right!.getAttribute("width")!)).toBeCloseTo(2 * width);
  const baseline = plot.getByRole("button", { name: "Baseline" });
  const experiment = plot.getByRole("button", { name: "Experiment" });
  expect(baseline.element().textContent).toContain("≈-4.12346 ms");
  await userEvent.keyboard("{Tab}{Enter}");
  await expect.element(baseline).toHaveAttribute("aria-pressed", "true");
  expect(baseline.element().textContent).toContain("-4.123456789 ms");
  await captureBoard("negative");
  await experiment.click();
  await expect.element(baseline).toHaveAttribute("aria-pressed", "false");
  expect(experiment.element().textContent).toContain("8.246913578 ms");
  await userEvent.keyboard("{Escape}");
  await expect.element(experiment).toHaveAttribute("aria-pressed", "false");
});

it("distinguishes equal values and wraps long units in a narrow dark pane", async () => {
  await page.viewport(320, 380);
  const root = document.documentElement.classList;
  const dark = root.contains("dark");
  root.add("dark");
  using _theme = { [Symbol.dispose]: () => root.toggle("dark", dark) };
  const spec: PlotSpec = { axis: "extent", layers: ["baseline", "experiment", "link"] };
  const unit = "milligramsPerKilogramPerTwentyFourHours";
  await using screen = await render(
    <main className="dark min-h-screen bg-background p-4 text-foreground">
      <LivePlot {...props} spec={spec} unit={unit} baseline={0} condition={0} />
    </main>,
  );
  const plot = screen.getByRole("figure");
  const circle = plot.element().querySelector('[data-layer="baseline"] circle')!;
  const square = plot.element().querySelector('[data-layer="experiment"] rect')!;
  expect(circle.getAttribute("cx")).toBe("50%");
  expect(square.getAttribute("x")).toBe("50%");
  expect(square.getAttribute("y")).not.toBe(circle.getAttribute("cy"));
  for (const label of ["기준선", "실험"]) {
    const value = plot.getByRole("button", { name: label });
    expect(value.element().textContent).toContain("0 " + unit);
    expect(value.element().scrollWidth).toBe(value.element().clientWidth);
  }
  expect(document.documentElement.scrollWidth).toBe(320);
  await captureBoard("equal-dark");
});

it("keeps coordinates inside the plot for extreme, tiny and near-equal measurements", async () => {
  await page.viewport(320, 440);
  await using screen = await render(<LivePlot {...props} />);
  for (const spec of [bars, linked]) {
    for (const [a, b] of [
      [0, 0],
      [-20, -4],
      [-Number.MAX_VALUE, Number.MAX_VALUE],
      [Number.MAX_VALUE, Number.MAX_VALUE],
      [Number.MIN_VALUE, 2 * Number.MIN_VALUE],
      [1, 1 + Number.EPSILON],
      [0, 1e-10],
    ] as const) {
      await screen.rerender(<LivePlot {...props} baseline={a} condition={b} spec={spec} />);
      const plot = screen.getByRole("figure").element();
      expect(plot.outerHTML).not.toMatch(/Infinity|NaN/);
      const circle = plot.querySelector('[data-layer="points"] circle')!;
      const square = plot.querySelector('[data-layer="points"] rect')!;
      const x = Number.parseFloat(circle.getAttribute("cx")!);
      const y = Number.parseFloat(square.getAttribute("x")!);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(100);
      expect(Math.sign(x - y)).toBe(Math.sign(a - b));
      expect(document.documentElement.scrollWidth).toBe(320);
    }
  }
});

it("does not draw a non-finite aggregate", async () => {
  await using screen = await render(<LivePlot {...props} condition={NaN} />);
  expect(screen.getByRole("figure").query()).toBeNull();
});
