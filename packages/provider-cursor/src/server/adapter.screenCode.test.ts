import { assert, it } from "@effect/vitest";
import { EnvironmentId, ProviderInstanceId, ThreadId } from "@ntpo/contracts";
import * as McpProviderSession from "@ntpo/provider-core/server/mcpSession";
import { buildRuntimeInstructions } from "@ntpo/provider-core/server/runtimeInstructions";

import { ntpoOrchestrationPromptForFirstRun } from "@ntpo/provider-core/server/orchestrationInstructions";

import { cursorMcpServers, makeCursorAgentOptions } from "./adapter.ts";

it("gives Cursor the NTPO MCP server and ntpo_screen_run guide for an attached turn", () => {
  const threadId = ThreadId.make("thread-screen");
  const config = {
    environmentId: EnvironmentId.make("env-screen"),
    threadId,
    providerSessionId: "session-screen",
    providerInstanceId: ProviderInstanceId.make("cursor"),
    endpoint: "http://127.0.0.1:43123/mcp",
    authorizationHeader: "Bearer test",
    browserToolsAvailable: true,
    builtInSkills: ["screen-code"] as const,
  };
  const options = makeCursorAgentOptions({
    modelSelection: { instanceId: config.providerInstanceId, model: "composer-2.5" },
    runtimePolicy: { runtimeMode: "full-access", interactionMode: "default", cwd: "/workspace" },
    threadId,
    mcpSession: config,
    platform: "linux",
  });
  assert.deepEqual(options.mcpServers, cursorMcpServers(config));
  assert.include(
    buildRuntimeInstructions({
      harness: "Cursor",
      screenCode: McpProviderSession.carriesScreenCodeSkill(config),
      screenCodeCompact: true,
    }),
    "ntpo_screen_run",
  );
});

it.each([false, true])("gates browser routing in the first prompt, browser=%s", (browser) => {
  const first = ntpoOrchestrationPromptForFirstRun({
    prompt: "Read the page",
    runOrdinal: 1,
    hasNtpoMcp: true,
    browser,
  });
  assert.equal(first.includes("## NTPO browser"), browser);
  assert.equal(
    ntpoOrchestrationPromptForFirstRun({
      prompt: "Continue",
      runOrdinal: 2,
      hasNtpoMcp: true,
      browser,
    }),
    "Continue",
  );
  assert.notInclude(
    ntpoOrchestrationPromptForFirstRun({
      prompt: "Read",
      runOrdinal: 1,
      hasNtpoMcp: false,
      browser,
    }),
    "## NTPO browser",
  );
});
