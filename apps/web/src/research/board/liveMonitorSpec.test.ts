import { expect, it } from "vite-plus/test";
import { monitorProposal } from "./liveMonitorSpec";

const run = "run_1";
function hint(blocks: unknown, runId = run) {
  return "<!-- ntpo:monitor " + JSON.stringify({ runId, blocks }) + " -->";
}

it("preserves a chosen order of summaries, exact values and one honest comparison", () => {
  for (const blocks of [
    ["table", "chart", "summary"],
    ["summary", { axis: "extent", layers: ["link", "points"] }],
    [{ axis: "zero", layers: ["bars", "baseline"] }, "table"],
    [{ axis: "extent", layers: ["experiment", "baseline"] }],
  ]) {
    expect(monitorProposal("잠정 비교예요.\n" + hint(blocks) + "\n", run)).toEqual(blocks);
  }
});

it("accepts existing single views and never carries a proposal from a different run", () => {
  expect(monitorProposal("해석\nNTPO_VIEW run_1 table", run)).toEqual(["table"]);
  expect(monitorProposal('<!-- ntpo:view {"runId":"run_1","view":"chart"} -->', run)).toEqual([
    "chart",
  ]);
  expect(monitorProposal("NTPO_VIEW run_1 execute", run)).toBeNull();
  for (const text of [
    undefined,
    "No view requested",
    "NTPO_VIEW run_11 table",
    '<!-- ntpo:view {"runId":"run_11","view":"chart"} -->',
    hint(["summary"], "run_11"),
  ]) {
    expect(monitorProposal(text, run)).toBeUndefined();
  }
});

it("rejects the whole layout for duplicate blocks or marks, ambiguous scopes or misleading scales", () => {
  const points = { axis: "extent", layers: ["points"] };
  for (const blocks of [
    [],
    "summary",
    ["summary", "summary"],
    ["chart", points],
    [points, { axis: "zero", layers: ["bars"] }],
    ["table", "chart", "summary", points],
    [{ axis: "zero", layers: [] }],
    [{ axis: "extent", layers: ["points", "points"] }],
    [{ axis: "extent", layers: ["bars", "points"] }],
    [{ axis: "zero", layers: ["link"] }],
    [{ axis: "zero", layers: ["baseline", "link"] }],
    [{ axis: "extent", layers: ["experiment"] }],
    [{ axis: "log", layers: ["points"] }],
  ]) {
    expect(monitorProposal(hint(blocks), run)).toBeNull();
  }
  expect(monitorProposal(hint(["summary"]) + "\n" + hint(["table"]), run)).toBeNull();
  expect(monitorProposal(hint(["summary"]) + "\nNTPO_VIEW run_1 chart", run)).toBeNull();
});

it("only accepts bounded declarative data, without markup, units, labels or measurement overrides", () => {
  for (const raw of [
    '{"runId":"run_1","blocks":["table"],"blocks":["chart"]}',
    '{"runId":"run_1","blocks":["summary"],"value":99}',
    '{"runId":"run_1","blocks":["table"],"__proto__":{"id":2}}',
    '{"runId":"run_1","blocks":["chart"]',
    '{"runId":"run_1","blocks":["table"]}' + " ".repeat(1024),
  ]) {
    expect(monitorProposal("<!-- ntpo:monitor " + raw + " -->", run)).toBeNull();
  }
  for (const extra of [{ unit: "%" }, { label: "Success" }, { baseline: 42 }, { svg: "<svg/>" }]) {
    expect(monitorProposal(hint([{ axis: "zero", layers: ["bars"], ...extra }]), run)).toBeNull();
  }
  expect(monitorProposal(hint(["<script/>"]), run)).toBeNull();
  expect(monitorProposal(hint([{ axis: "zero", layers: ["points", 2] }]), run)).toBeNull();
  expect(monitorProposal("a".repeat(65_536) + "\n" + hint(["table"]), run)).toBeUndefined();
  expect(monitorProposal(hint(["table"], "<svg/>"), "<svg/>")).toBeUndefined();
});
