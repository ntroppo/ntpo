import { describe, expect, it } from "vite-plus/test";

import { extractMcpToolCallIdentity, parseSessionUpdateEvent } from "./runtimeModel.ts";

const toolCallFromUpdate = (update: Parameters<typeof parseSessionUpdateEvent>[0]["update"]) => {
  const event = parseSessionUpdateEvent({ sessionId: "session-1", update }).events.find(
    (candidate) => candidate._tag === "ToolCallUpdated",
  );
  if (event?._tag !== "ToolCallUpdated") throw new Error("expected a tool call event");
  return event.toolCall;
};

describe("extractMcpToolCallIdentity for Antigravity", () => {
  it("recovers NTPO identity from Antigravity's Run mcp_ntpo_<tool> titles", () => {
    for (const [title, tool] of [
      ["Run mcp_ntpo_ntpo_call", "ntpo_call"],
      ["Running mcp_ntpo_ntpo_describe", "ntpo_describe"],
      ["Run mcp_ntpo_ntpo_thread_send?", "ntpo_thread_send"],
      ["Ran mcp_ntpo_delegate_task", "delegate_task"],
    ] as const) {
      const toolCall = toolCallFromUpdate({
        sessionUpdate: "tool_call",
        toolCallId: "antigravity-mcp",
        kind: "other",
        title,
        status: "pending",
        rawInput: { path: "thread.read", args: { threadId: "t1" }, toolSummary: "Read thread" },
      });
      expect(extractMcpToolCallIdentity(toolCall), title).toEqual({ server: "ntpo", tool });
    }
    for (const title of ["Run mcp_ntpo_not_a_tool", "Run mcp_github_ntpo_call"]) {
      const toolCall = toolCallFromUpdate({
        sessionUpdate: "tool_call",
        toolCallId: "antigravity-other",
        kind: "other",
        title,
        status: "pending",
      });
      expect(extractMcpToolCallIdentity(toolCall), title).toBeUndefined();
    }
  });
});
