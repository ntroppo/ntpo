import type { DesktopTmuxPane } from "@ntpo/contracts";
import { expect, it } from "vite-plus/test";

import type { TerminalTab } from "./deviceTerminalTabs";
import {
  capturePanes,
  freshPanes,
  latestForDevice,
  latestForProject,
  paneTarget,
  sessionPanes,
  type SavedTerminalWorkspace,
} from "./terminalWorkspacesStore";

const shell = (id: string, alias: string): TerminalTab => ({
  id,
  workspace: "w",
  title: `${alias} · 터미널`,
  ended: false,
  target: { alias, mode: "shell" },
});
const saved = (fields: Partial<SavedTerminalWorkspace>): SavedTerminalWorkspace => ({
  id: "w",
  name: "",
  layout: "split-2-h",
  panes: [],
  updatedAt: 0,
  ...fields,
});
const live = (fields: Partial<DesktopTmuxPane>): DesktopTmuxPane => ({
  key: "$1|1|100|%1",
  session: "$1",
  name: "train",
  window: 0,
  index: 0,
  command: "python",
  attached: 0,
  dead: false,
  ...fields,
});

it("keeps what a place held after its terminal closes, until the split changes", () => {
  const tabs = [shell("a", "lab-a"), shell("b", "lab-b")];
  const both = capturePanes("split-2-h", ["a", "b"], tabs);
  expect(both.map((pane) => pane.alias)).toEqual(["lab-a", "lab-b"]);
  const previous = saved({ panes: both });
  expect(capturePanes("split-2-h", ["a", null], tabs, previous)).toEqual(both);
  expect(capturePanes("split-3-h", ["a", null, null], tabs, previous)).toEqual([both[0]]);
});

it("finds a tmux pane by name after its server restarted, and never starts a task", () => {
  const pane = {
    slot: 0,
    alias: "lab-a",
    mode: "attach" as const,
    pane: "$1|1|100|%1",
    title: "lab-a · train · 0.0 (2)",
  };
  const attach = (key: string) => ({
    title: "train · 0.0",
    target: { alias: "lab-a", mode: "attach", pane: key },
  });
  expect(paneTarget(pane, null, true)).toEqual(attach("$1|1|100|%1"));
  expect(paneTarget(pane, [live({ key: "$4|1|900|%7" })], true)).toEqual(attach("$4|1|900|%7"));
  expect(paneTarget(pane, [], true)).toEqual({
    title: "터미널",
    target: { alias: "lab-a", mode: "shell" },
  });
  expect(
    paneTarget({ slot: 0, alias: "lab-a", mode: "task", title: "lab-a · 새 작업" }, null, true),
  ).toEqual({ title: "터미널", target: { alias: "lab-a", mode: "shell" } });
});

it("opens one place per running session", () => {
  const panes = [
    live({}),
    live({ key: "$1|1|100|%2", index: 1 }),
    live({ key: "$2|1|100|%3", session: "$2", name: "eval" }),
    live({ key: "$3|1|100|%4", session: "$3", dead: true }),
  ];
  expect(sessionPanes("lab-a", panes).map((pane) => pane.title)).toEqual([
    "train · 0.0",
    "eval · 0.0",
  ]);
});

it("spreads a new layout over the chosen devices", () => {
  expect(freshPanes("split-3-h", ["lab-a", "lab-b"], true).map((pane) => pane.alias)).toEqual([
    "lab-a",
    "lab-b",
    "lab-a",
  ]);
  expect(freshPanes("grid-2x2", [], true)).toEqual([]);
});

it("picks the layout used last for a project or a device", () => {
  const panes = freshPanes("split-2-h", ["lab-a", "lab-b"], true);
  const older = saved({ id: "older", projectId: "p", panes, updatedAt: 1 });
  const newer = saved({ id: "newer", panes, updatedAt: 2 });
  expect(latestForDevice([older, newer], "lab-b")?.id).toBe("newer");
  expect(latestForProject([older, newer], "p")?.id).toBe("older");
  expect(latestForDevice([older, newer], "lab-c")).toBeUndefined();
});
