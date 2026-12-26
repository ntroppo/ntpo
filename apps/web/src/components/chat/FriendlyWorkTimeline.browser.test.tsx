import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { RunId } from "@ntpo/contracts";
import { render } from "../../../test/render";
import type { WorkLogEntry } from "../../session-logic";
import { FriendlyWorkTimeline } from "./FriendlyWorkTimeline";
import { click, renderTimeline, type Entry } from "./MessagesTimeline.browserHarness";

function command(id: string, text: string, overrides: Partial<WorkLogEntry> = {}): WorkLogEntry {
  return {
    id,
    createdAt: "2026-03-17T19:12:28.000Z",
    label: "Ran command",
    tone: "tool",
    itemType: "command_execution",
    command: text,
    toolLifecycleStatus: "completed",
    ...overrides,
  };
}

const FINISHED = [command("status", "git status"), command("tests", "pnpm test")];

it("shows running work as one live line without a disclosure", async () => {
  await using screen = await render(
    <FriendlyWorkTimeline
      entries={[
        command("status", "git status"),
        command("tests", "pnpm test", { toolLifecycleStatus: "inProgress" }),
      ]}
      active
      ko
    />,
  );
  await expect.element(screen.getByRole("status")).toHaveTextContent("테스트를 실행하고 있어요");
  await expect.element(screen.getByText("2단계")).toBeVisible();
  expect(screen.container.querySelector("[data-friendly-work-pulse]")).not.toBeNull();
  expect(screen.getByRole("button").elements()).toHaveLength(0);
});

it("starts folded, then reveals the steps and the raw logs one level at a time", async () => {
  await using screen = await render(
    <FriendlyWorkTimeline entries={FINISHED} active={false} ko rawContent={<pre>RAW_LOG</pre>} />,
  );
  const summary = screen.getByRole("button", { name: "작업 요약 · 2단계" });
  await expect.element(summary).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByRole("listitem").elements()).toHaveLength(0);

  await userEvent.click(summary);
  await expect.element(summary).toHaveAttribute("aria-expanded", "true");
  await expect.element(screen.getByText("테스트 실행")).toBeVisible();
  await expect.element(screen.getByText("pnpm test")).toBeVisible();
  expect(screen.getByText("RAW_LOG").elements()).toHaveLength(0);

  await userEvent.click(screen.getByRole("button", { name: "원문 보기" }));
  await expect.element(screen.getByText("RAW_LOG")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "원문 접기" }));
  await expect.element(screen.getByText("RAW_LOG")).not.toBeInTheDocument();

  await userEvent.click(summary);
  await expect.element(screen.getByText("테스트 실행")).not.toBeInTheDocument();
});

it("counts failed steps on the folded row and marks which step failed", async () => {
  await using screen = await render(
    <FriendlyWorkTimeline
      entries={[
        command("status", "git status"),
        command("tests", "pnpm test", { toolLifecycleStatus: "failed" }),
      ]}
      active={false}
      ko
    />,
  );
  await expect.element(screen.getByText("오류 1개")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: /작업 요약/ }));
  await expect
    .element(screen.getByRole("listitem").filter({ hasText: "pnpm test" }))
    .toHaveTextContent("오류테스트 실행pnpm test");
  await expect
    .element(screen.getByRole("listitem").filter({ hasText: "git status" }))
    .toHaveTextContent("완료명령 실행git status");
  expect(screen.getByRole("button", { name: "원문 보기" }).elements()).toHaveLength(0);
});

it("reads in English and can start expanded", async () => {
  await using screen = await render(
    <FriendlyWorkTimeline
      entries={FINISHED}
      active={false}
      ko={false}
      defaultExpanded
      rawContent={<pre>RAW_LOG</pre>}
    />,
  );
  await expect
    .element(screen.getByRole("button", { name: "Work summary · 2 steps" }))
    .toHaveAttribute("aria-expanded", "true");
  await expect.element(screen.getByText("Run tests")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Show raw logs" })).toBeVisible();
});

const RUN_ID = RunId.make("run-1");
const GROUP: Entry[] = FINISHED.map((entry) => ({
  id: entry.id,
  kind: "work",
  createdAt: entry.createdAt,
  entry: { ...entry, runId: RUN_ID },
}));

it("adds a folded summary above an expanded group and keeps its tool calls", async () => {
  await using screen = await renderTimeline(GROUP);
  expect(screen.buttons(/^Work summary/)).toHaveLength(0);
  await click(screen.button(/^Worked/));
  await click(screen.button(/commands/i));
  const summary = screen.button(/^Work summary · 2 steps/);
  expect(summary.getAttribute("aria-expanded")).toBe("false");
  await expect.element(screen.getByRole("region", { name: "Tool calls" })).toBeVisible();

  await click(summary);
  await expect.element(screen.getByRole("list", { name: "Work steps" })).toBeVisible();
  await expect.element(screen.getByRole("region", { name: "Tool calls" })).toBeVisible();
});

it("leaves the summary out while the group's turn is still running", async () => {
  await using screen = await renderTimeline(GROUP, {
    isWorking: true,
    activeTurnInProgress: true,
    latestRun: {
      runId: RUN_ID,
      status: "running",
      startedAt: "2026-03-17T19:12:27.000Z",
      completedAt: null,
    },
  });
  const [group] = [...screen.container.querySelectorAll<HTMLElement>("[aria-expanded=false]")];
  if (!group) throw new Error("Missing live group");
  await click(group);
  await expect.element(screen.getByRole("region", { name: "Tool calls" })).toBeVisible();
  expect(screen.buttons(/^Work summary/)).toHaveLength(0);
});
