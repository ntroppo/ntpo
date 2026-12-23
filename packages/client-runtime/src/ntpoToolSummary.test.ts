import { describe, expect, it } from "vite-plus/test";
import { resolveNtpoMcpToolDefinition } from "@ntpo/shared/ntpoMcpToolPresentation";

import { summarizeNtpoToolCalls, type NtpoToolSummaryCall } from "./ntpoToolSummary.ts";

function completed(input: unknown, output?: unknown): NtpoToolSummaryCall {
  return { input, output, outcome: "completed" };
}

describe("summarizeNtpoToolCalls", () => {
  it("counts the pull requests batch link and unlink calls changed", () => {
    const urls = ["https://github.com/o/r/pull/1", "https://github.com/o/r/pull/1", "not-a-pr"];
    const links = completed({ urls }, { linkedCount: 1 });
    expect(summarizeNtpoToolCalls("link-pr", [links, completed({ number: 3 })]).label).toBe(
      "Linked 2 pull requests",
    );
    expect(summarizeNtpoToolCalls("link-pr", [completed({ urls }, {})]).label).toBe(
      "Linked pull requests",
    );
    const batch = completed({ states: ["merged"] }, { unlinkedCount: 2 });
    expect(summarizeNtpoToolCalls("unlink-pr", [batch, completed({ number: 3 })]).label).toBe(
      "Unlinked 3 pull requests",
    );
    const uncounted = completed({ states: ["merged"] }, { isError: false });
    expect(summarizeNtpoToolCalls("unlink-pr", [uncounted]).label).toBe("Unlinked pull requests");
  });

  it("describes an accepted merge request without claiming it merged", () => {
    expect(
      summarizeNtpoToolCalls("write-pr", [completed({ auto: true }, { status: "accepted" })]),
    ).toEqual({ label: "Accepted 1 pull request change", failedCount: 0 });
  });
  it("says NTPO Bot moved only when the claim won", () => {
    const claim = (claimed: boolean) =>
      completed({}, { claimed, home: { environmentId: "env", claimedAt: 1, claimId: "c" } });
    expect(summarizeNtpoToolCalls("channel-bot-home-claim", [claim(true)]).label).toBe(
      "Moved ntpo bot to this machine",
    );
    expect(summarizeNtpoToolCalls("channel-bot-home-claim", [claim(false)]).label).toBe(
      "Tried to move ntpo bot to this machine",
    );
  });

  it("never says NTPO Bot's notes changed when the request was refused", () => {
    const refused = completed(
      { kind: "remember", quote: "remember that staging is staging-02" },
      { outcome: "refused", reason: "busy", told: true, message: "Not changed." },
    );
    const notes = resolveNtpoMcpToolDefinition("ntpo_channel_notes_change");
    expect(notes?.labels[2]).toBe("Requested");
    expect(summarizeNtpoToolCalls(notes!.summaryAction, [refused]).label).toBe(
      "Requested ntpo bot notes changes 1 time",
    );
  });

  it("describes continuing work on another machine", () => {
    expect(
      summarizeNtpoToolCalls("channel-task-move", [completed({ taskId: "task-1", host: "mini" })])
        .label,
    ).toBe("Continued ntpo tasks on another machine 1 time");
  });

  it("reads provider result envelopes without treating JSON in the message as result data", () => {
    const result = { messageId: "message-1", threadId: "actual-thread" };
    const json = JSON.stringify(result);
    const outputs = [
      result,
      { structuredContent: result },
      [{ type: "text", text: json }],
      { content: [{ text: { text: json } }], isError: false },
      json,
    ];
    const calls = outputs.map((output) =>
      completed(
        {
          toolName: "ntpo_thread_send",
          args: { threadId: "input-thread", message: '{"threadId":"fake"}' },
        },
        output,
      ),
    );
    expect(summarizeNtpoToolCalls("thread-send", calls).label).toBe("Sent 1 message to 1 thread");
    expect(
      summarizeNtpoToolCalls("thread-send", [
        completed({ toolName: "ntpo_thread_send", args: { threadId: "input-thread" } }),
        completed({ threadId: "input-thread" }),
      ]).label,
    ).toBe("Sent 2 messages to 1 thread");
  });

  it("excludes failed and unfinished sends even if the provider reports completed", () => {
    const calls: NtpoToolSummaryCall[] = [
      completed({ threadId: "success" }, { messageId: "ok", threadId: "success" }),
      completed(
        { threadId: "failed" },
        { isError: true, structuredContent: { threadId: "failed" } },
      ),
      completed({ threadId: "failed" }, [
        { type: "text", text: JSON.stringify({ _tag: "OrchestratorMcpFailure" }) },
      ]),
      { input: { threadId: "cancelled" }, output: undefined, outcome: "unfinished" },
    ];
    expect(summarizeNtpoToolCalls("thread-send", calls)).toEqual({
      label: "Sent 1 message to 1 thread",
      failedCount: 2,
    });
    expect(summarizeNtpoToolCalls("thread-send", [calls[1]!])).toEqual({
      label: "Tried to send 1 message to 1 thread",
      failedCount: 1,
    });
  });

  it("does not confuse a child's failure or wait timeout with failure of the orchestration call", () => {
    const failedChild = { taskId: "task-1", status: "failed", summary: "command not found" };
    expect(
      summarizeNtpoToolCalls("delegate", [completed({}, failedChild), completed({}, failedChild)]),
    ).toEqual({
      label: "Delegated 1 task",
      failedCount: 0,
    });
    expect(
      summarizeNtpoToolCalls(
        "task-status",
        Array.from({ length: 4 }, () => completed({ taskId: "task-1" }, failedChild)),
      ).label,
    ).toBe("Checked task status 4 times");
    expect(
      summarizeNtpoToolCalls("thread-wait", [
        completed({ threadId: "thread-1" }, { threadId: "thread-1", timedOut: true }),
      ]),
    ).toEqual({
      label: "Waited on 1 thread",
      failedCount: 0,
    });
  });

  it("names a host status read the same way the tool card does", () => {
    expect(summarizeNtpoToolCalls("host-status", [completed({})]).label).toBe(
      "Read host status 1 time",
    );
    expect(
      summarizeNtpoToolCalls("host-status", [{ input: {}, output: {}, outcome: "failed" }]).label,
    ).toBe("Tried to read host status 1 time");
  });
});
