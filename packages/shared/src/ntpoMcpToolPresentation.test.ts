import { describe, expect, it } from "vite-plus/test";

import {
  NTPO_MCP_TOOL_NAMES,
  resolveNtpoMcpItemCall,
  resolveNtpoMcpShippedToolId,
  resolveNtpoMcpToolDefinition,
  resolveNtpoMcpToolId,
  resolveNtpoMcpToolPresentation,
} from "./ntpoMcpToolPresentation.ts";

describe("resolveNtpoMcpToolPresentation", () => {
  it("presents a task move as continuing work on another machine", () => {
    expect(resolveNtpoMcpToolPresentation("mcp__ntpo__channel_task_move")).toEqual({
      displayName: "Continue an ntpo task on another machine",
      logo: "t3-code",
    });
    expect(resolveNtpoMcpToolDefinition("channel_task_move")?.summaryAction).toBe(
      "channel-task-move",
    );
  });

  it.each([
    ["ntpo_pending_request_respond", "ntpo_pending_request_respond"],
    ["ntpo_html_render", "ntpo_html_render"],
  ] as const)("renders stored %s with the same semantics as %s", (stored, current) => {
    expect(resolveNtpoMcpToolPresentation(current)).not.toBeNull();
    expect(resolveNtpoMcpToolDefinition(stored)).toEqual(resolveNtpoMcpToolDefinition(current));
    for (const prefix of ["", "mcp__ntpo__", "ntpo.", "ntpo-thread_with_ids_"]) {
      expect(resolveNtpoMcpToolPresentation(`${prefix}${stored} completed`)).toEqual(
        resolveNtpoMcpToolPresentation(`${prefix}${current} completed`),
      );
      expect(resolveNtpoMcpToolId(`${prefix}${stored}`)).toBe(current);
      expect(resolveNtpoMcpShippedToolId(`${prefix}${stored}`)).toBe(
        resolveNtpoMcpShippedToolId(current),
      );
    }
    expect(resolveNtpoMcpToolPresentation(`mcp__another-server__${stored}`)).toBeNull();
  });

  it("recognizes a call by its listed canonical name as the tool it shipped as", () => {
    expect(resolveNtpoMcpShippedToolId("mcp__ntpo__ntpo_html_render")).toBe("html_render");
    expect(resolveNtpoMcpShippedToolId("mcp__ntpo__ntpo_task_create")).toBe("delegate_task");
    expect(resolveNtpoMcpShippedToolId("mcp__ntpo__html_render")).toBe("html_render");
    expect(resolveNtpoMcpShippedToolId("mcp__ntpo__ntpo_thread_send")).toBe("ntpo_thread_send");

    expect(resolveNtpoMcpToolId("mcp__ntpo__ntpo_html_render")).toBe("ntpo_html_render");
  });

  it("does not infer an alias for an unknown prefixed tool", () => {
    for (const name of [
      "t3_thread_send",
      "mcp__t3-code__ntpo_thread_send",
      "ntpo_unknown_tool",
      "ntpo_unknown_tool",
    ]) {
      expect(resolveNtpoMcpToolPresentation(name)).toBeNull();
      expect(resolveNtpoMcpToolId(name)).toBeNull();
    }
  });

  it("recognizes every ntpo tool across provider prefixes and completion suffixes", () => {
    for (const tool of NTPO_MCP_TOOL_NAMES) {
      const presentation = resolveNtpoMcpToolPresentation(tool);
      for (const prefix of [
        "mcp__ntpo__",
        "ntpo.",
        "ntpo/",
        "ntpo:",
        "ntpo · ",
        "mcp_ntpo_",
        "ntpo__",
        "mcp__ntpo-direct__",
        "ntpo-direct.",
        "ntpo ",
      ]) {
        expect(resolveNtpoMcpToolPresentation(`${prefix}${tool} completed`), tool).toEqual(
          presentation,
        );
      }
      expect(resolveNtpoMcpToolPresentation(`mcp__another-server__${tool}`), tool).toBeNull();
    }
  });

  it("renders ntpo names while leaving unknown and foreign tools generic", () => {
    expect(resolveNtpoMcpToolPresentation("ntpo-thread_child_1_delegate_task")?.displayName).toBe(
      "Delegate a child task",
    );
    expect(resolveNtpoMcpToolPresentation("ntpo-thread_child_1_not_a_tool")).toBeNull();
    expect(resolveNtpoMcpToolPresentation("mcp__weather__delegate_task")).toBeNull();
    expect(resolveNtpoMcpToolPresentation("mcp__ntpo__not_a_tool")).toBeNull();
  });

  it("matches OpenCode 2's per-thread server names, whose thread ids hold underscores", () => {
    expect(
      resolveNtpoMcpToolPresentation("ntpo-thread_opencode2-adapter_delegate_task")?.displayName,
    ).toBe("Delegate a child task");
    expect(
      resolveNtpoMcpToolPresentation("ntpo-thread_opencode2-adapter_ntpo_thread_send")?.displayName,
    ).toBe(resolveNtpoMcpToolPresentation("ntpo_thread_send")?.displayName);
    expect(resolveNtpoMcpToolPresentation("ntpo-thread_opencode2-adapter_not_a_tool")).toBeNull();
  });
});

