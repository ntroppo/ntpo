import { assert, describe, it } from "@effect/vitest";
import { EnvironmentId, ProviderInstanceId, ThreadId } from "@ntpo/contracts";
import {
  NTPO_CUA_MCP_ENV,
  NTPO_MCP_BEARER_ENV,
  NTPO_MCP_URL_ENV,
  NTPO_PI_RUNTIME_MODE_ENV,
  NTPO_PI_MCP_EXTENSION_PATH_ENV,
  NTPO_SCREEN_CODE_SKILL_ENV,
  NTPO_SCREEN_CODE_SKILL_GATE_ENV,
} from "./mcpExtensionSource.ts";
import {
  buildPiRpcLaunch,
  materializePiNtpoMcpExtension,
  resolvePiLaunchArgs,
} from "./mcpInjection.ts";
import * as Effect from "effect/Effect";
import * as Deferred from "effect/Deferred";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { PI_NTPO_MCP_EXTENSION_SOURCE } from "./mcpExtensionSource.ts";

const threadId = ThreadId.make("thread-pi-t3-mcp");

const mcpSession = {
  environmentId: EnvironmentId.make("environment-pi-t3-mcp"),
  threadId,
  providerSessionId: "mcp-session-pi",
  providerInstanceId: ProviderInstanceId.make("pi"),
  endpoint: "http://127.0.0.1:43123/mcp",
  authorizationHeader: "Bearer secret-pi-token",
  browserToolsAvailable: true,
};

