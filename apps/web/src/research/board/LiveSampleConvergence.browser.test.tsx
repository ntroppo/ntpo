import "~/index.css";
import type { ResearchLiveProgress } from "@ntpo/contracts";
import { expect, it } from "vite-plus/test";
import { render } from "../../../test/render";
import { LiveSampleConvergence } from "./LiveSampleConvergence";

it("draws the first condition sample that already sets the axis range", async () => {
  const progress: ResearchLiveProgress = {
    currentStep: 2,
    completedSamples: 1,
    totalSamples: 3,
    stepStartedAt: 1,
    partialBaseline: 10,
    partialCondition: 40,
    baselineSamples: [10, 10, 10],
    conditionSamples: [40],
  };
  await using screen = await render(<LiveSampleConvergence progress={progress} unit="ms" ko />);
  const dots = [...screen.container.querySelectorAll("[data-sample-dot]")];
  expect(dots.map((dot) => dot.getAttribute("data-sample-dot"))).toEqual([
    "baseline",
    "baseline",
    "baseline",
    "condition",
  ]);
  for (const dot of dots) expect(Number.isFinite(Number(dot.getAttribute("cy")))).toBe(true);
});
