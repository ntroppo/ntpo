import { describe, expect, it } from "@effect/vitest";
import { agentSurfaceRegistry } from "@ntpo/contracts/agentSurface";
import { listedToolName } from "@ntpo/contracts/agentSurface/resolve";

import {
  CLAUDE_READ_ONLY_NTPO_MCP_ALLOWED_TOOLS,
  claudeNtpoToolDecision,
} from "./ntpoMcpToolNames.ts";

const NTPO_CALL = "mcp__ntpo__ntpo_call";
const grants = {
  none: { read: false, write: false, source: false },
  read: { read: true, write: false, source: false },
  source: { read: true, write: false, source: true },
  write: { read: true, write: true, source: false },
} as const;

const decide = (
  tool: string,
  readOnlySandbox: boolean,
  memory: (typeof grants)[keyof typeof grants] | undefined = undefined,
) => {
  const direct = claudeNtpoToolDecision({
    toolName: `mcp__ntpo__${tool}`,
    toolInput: {},
    readOnlySandbox,
    memory,
  });
  const called = claudeNtpoToolDecision({
    toolName: NTPO_CALL,
    toolInput: { path: tool, args: {} },
    readOnlySandbox,
    memory,
  });
  return { direct, called };
};

describe("Claude approval of NTPO tools", () => {
  it("lets a read-only thread search NTPO without asking", () => {
    expect(CLAUDE_READ_ONLY_NTPO_MCP_ALLOWED_TOOLS).toContain("mcp__ntpo__ntpo_describe");
  });

  it("runs a read through ntpo_call in a read-only thread without asking, by any of its names (#967)", () => {
    for (const path of ["thread.list", "ntpo_thread_list", "ntpo_project_read"])
      expect(
        claudeNtpoToolDecision({
          toolName: NTPO_CALL,
          toolInput: { path, args: {} },
          readOnlySandbox: true,
          memory: undefined,
        }),
        path,
      ).toBe("allow");
  });

  it("asks a person before a write through ntpo_call, as before the same direct write", () => {
    for (const tool of ["ntpo_thread_send", "ntpo_task_create", "ntpo_project_delete"])
      for (const readOnlySandbox of [true, false])
        expect(decide(tool, readOnlySandbox).called, tool).toBe("ask");
  });

  it("runs ntpo_background_wait without asking, directly or through ntpo_call, in any sandbox", () => {
    for (const readOnlySandbox of [true, false]) {
      expect(decide("ntpo_background_wait", readOnlySandbox)).toEqual({
        direct: "allow",
        called: "allow",
      });
      expect(decide("background.wait", readOnlySandbox).called).toBe("allow");
    }
  });

  it("still asks in Plan mode before every other NTPO tool, directly or through ntpo_call", () => {
    const memory = { read: true, write: true, source: true };
    for (const entry of Object.values(agentSurfaceRegistry)) {
      const tool = listedToolName(entry);
      if (tool === "ntpo_background_wait" || tool === "ntpo_message_show") continue;
      for (const [toolName, toolInput] of [
        [`mcp__ntpo__${tool}`, {}],
        [NTPO_CALL, { path: tool, args: {} }],
      ] as const)
        expect(
          claudeNtpoToolDecision({ toolName, toolInput, readOnlySandbox: false, memory }),
          `${tool} as ${toolName}`,
        ).toBe("ask");
    }
  });

  // The callback judges the path only; the server decodes args against the wait's own schema.
  it("waves a ntpo_call through only when every name it carries is the background wait", () => {
    const decision = (toolInput: object) =>
      claudeNtpoToolDecision({
        toolName: NTPO_CALL,
        toolInput,
        readOnlySandbox: false,
        memory: undefined,
      });
    expect(decision({ path: "background.wait", args: { taskIds: ["t"], extra: true } })).toBe(
      "allow",
    );
    expect(decision({ path: "background.wait", name: "ntpo_background_wait" })).toBe("allow");
    expect(decision({ path: "background.wait", name: "thread.send" })).toBe("ask");
    expect(decision({ path: "background.wait", tool: "ntpo_task_create" })).toBe("ask");
  });

  it("judges a ntpo_call spelled as MCP's {name, arguments}, or tool and input, as {path, args}", () => {
    const decision = (toolInput: object) =>
      claudeNtpoToolDecision({
        toolName: NTPO_CALL,
        toolInput,
        readOnlySandbox: true,
        memory: undefined,
      });
    for (const [path, expected] of [
      ["thread.list", "allow"],
      ["ntpo_thread_send", "ask"],
    ] as const) {
      expect(decision({ path, args: {} }), path).toBe(expected);
      expect(decision({ name: path, arguments: {} }), path).toBe(expected);
      expect(decision({ tool: path, input: {} }), path).toBe(expected);
    }
    expect(decision({ resource: "thread", verb: "list" })).toBe("allow");
  });

  it("asks for a ntpo_call it cannot resolve to a tool", () => {
    for (const toolInput of [
      { path: "thread.teleport" },
      { path: "ntpo_call" },
      {},
      null,
      // Fields that disagree about the target name none; the server refuses the call.
      { path: "thread.list", name: "thread.send" },
    ])
      expect(
        claudeNtpoToolDecision({
          toolName: NTPO_CALL,
          toolInput,
          readOnlySandbox: true,
          memory: grants.write,
        }),
        JSON.stringify(toolInput),
      ).toBe("ask");
  });

  it("holds a memory tool to this credential's grants, directly or through ntpo_call", () => {
    const cases = [
      ["ntpo_memory_recall", true, grants.none, "deny"],
      ["ntpo_memory_recall", true, grants.read, "allow"],
      ["ntpo_memory_search", true, grants.none, "deny"],
      ["ntpo_memory_search", true, grants.read, "allow"],
      ["ntpo_memory_search", false, grants.read, "ask"],
      ["ntpo_memory_source_read", true, grants.read, "deny"],
      ["ntpo_memory_source_read", true, grants.source, "allow"],
      ["ntpo_memory_upsert", false, grants.read, "deny"],
      ["ntpo_memory_upsert", true, grants.write, "deny"],
      ["ntpo_memory_upsert", false, grants.write, "ask"],
    ] as const;
    for (const [tool, readOnlySandbox, memory, expected] of cases) {
      const { direct, called } = decide(tool, readOnlySandbox, memory);
      expect(direct, `${tool} ${readOnlySandbox}`).toBe(expected);
      expect(called, `${tool} ${readOnlySandbox} through ntpo_call`).toBe(expected);
    }
  });
});

it("allows Claude to show a message throughout Plan mode and in a read-only sandbox", () => {
  for (const readOnlySandbox of [true, false]) {
    expect(decide("ntpo_message_show", readOnlySandbox)).toEqual({
      direct: "allow",
      called: "allow",
    });
    expect(
      claudeNtpoToolDecision({
        toolName: NTPO_CALL,
        toolInput: { path: "message.show", args: { message: "Draft" } },
        readOnlySandbox,
        memory: undefined,
      }),
    ).toBe("allow");
  }
});
