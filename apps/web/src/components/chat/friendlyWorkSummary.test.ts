import { RunId, ThreadId, TurnItemId, type OrchestrationV2TurnItem } from "@ntpo/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import type { WorkLogEntry } from "../../session-logic";
import { formatWorkDurationMs, summarizeWorkSteps } from "./friendlyWorkSummary";

const START = Date.parse("2026-03-17T19:12:28.000Z");

function entry(id: string, overrides: Partial<WorkLogEntry> = {}): WorkLogEntry {
  return {
    id,
    createdAt: new Date(START).toISOString(),
    label: "Tool call",
    tone: "tool",
    toolLifecycleStatus: "completed",
    ...overrides,
  };
}

function command(id: string, text: string, overrides: Partial<WorkLogEntry> = {}): WorkLogEntry {
  return entry(id, { itemType: "command_execution", command: text, ...overrides });
}

/** A command that ran between two offsets, in milliseconds after `START`. */
function timed(id: string, from: number, to: number | null): WorkLogEntry {
  const structuredPayload: OrchestrationV2TurnItem = {
    id: TurnItemId.make(id),
    threadId: ThreadId.make("thread-1"),
    runId: RunId.make("run-1"),
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: 0,
    status: to === null ? "running" : "completed",
    title: null,
    startedAt: DateTime.makeUnsafe(START + from),
    completedAt: to === null ? null : DateTime.makeUnsafe(START + to),
    updatedAt: DateTime.makeUnsafe(START + (to ?? from)),
    type: "command_execution",
    input: "ls",
  };
  return command(id, "ls", {
    structuredPayload,
    toolLifecycleStatus: to === null ? "inProgress" : "completed",
  });
}

const kindOf = (workEntry: WorkLogEntry) => summarizeWorkSteps([workEntry], false).steps[0]?.kind;

describe("summarizeWorkSteps labels", () => {
  it.each([
    [command("a", "git status"), "명령 실행", "Run command"],
    [command("a", "pnpm test"), "테스트 실행", "Run tests"],
    [entry("a", { requestKind: "file-read" }), "파일 확인", "Read file"],
    [entry("a", { itemType: "file_change" }), "코드 수정", "Edit code"],
    [entry("a", { itemType: "file_search" }), "검색", "Search"],
    [entry("a", { itemType: "web_search" }), "웹 검색", "Search the web"],
    [entry("a", { itemType: "dynamic_tool", toolTitle: "Create ticket" }), "도구 실행", "Run tool"],
    [entry("a", { itemType: "reasoning", tone: "thinking" }), "생각 정리", "Think"],
  ])("names a step in both languages (%#)", (workEntry, korean, english) => {
    expect(summarizeWorkSteps([workEntry], true).steps[0]?.label).toBe(korean);
    expect(summarizeWorkSteps([workEntry], false).steps[0]?.label).toBe(english);
  });

  it.each([
    "vitest run src/a.test.ts",
    "./node_modules/.bin/vitest run",
    "cd apps/web && CI=1 pnpm exec vitest run",
    "/bin/bash -lc 'cd apps/web && npm run test:unit'",
    "timeout 60 python3 -m pytest -q",
    "cargo test --all",
    "npx playwright test",
  ])("recognizes a test run: %s", (text) => {
    expect(kindOf(command("a", text))).toBe("test");
  });

  it.each([
    "test -f package.json",
    "npm install vitest",
    "pip install pytest",
    "git commit -m 'add test'",
    "npm run build -- test",
    "playwright install",
  ])("does not mistake a mention of tests for a test run: %s", (text) => {
    expect(kindOf(command("a", text))).toBe("command");
  });
});

describe("summarizeWorkSteps targets", () => {
  const targetOf = (workEntry: WorkLogEntry) =>
    summarizeWorkSteps([workEntry], false).steps[0]?.target;

  it("unwraps the shell and keeps a script to its first line", () => {
    expect(targetOf(command("a", "/bin/bash -lc 'git status'"))).toBe("git status");
    expect(targetOf(command("a", "git status\ngit diff"))).toBe("git status");
  });

  it("shortens paths so they do not spell out where the workspace lives", () => {
    const changedFiles = ["/home/someone/repo/src/app.ts", "/home/someone/repo/src/b.ts"];
    expect(targetOf(entry("a", { itemType: "file_change", changedFiles }))).toBe("src/app.ts +1");
  });

  it("bounds a long command without splitting an emoji", () => {
    const target = targetOf(command("a", `${"a".repeat(118)}😀${"b".repeat(50)}`));
    expect(target).toBe(`${"a".repeat(118)}…`);
  });
});

describe("summarizeWorkSteps totals", () => {
  it("measures from the first start to the last finish when tools overlap", () => {
    const summary = summarizeWorkSteps([timed("a", 0, 3_000), timed("b", 1_000, 3_400)], true);
    expect(summary.summaryLabel).toBe("작업 요약 · 2단계 · 3.4s");
    expect(summary.steps.map((step) => step.durationLabel)).toEqual(["3.0s", "2.4s"]);
  });

  it("leaves the duration out when nothing has finished", () => {
    const summary = summarizeWorkSteps([timed("a", 0, null)], false);
    expect(summary.durationLabel).toBeNull();
    expect(summary.summaryLabel).toBe("Work summary · 1 step");
  });

  it("counts failures but not stopped steps as errors", () => {
    const summary = summarizeWorkSteps(
      [
        command("ok", "ls"),
        command("failed", "ls missing", { toolLifecycleStatus: "failed" }),
        command("stopped", "sleep 60", { toolLifecycleStatus: "stopped" }),
      ],
      false,
    );
    expect(summary.errorCount).toBe(1);
    expect(summary.steps.map((step) => step.status)).toEqual(["done", "error", "stopped"]);
  });

  it("headlines the step still running, not a later one that finished", () => {
    const entries = [
      command("a", "pnpm test", { toolLifecycleStatus: "inProgress" }),
      entry("b", { itemType: "file_change" }),
    ];
    expect(summarizeWorkSteps(entries, true).activeHeadline).toBe("테스트를 실행하고 있어요");
    expect(summarizeWorkSteps(entries, false).activeHeadline).toBe("Running tests");
  });

  it("has a headline before the first step arrives", () => {
    expect(summarizeWorkSteps([], true).activeHeadline).toBe("작업을 준비하고 있어요");
  });
});

it.each([
  [340, "340ms"],
  [1_200, "1.2s"],
  [12_000, "12s"],
  [59_600, "1m 0s"],
  [64_000, "1m 4s"],
])("formats %i ms as %s", (ms, label) => {
  expect(formatWorkDurationMs(ms)).toBe(label);
});
