import type { CuaDriverMcpConfiguration, ThreadId } from "@ntpo/contracts";
import { isNtpoBotSessionThreadId } from "@ntpo/contracts";
import * as McpProviderSession from "@ntpo/provider-core/server/mcpSession";
import type * as ProviderAdapter from "@ntpo/provider-core/server/ProviderAdapter";
import type * as Schema from "effect/Schema";
import { codexNativeSubagentConfig } from "./CodexNativeSubagentConfig.ts";
import { codexThreadMcpEnvironment } from "./CodexThreadEnvironment.ts";
import { codexManagedCuaDriver } from "./CodexTurnSkills.ts";
import { codexNtpoServerConfig } from "./ntpoCodexMcpServers.ts";
import { ntpoMemoryToolsWithout } from "./ntpoMcpToolNames.ts";

/**
 * Codex waits this long for MCP servers before the first model request and
 *   leaves out any server still starting (default 1 s, too short for cold
 *   `npx`/`uvx` servers).
 */
export const CODEX_THREAD_CONFIG = {
  ...codexThreadMcpEnvironment(undefined),
  "tools.update_plan.enabled": true,
  mcp_optional_startup_grace_ms: 10_000,
  // Codex applies concurrent summaries only to its built-in provider and sends whole sections.
  "features.concurrent_reasoning_summaries": true,
} as const;

// Keep Codex MCP calls longer than ntpo's hour-long wait tools.
const CODEX_NTPO_MCP_TOOL_TIMEOUT_SEC = 65 * 60;

export function codexThreadRuntimeParams(input: {
  readonly mcpSession: McpProviderSession.McpProviderSessionConfig | undefined;
  readonly threadId?: ThreadId;
  readonly stdioEnvironment?: Readonly<Record<string, string>>;
  readonly modelSelection?: { readonly model: string };
  readonly runtimePolicy?: ProviderAdapter.ProviderAdapterV2RuntimePolicy;
  readonly reasoningEffort?: string | undefined;
  /** From `initialize`; unknown omits the subagent keys older Codex rejects. */
  readonly codexVersion?: string | undefined;
  /** The user's Codex config already defines `cua-driver`; theirs wins unless overridden. */
  readonly userCuaDriver?: boolean;
  /** A managed driver an earlier config attached to this live thread; disabled when dropped. */
  readonly previousCuaDriver?: CuaDriverMcpConfiguration | undefined;
}): {
  readonly cwd?: string;
  readonly model?: string;
  readonly config: Readonly<Record<string, Schema.Json>>;
} {
  const { mcpSession } = input;
  const memory = McpProviderSession.memoryToolAvailability(mcpSession);
  const disabledMemoryTools = ntpoMemoryToolsWithout(memory);
  const cuaDriver = codexManagedCuaDriver(mcpSession, input.userCuaDriver === true);
  // Disable the entire dotted cua-driver entry for unattended work without a lease.
  const cuaServer =
    cuaDriver !== undefined
      ? McpProviderSession.cuaCodexMcpServer(cuaDriver)
      : input.previousCuaDriver !== undefined
        ? { ...McpProviderSession.cuaCodexMcpServer(input.previousCuaDriver), enabled: false }
        : mcpSession?.cuaDriverBlocked === true
          ? {
              command: McpProviderSession.BLOCKED_CUA_STDIO_SERVER.command,
              args: [...McpProviderSession.BLOCKED_CUA_STDIO_SERVER.args],
              env: { ...McpProviderSession.BLOCKED_CUA_STDIO_SERVER.env },
              enabled: false,
            }
          : undefined;
  return {
    ...(input.runtimePolicy?.cwd == null ? {} : { cwd: input.runtimePolicy.cwd }),
    ...(input.modelSelection === undefined ? {} : { model: input.modelSelection.model }),
    config: {
      ...CODEX_THREAD_CONFIG,
      ...(input.reasoningEffort === undefined
        ? {}
        : { model_reasoning_effort: input.reasoningEffort }),
      ...(isNtpoBotSessionThreadId(input.threadId ?? mcpSession?.threadId ?? "")
        ? // The owner's hooks would steer a bot turn into running their own tools. Only this
          // Codex session drops them: threads it launches, Claude sessions and text already in a
          // session keep theirs, which the personal data rule in the brief covers.
          { "features.default_mode_request_user_input": false, "features.hooks": false }
        : {}),
      ...codexThreadMcpEnvironment(mcpSession),
      ...(input.threadId === undefined
        ? {}
        : {
            "shell_environment_policy.set.NTPO_THREAD_ID": input.threadId,
          }),
      ...input.stdioEnvironment,
      ...codexNtpoServerConfig(mcpSession?.ntpoMcpServers, input.threadId),
      ...codexNativeSubagentConfig(mcpSession?.nativeSubagentLimit, input.codexVersion).config,
      ...(mcpSession === undefined
        ? {}
        : {
            // Override only ntpo's server so launch-argument MCP servers survive.
            "mcp_servers.ntpo": {
              url: mcpSession.endpoint,
              disabled_tools: [...disabledMemoryTools, "ntpo_thread_wait", "ntpo_task_create"],
              tool_timeout_sec: CODEX_NTPO_MCP_TOOL_TIMEOUT_SEC,
              http_headers: {
                Authorization: mcpSession.authorizationHeader,
              },
            },
            "mcp_servers.ntpo-direct": {
              url: mcpSession.endpoint,
              tool_timeout_sec: CODEX_NTPO_MCP_TOOL_TIMEOUT_SEC,
              http_headers: { Authorization: mcpSession.authorizationHeader },
              enabled_tools: ["ntpo_thread_wait", "ntpo_task_create"],
              omit_tools_from: ["code_mode", "deferred"],
            },
            // A dotted override replaces only this cua-driver server.
            ...(cuaServer === undefined
              ? {}
              : { [`mcp_servers.${McpProviderSession.CUA_MCP_SERVER_NAME}`]: cuaServer }),
          }),
    },
  };
}
