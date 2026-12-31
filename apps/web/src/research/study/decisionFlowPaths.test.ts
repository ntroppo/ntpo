import { expect, it } from "vite-plus/test";
import { forwardPath, returnPath } from "./decisionFlowPaths";

const card = (left: number, top: number) => ({ left, top, right: left + 100, bottom: top + 50 });

it("leaves and enters cards on the sides that face each other", () => {
  expect(forwardPath(card(0, 0), card(140, 0), true).line).toMatch(/^M 100 25 .* 140 25$/);
  expect(forwardPath(card(0, 0), card(0, 80), true).line).toMatch(/^M 50 50 .* 50 80$/);
});

it("runs beside the cards that sit between a parent and its second branch", () => {
  const { line } = forwardPath(card(24, 0), card(24, 300), false);
  expect(line).toContain("V 319");
  expect(line).toMatch(/H 24$/);
});

it("returns to the run below a side-by-side pair and beside a stacked one", () => {
  expect(returnPath(card(140, 0), card(0, 0))).toMatchObject({ label: { x: 120 } });
  expect(returnPath(card(0, 80), card(0, 0)).line).toMatch(/^M 100 105 .* 100 25$/);
});
