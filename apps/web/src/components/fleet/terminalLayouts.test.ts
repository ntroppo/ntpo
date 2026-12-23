import { expect, it } from "vite-plus/test";
import {
  moveFocusBetweenSlots,
  reconcileTerminalSlots,
  splitDownLayout,
  splitRightLayout,
} from "./terminalLayouts";

it("advances layouts cleanly on split right and split down", () => {
  expect(splitRightLayout("single")).toBe("split-2-h");
  expect(splitRightLayout("split-2-h")).toBe("split-3-h");
  expect(splitDownLayout("single")).toBe("split-2-v");
  expect(splitDownLayout("split-2-h")).toBe("split-1-2");
  expect(splitDownLayout("split-3-h")).toBe("grid-3x2");
});

it("keeps existing slot assignments stable and fills open slots with remaining tabs", () => {
  expect(reconcileTerminalSlots(4, ["a", null], ["a", "b", "c"], "a")).toEqual([
    "a",
    "b",
    "c",
    null,
  ]);
  expect(reconcileTerminalSlots(2, ["gone", "b"], ["b", "c"], "c")).toEqual(["c", "b"]);
});

it("moves focus spatially between panes on Alt+Arrow directions", () => {
  expect(moveFocusBetweenSlots("grid-3x2", 0, "right")).toBe(1);
  expect(moveFocusBetweenSlots("grid-3x2", 1, "down")).toBe(4);
  expect(moveFocusBetweenSlots("grid-3x2", 4, "left")).toBe(3);
  expect(moveFocusBetweenSlots("grid-3x2", 4, "up")).toBe(1);
  expect(moveFocusBetweenSlots("split-1-2", 0, "right")).toBe(1);
  expect(moveFocusBetweenSlots("split-1-2", 1, "down")).toBe(2);
  expect(moveFocusBetweenSlots("split-1-2", 2, "left")).toBe(0);
});