describe("pi NTPO MCP injection", () => {
  it.each([undefined, false, true])(
    "passes only attached browser availability to the extension, browser=%s",
    (browserToolsAvailable) => {
      const launch = buildPiRpcLaunch({
        launchArgs: [],
        environment: { NTPO_BROWSER_TOOLS: "on" },
        mcpSession:
          browserToolsAvailable === undefined
            ? undefined
            : { ...mcpSession, browserToolsAvailable },
        extensionPath: "/tmp/pi-ntpo-mcp-extension.ts",
      });
      assert.equal(
        launch.env.NTPO_BROWSER_TOOLS,
        browserToolsAvailable === undefined ? undefined : browserToolsAvailable ? "on" : "off",
      );
    },
  );

  it("passes the attached screen guide and turn gate into Pi's extension", () => {
    const launch = buildPiRpcLaunch({
      launchArgs: [],
      environment: { [NTPO_SCREEN_CODE_SKILL_ENV]: "on" },
      mcpSession: { ...mcpSession, builtInSkills: ["screen-code"] },
      extensionPath: "/tmp/pi-ntpo-mcp-extension.ts",
      screenSkillGatePath: "/tmp/ntpo-pi-screen-guide",
    });
    assert.equal(launch.env[NTPO_SCREEN_CODE_SKILL_ENV], "on");
    assert.equal(launch.env[NTPO_SCREEN_CODE_SKILL_GATE_ENV], "/tmp/ntpo-pi-screen-guide");
    const off = buildPiRpcLaunch({
      launchArgs: [],
      environment: { [NTPO_SCREEN_CODE_SKILL_ENV]: "on" },
      mcpSession: undefined,
      extensionPath: "/tmp/pi-ntpo-mcp-extension.ts",
    });
    assert.isUndefined(off.env[NTPO_SCREEN_CODE_SKILL_ENV]);
  });
  it("hands the session's Cua Driver to NTPO's extension only, never from the parent", () => {
    const cuaDriver = {
      command: "/resources/cua-driver",
      args: ["mcp"],
      environment: [{ name: "CUA_DRIVER_RS_TELEMETRY_ENABLED", value: "false" }],
    };
    const inherited = { [NTPO_CUA_MCP_ENV]: '{"command":"/stale/cua-driver","args":[]}' };
    const launch = (input: { readonly attached: boolean; readonly extension: boolean }) =>
      buildPiRpcLaunch({
        launchArgs: [],
        environment: inherited,
        mcpSession: input.attached ? { ...mcpSession, cuaDriver } : mcpSession,
        extensionPath: input.extension ? "/tmp/cache/pi-ntpo-mcp-extension.ts" : undefined,
      }).env[NTPO_CUA_MCP_ENV];
    assert.deepEqual(JSON.parse(launch({ attached: true, extension: true }) ?? "null"), {
      command: "/resources/cua-driver",
      args: ["mcp"],
      env: { CUA_DRIVER_RS_TELEMETRY_ENABLED: "false" },
    });
    assert.isUndefined(launch({ attached: false, extension: true }));
    assert.isUndefined(launch({ attached: true, extension: false }));
  });

  it("always adds the permission bridge and configures MCP when available", () => {
    const resolvedArgs = resolvePiLaunchArgs(
      "--extension=/home/user/.pi/agent/extensions/demo.ts --session-dir=/tmp/pi-sessions --provider=anthropic --model=claude-sonnet --tools='' --name=-review --extension-flag=kept",
    );
    assert.isTrue(resolvedArgs.ok);
    if (!resolvedArgs.ok) return;
    const launch = buildPiRpcLaunch({
      launchArgs: resolvedArgs.args,
      environment: { PATH: "/usr/bin" },
      mcpSession,
      extensionPath: "/tmp/cache/pi-ntpo-mcp-extension.ts",
      runtimeMode: "approval-required",
    });
    assert.deepEqual(launch.args, [
      "--mode",
      "rpc",
      "--extension",
      "/home/user/.pi/agent/extensions/demo.ts",
      "--session-dir",
      "/tmp/pi-sessions",
      "--provider",
      "anthropic",
      "--model",
      "claude-sonnet",
      "--tools",
      "",
      "--name",
      "-review",
      "--extension-flag=kept",
      "--extension",
      "/tmp/cache/pi-ntpo-mcp-extension.ts",
    ]);
    assert.notInclude(launch.args, "--no-extensions");
    assert.equal(launch.env.NTPO_ACP_MCP_ENDPOINT, mcpSession.endpoint);
    assert.equal(launch.env.NTPO_ACP_MCP_AUTHORIZATION, mcpSession.authorizationHeader);
    assert.equal(launch.env[NTPO_MCP_URL_ENV], "http://127.0.0.1:43123/mcp");
    assert.equal(launch.env[NTPO_MCP_BEARER_ENV], "secret-pi-token");
    assert.equal(launch.env[NTPO_PI_RUNTIME_MODE_ENV], "approval-required");
    assert.equal(launch.env[NTPO_PI_MCP_EXTENSION_PATH_ENV], "/tmp/cache/pi-ntpo-mcp-extension.ts");
    assert.isUndefined(launch.env.T3_MCP_URL);
    assert.isUndefined(launch.env.T3_MCP_BEARER_TOKEN);
    assert.isUndefined(launch.env.T3_PI_MCP_EXTENSION_PATH);
    assert.isUndefined(launch.env.T3_PI_RUNTIME_MODE);

    const permissionOnly = buildPiRpcLaunch({
      launchArgs: [],
      environment: {
        [NTPO_MCP_URL_ENV]: "http://127.0.0.1:9999/stale",
        [NTPO_MCP_BEARER_ENV]: "stale-token",
        [NTPO_PI_MCP_EXTENSION_PATH_ENV]: "/stale/extension.ts",
      },
      mcpSession: undefined,
      extensionPath: "/tmp/cache/pi-ntpo-mcp-extension.ts",
      runtimeMode: "auto-accept-edits",
    });
    assert.deepEqual(permissionOnly.args, [
      "--mode",
      "rpc",
      "--extension",
      "/tmp/cache/pi-ntpo-mcp-extension.ts",
    ]);
    assert.isFalse(permissionOnly.hasNtpoMcp);
    assert.isUndefined(permissionOnly.env[NTPO_MCP_URL_ENV]);
    assert.isUndefined(permissionOnly.env[NTPO_MCP_BEARER_ENV]);
    assert.equal(permissionOnly.env[NTPO_PI_RUNTIME_MODE_ENV], "auto-accept-edits");
    assert.equal(
      permissionOnly.env[NTPO_PI_MCP_EXTENSION_PATH_ENV],
      "/tmp/cache/pi-ntpo-mcp-extension.ts",
    );
  });

  it("forces tools and user extensions off for unattended text generation", () => {
    const launch = buildPiRpcLaunch({
      launchArgs: [
        "--tools",
        "read,write",
        "--extension",
        "/home/user/.pi/agent/extensions/demo.ts",
        "--extension=./second.ts",
        "--provider",
        "anthropic",
      ],
      environment: {},
      mcpSession,
      extensionPath: "/tmp/cache/pi-ntpo-mcp-extension.ts",
      sessionPath: "/fake/persisted.jsonl",
      ephemeral: true,
      shortLived: true,
      disableExtensions: true,
      disableTools: true,
    });
    assert.deepEqual(launch.args, [
      "--mode",
      "rpc",
      "--no-session",
      "--provider",
      "anthropic",
      "--offline",
      "--no-extensions",
      "--no-tools",
    ]);
    assert.isFalse(launch.hasNtpoMcp);
    assert.deepInclude(resolvePiLaunchArgs("--mode text"), {
      ok: false,
      message: "Pi launch argument '--mode' is controlled by NTPO and cannot be overridden.",
    });
    assert.deepInclude(resolvePiLaunchArgs("--session old.jsonl"), { ok: false });
    assert.deepInclude(resolvePiLaunchArgs("prompt pi immediately"), { ok: false });
    assert.deepInclude(resolvePiLaunchArgs("--plan @instructions.md"), { ok: false });
  });

  it("rejects --provider without --model, which Pi 1.0 refuses at startup", () => {
    const rejection = {
      ok: false,
      message: "Pi launch argument '--provider' requires '--model'.",
    };
    assert.deepInclude(resolvePiLaunchArgs("--provider openrouter"), rejection);
    assert.deepInclude(resolvePiLaunchArgs("--provider=openrouter --models gpt-6"), rejection);
    assert.isTrue(resolvePiLaunchArgs("--provider openrouter --model=deepseek/v4").ok);
    assert.isTrue(resolvePiLaunchArgs("--model deepseek/v4").ok);
  });
});

it.live("keeps the previous extension readable until its replacement is complete", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const directory = yield* fs.makeTempDirectoryScoped();
    const dest = yield* materializePiNtpoMcpExtension(directory);
    yield* fs.writeFileString(dest, "previous extension");
    const started = yield* Deferred.make<void>();
    const resume = yield* Deferred.make<void>();
    const writer = yield* Effect.forkChild(
      materializePiNtpoMcpExtension(directory).pipe(
        Effect.provideService(FileSystem.FileSystem, {
          ...fs,
          writeFileString: (path, data, options) =>
            Effect.gen(function* () {
              yield* fs.writeFileString(path, "", options);
              yield* Deferred.succeed(started, undefined);
              yield* Deferred.await(resume);
              yield* fs.writeFileString(path, data, options);
            }),
        }),
      ),
    );
    yield* Deferred.await(started);
    const duringWrite = yield* fs.readFileString(dest);
    yield* Deferred.succeed(resume, undefined);
    yield* Fiber.join(writer);
    assert.strictEqual(duringWrite, "previous extension");
    assert.strictEqual(yield* fs.readFileString(dest), PI_NTPO_MCP_EXTENSION_SOURCE);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
