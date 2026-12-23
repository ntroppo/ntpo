import { agentSurfaceRegistry, type AgentSurfacePath } from "@ntpo/contracts/agentSurface";
import { ntpoCallTarget } from "@ntpo/contracts/agentSurface/callArguments";
import { listedToolName, resolveAgentSurfaceEntry } from "@ntpo/contracts/agentSurface/resolve";
import type { MemoryToolAvailability } from "@ntpo/provider-core/server/mcpSession";

/** The names /mcp lists, which is what provider configs must name to allow or disable a tool. */
const listed = (path: AgentSurfacePath) => listedToolName(agentSurfaceRegistry[path]);

const NTPO_MEMORY_READ_TOOL_NAMES: ReadonlyArray<string> = (
  [
    "memory.list",
    "memory.search",
    "memory.recall",
    "memory.read",
    "memory.history",
    "memory.sync_status",
  ] as const
).map(listed);
const NTPO_MEMORY_SOURCE_TOOL_NAME = listed("memory.source_read");
const NTPO_MEMORY_WRITE_TOOL_NAMES: ReadonlyArray<string> = (
  ["memory.remember", "memory.upsert", "memory.forget", "memory.revert_resolution"] as const
).map(listed);

/** The memory tools a session without these grants must not offer, by their listed names. */
export const ntpoMemoryToolsWithout = (memory: {
  readonly read: boolean;
  readonly source: boolean;
  readonly write: boolean;
}): ReadonlyArray<string> => [
  ...(!memory.read ? NTPO_MEMORY_READ_TOOL_NAMES : []),
  ...(!memory.source ? [NTPO_MEMORY_SOURCE_TOOL_NAME] : []),
  ...(!memory.write ? NTPO_MEMORY_WRITE_TOOL_NAMES : []),
];

const CLAUDE_NTPO_TOOL_PREFIX = "mcp__ntpo__";
const claude = (name: string) => `${CLAUDE_NTPO_TOOL_PREFIX}${name}`;

/** The name Claude Code calls a ntpo tool by, given any of its names: the server, then the listed name. */
export const claudeNtpoToolName = (name: string) => {
  const entry = resolveAgentSurfaceEntry(name);
  return claude(entry === undefined ? name : listedToolName(entry));
};

/** A Claude allowedTools entry with any ntpo tool it names by its listed name; others unchanged. */
export const claudeAllowedToolName = (tool: string) =>
  tool.startsWith(CLAUDE_NTPO_TOOL_PREFIX)
    ? claudeNtpoToolName(tool.slice(CLAUDE_NTPO_TOOL_PREFIX.length))
    : tool;

// Automatic approval policy is separate from Tool.Readonly metadata.
// Preserve html_render preapproval; reading another thread still requires approval.
export const CLAUDE_READ_ONLY_NTPO_MCP_ALLOWED_TOOLS: ReadonlyArray<string> = (
  [
    "provider.list",
    "schedule.list",
    "thread.list",
    "thread.wait",
    "thread.status",
    "thread.watch_list",
    "pending_request.list",
    "pending_request.read",
    "thread.configuration_read",
    "thread.transfers",
    "worktree.status",
    "worktree.list",
    "worktree.inventory",
    "project.list",
    "project.read",
    "thread.search",
    "environment.read",
    "host.status",
    "provider.diagnose",
    "queue.list",
    "queue.read",
    "review_findings.export",
    "html.preview",
    "html.render",
    "surface.describe",
  ] as const
).map((path) => claude(listed(path)));

const CLAUDE_NTPO_CALL = claude(listed("surface.call"));
// It only marks the caller's own tasks as awaited; Claude Plan mode asks before any other write.
const CLAUDE_BACKGROUND_WAIT = claude(listed("background.wait"));
const CLAUDE_MESSAGE_SHOW = claude(listed("message.show"));

const claudeNtpoCallTarget = (toolName: string, toolInput: unknown): string => {
  if (toolName !== CLAUDE_NTPO_CALL) return toolName;
  const { path } = ntpoCallTarget(toolInput);
  const entry = typeof path === "string" ? resolveAgentSurfaceEntry(path) : undefined;
  return entry === undefined || entry.resource === "surface"
    ? toolName
    : claude(listedToolName(entry));
};

export const CLAUDE_MEMORY_SOURCE_TOOL = claude(NTPO_MEMORY_SOURCE_TOOL_NAME);
export const CLAUDE_MEMORY_READ_TOOLS: ReadonlyArray<string> = [
  ...NTPO_MEMORY_READ_TOOL_NAMES.map(claude),
  CLAUDE_MEMORY_SOURCE_TOOL,
];
export const CLAUDE_MEMORY_WRITE_TOOLS: ReadonlyArray<string> =
  NTPO_MEMORY_WRITE_TOOL_NAMES.map(claude);

/**
 * The listed Claude name of the ntpo memory tool a call names, by its listed or shipped name, or
 * undefined for any other tool. Memory grants are checked per call, so both names must reach the
 * same check.
 */
export const claudeNtpoMemoryTool = (toolName: string): string | undefined => {
  if (!toolName.startsWith(CLAUDE_NTPO_TOOL_PREFIX)) return undefined;
  const entry = resolveAgentSurfaceEntry(toolName.slice(CLAUDE_NTPO_TOOL_PREFIX.length));
  return entry?.resource === "memory" ? claude(listedToolName(entry)) : undefined;
};

export const claudeNtpoCallMemoryTool = (toolName: string, toolInput: unknown) =>
  claudeNtpoMemoryTool(claudeNtpoCallTarget(toolName, toolInput));

export const claudeNtpoToolDecision = (input: {
  readonly toolName: string;
  readonly toolInput: unknown;
  readonly readOnlySandbox: boolean;
  readonly memory: MemoryToolAvailability | undefined;
}): "allow" | "deny" | "ask" => {
  const target = claudeNtpoCallTarget(input.toolName, input.toolInput);
  const memoryTool = claudeNtpoMemoryTool(target);
  if (memoryTool !== undefined) {
    const { read, write, source } = input.memory ?? { read: false, write: false, source: false };
    const writes = CLAUDE_MEMORY_WRITE_TOOLS.includes(memoryTool);
    if (
      !read ||
      (writes && (!write || input.readOnlySandbox)) ||
      (memoryTool === CLAUDE_MEMORY_SOURCE_TOOL && !source)
    )
      return "deny";
  }
  if (target === CLAUDE_BACKGROUND_WAIT || target === CLAUDE_MESSAGE_SHOW) return "allow";
  if (!input.readOnlySandbox) return "ask";
  const preapprovedRead =
    (memoryTool !== undefined && CLAUDE_MEMORY_READ_TOOLS.includes(memoryTool)) ||
    (target !== input.toolName && CLAUDE_READ_ONLY_NTPO_MCP_ALLOWED_TOOLS.includes(target));
  return preapprovedRead ? "allow" : "ask";
};
