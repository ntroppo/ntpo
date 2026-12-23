import { describe, expect, it } from "vite-plus/test";
import { EnvironmentId, ProviderInstanceId, ThreadId } from "@ntpo/contracts";
import { mergeThreadEnvironment } from "@ntpo/provider-core/server/mcpSession";

import { ntpoAcpPromptWithInstructions } from "@ntpo/provider-core/server/orchestrationInstructions";
import { acpInstructionState } from "./screenInstructions.ts";
import { acpMcpContext } from "./mcpContext.ts";
import { buildRuntimeInstructions } from "@ntpo/provider-core/server/runtimeInstructions";

describe("ACP NTPO MCP context", () => {
  it("passes the optional Windows launcher only to a connected session", () => {
    const session = {
      environmentId: EnvironmentId.make("env"),
      threadId: ThreadId.make("thread"),
      providerSessionId: "session",
      providerInstanceId: ProviderInstanceId.make("acp"),
      endpoint: "http://localhost/mcp",
      authorizationHeader: "fixture",
      browserToolsAvailable: false,
    };
    const self = { command: "node", entrypoint: undefined };
    expect(
      acpMcpContext(session, self, false, "C:\\state\\ntpo.cmd").processEnvironment
        ?.NTPO_ACP_MCP_CALL,
    ).toBe("C:\\state\\ntpo.cmd");
    expect(acpMcpContext(session, self).processEnvironment?.NTPO_ACP_MCP_CALL).toBeUndefined();
    const prompt = ntpoAcpPromptWithInstructions({
      prompt: "test",
      state: { interactionMode: "default", hasNtpoMcp: true },
    });
    expect(prompt).toContain("'{}' | & $env:NTPO_ACP_MCP_CALL <path> -");
  });
  it("Grok and Antigravity receive the attached screen guide with both MCP transports", () => {
    const context = acpMcpContext(
      {
        environmentId: EnvironmentId.make("environment-one"),
        threadId: ThreadId.make("thread-one"),
        providerSessionId: "session-one",
        providerInstanceId: ProviderInstanceId.make("acp"),
        endpoint: "http://127.0.0.1:43123/mcp",
        authorizationHeader: "Bearer test-token",
        browserToolsAvailable: true,
        builtInSkills: ["screen-code"],
      },
      { command: "/ntpo/node", entrypoint: undefined },
    );
    expect(context.screenCodeSkill).toBe(true);
    expect(context.computerUseSkill).toBe(false);
    expect(context.servers.some((server) => server.name === "ntpo")).toBe(true);
    expect(context.acpServers.some((server) => server.name === "ntpo")).toBe(true);
    expect(
      buildRuntimeInstructions({
        harness: "ACP",
        screenCode: context.screenCodeSkill,
        screenCodeCompact: true,
      }),
    ).toContain("ntpo_screen_run");
  });

  it("adds authenticated HTTP as a negotiated alternative only for the opted-in agent", () => {
    const self = { command: "/ntpo/node", entrypoint: undefined };
    const session = {
      environmentId: EnvironmentId.make("environment-one"),
      threadId: ThreadId.make("thread-one"),
      providerSessionId: "session-one",
      providerInstanceId: ProviderInstanceId.make("acp"),
      endpoint: "http://127.0.0.1:43123/mcp",
      authorizationHeader: "Bearer fixture",
      browserToolsAvailable: false,
    };
    expect(acpMcpContext(session, self, true).httpServers).toEqual([
      {
        type: "http",
        name: "ntpo",
        url: session.endpoint,
        headers: [{ name: "Authorization", value: "Bearer fixture" }],
      },
    ]);
    expect(acpMcpContext(session, self).httpServers).toBeUndefined();
    expect(acpMcpContext(undefined, self, true).httpServers).toBeUndefined();
  });

  it("routes BROWSER to NTPO's opener only where the agent's own environment has none", () => {
    const opener = "/tmp/ntpo-threads-fixture/ntpo-browser";
    const { processEnvironment } = acpMcpContext(
      {
        environmentId: EnvironmentId.make("environment-one"),
        threadId: ThreadId.make("thread-one"),
        providerSessionId: "session-one",
        providerInstanceId: ProviderInstanceId.make("acp"),
        endpoint: "http://127.0.0.1:43123/mcp",
        authorizationHeader: "Bearer test-token",
        browserToolsAvailable: true,
        urlOpener: opener,
      },
      { command: "/ntpo/node", entrypoint: undefined },
    );
    // A registry distribution's or the user's BROWSER, even an empty one, is kept.
    for (const chosen of ["firefox", ""])
      expect(mergeThreadEnvironment({ BROWSER: chosen }, processEnvironment).BROWSER).toBe(chosen);
    const merged = mergeThreadEnvironment({ PATH: "/usr/bin" }, processEnvironment);
    expect(merged.BROWSER).toBe(opener);
    expect(merged.NTPO_ACP_MCP_AUTHORIZATION).toBe("Bearer test-token");
    expect(merged.NTPO_THREAD_ID).toBe("thread-one");
    expect(merged.T3CODE_THREAD_ID).toBeUndefined();
  });
});

it.each([undefined, false, true])(
  "uses real browser availability for ACP instructions, browser=%s",
  (browserToolsAvailable) => {
    const session =
      browserToolsAvailable === undefined
        ? undefined
        : {
            environmentId: EnvironmentId.make("browser-environment"),
            threadId: ThreadId.make("browser-thread"),
            providerSessionId: "browser-session",
            providerInstanceId: ProviderInstanceId.make("acp"),
            endpoint: "http://fixture.invalid/mcp",
            authorizationHeader: "Bearer fixture",
            browserToolsAvailable,
          };
    const context = acpMcpContext(session, { command: "/ntpo/node", entrypoint: undefined });
    const state = acpInstructionState(
      {
        runtimePolicy: {
          runtimeMode: "full-access",
          interactionMode: "default",
          cwd: "/workspace",
        },
      },
      context,
    );
    const prompt = ntpoAcpPromptWithInstructions({ prompt: "Read the page", state });
    expect(prompt.includes("## NTPO browser")).toBe(browserToolsAvailable === true);
  },
);

it("adds stdio NTPO servers to both ACP lists and drops HTTP", () => {
  const context = acpMcpContext(
    {
      environmentId: EnvironmentId.make("fixture"),
      threadId: ThreadId.make("fixture"),
      providerSessionId: "fixture",
      providerInstanceId: ProviderInstanceId.make("acp"),
      endpoint: "http://localhost/mcp",
      authorizationHeader: "fixture",
      browserToolsAvailable: false,
      ntpoMcpServers: [
        {
          providerName: "local_ntpo",
          transport: "stdio",
          command: "tool",
          args: ["run"],
          env: { KEY: "value" },
        },
        {
          providerName: "remote_ntpo",
          transport: "http",
          url: "https://example.test",
          headers: {},
        },
      ],
    },
    { command: "/ntpo/node", entrypoint: undefined },
  );
  const expected = {
    name: "local_ntpo",
    command: "tool",
    args: ["run"],
    env: [{ name: "KEY", value: "value" }],
  };
  expect(context.servers).toContainEqual(expected);
  expect(context.acpServers).toContainEqual(expected);
  expect(
    [...context.servers, ...context.acpServers].some((server) => server.name === "remote_ntpo"),
  ).toBe(false);
});