it("keeps answer lifecycle labels and permits resolved question reads", () => {
  for (const tool of ["ntpo_pending_request_respond", "ntpo_pending_request_respond"]) {
    expect(resolveNtpoMcpToolDefinition(tool)?.labels).toEqual([
      "Answer",
      "Answering",
      "Answered",
      "pending questions",
    ]);
    expect(resolveNtpoMcpToolDefinition(tool)?.summaryAction).toBe("question-respond");
  }
  expect(resolveNtpoMcpToolDefinition("ntpo_pending_request_read")?.labels).toEqual([
    "Read",
    "Reading",
    "Read",
    "questions",
  ]);
});

it.each(["ntpo_review_findings_record", "ntpo_review_findings_export", "channel_task_export"])(
  "presents %s through direct and provider-qualified names",
  (tool) => {
    for (const name of [tool, `mcp__ntpo__${tool}`, `NTPO.${tool}`]) {
      expect(resolveNtpoMcpToolDefinition(name)?.labels).toHaveLength(4);
      expect(resolveNtpoMcpToolPresentation(name)?.logo).toBe("t3-code");
      expect(resolveNtpoMcpToolDefinition(name)?.summaryAction).toBeDefined();
    }
  },
);

describe("resolveNtpoMcpItemCall", () => {
  it.each(["thread.read", "ntpo_thread_read"])(
    "labels an ntpo_call to %s as the thread read it ran, with its args",
    (path) => {
      const call = resolveNtpoMcpItemCall({
        toolName: "mcp__ntpo__ntpo_call",
        input: { path, args: { threadId: "t1" } },
      });
      expect(call.toolName).toBe("ntpo_thread_read");
      expect(call.input).toEqual({ threadId: "t1" });
      expect(call.presentation).toEqual(resolveNtpoMcpToolPresentation("ntpo_thread_read"));
      expect(call.definition?.summaryAction).toBe("thread-read");
    },
  );

  it.each([
    ["an unknown path", { path: "nope.missing", args: {} }],
    ["a surface path", { path: "surface.describe", args: {} }],
    ["no path", { args: {} }],
  ])("keeps the ntpo_call label for %s", (_case, input) => {
    const call = resolveNtpoMcpItemCall({ toolName: "mcp__ntpo__ntpo_call", input });
    expect(call.toolName).toBe("mcp__ntpo__ntpo_call");
    expect(call.input).toEqual(input);
    expect(call.presentation).toEqual(resolveNtpoMcpToolPresentation("ntpo_call"));
  });

  it("labels a stored ntpo_call by the path it ran", () => {
    const call = resolveNtpoMcpItemCall({
      toolName: "mcp__ntpo__ntpo_call",
      input: { path: "thread.read", args: { threadId: "t1" } },
    });
    expect(call).toMatchObject({ toolName: "ntpo_thread_read", input: { threadId: "t1" } });
  });

  it("leaves a direct tool call as itself", () => {
    const input = { path: "thread.read" };
    const call = resolveNtpoMcpItemCall({ toolName: "ntpo_thread_send", input });
    expect(call).toMatchObject({ toolName: "ntpo_thread_send", input });
  });

  it.each(["Run mcp_ntpo_ntpo_call", "Running mcp_ntpo_ntpo_call", "Run mcp_ntpo_ntpo_call?"])(
    "labels an Antigravity %s by the path it ran",
    (toolName) => {
      const call = resolveNtpoMcpItemCall({
        toolName,
        input: { path: "thread.read", args: { threadId: "t1" }, toolSummary: "Read thread" },
      });
      expect(call).toMatchObject({ toolName: "ntpo_thread_read", input: { threadId: "t1" } });
    },
  );

  it.each([
    { name: "thread.read", arguments: { threadId: "t1" } },
    { tool: "ntpo_thread_read", input: { threadId: "t1" } },
    { resource: "thread", verb: "read", args: { threadId: "t1" } },
  ])("reads an ntpo_call spelled %j as the server runs it", (input) => {
    const call = resolveNtpoMcpItemCall({ toolName: "mcp__ntpo__ntpo_call", input });
    expect(call).toMatchObject({ toolName: "ntpo_thread_read", input: { threadId: "t1" } });
  });
});

it("presents the direct ntpo wait tool", () => {
  for (const name of [
    "ntpodirect.ntpo_thread_wait",
    "mcp__ntpodirect__ntpo_thread_wait",
    "ntpo-direct.ntpo_thread_wait",
    "mcp__ntpo_direct__ntpo_thread_wait",
  ]) {
    expect(resolveNtpoMcpToolDefinition(name)?.summaryAction).toBe("thread-wait");
  }
});
