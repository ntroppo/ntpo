// @effect-diagnostics nodeBuiltinImport:off globalFetch:off - each harness's own MCP client is native fetch, and the ACP stdio bridge reads a native stream, as they do from an agent.
import { describe, expect, it } from "@effect/vitest";
import { EnvironmentId, ProviderInstanceId, ThreadId } from "@ntpo/contracts";
import { agentSurfaceRegistry } from "@ntpo/contracts/agentSurface";
import type { AgentToolListing } from "@ntpo/contracts/agentSurface/listing";
import { listedToolName } from "@ntpo/contracts/agentSurface/resolve";
import { acpMcpContext } from "@ntpo/provider-acp/server/mcpContext";
import { makeAcpMcpOverAcpBridge } from "@ntpo/provider-acp/server/mcpOverAcpBridge";
import type { McpProviderSessionConfig } from "@ntpo/provider-core/server/mcpSession";
import { cursorMcpServers } from "@ntpo/provider-cursor/testing";
import { ntpoRemoteMcpConfig } from "@ntpo/provider-opencode/testing";
import { buildPiRpcLaunch, loadMcpBridge } from "@ntpo/provider-pi/testing";
import * as Effect from "effect/Effect";
import * as NodeStream from "node:stream";

import { claudeMcpQueryOverrides } from "../orchestration-v2/Adapters/ClaudeAdapterV2.ts";
import { codexThreadRuntimeParams } from "../orchestration-v2/Adapters/CodexAdapterV2.ts";
import { buildCodexAdditionalContext } from "../provider/CodexDeveloperInstructions.ts";
import { runAcpMcpStdioBridge } from "./AcpMcpStdioBridge.ts";
import { type ListedTool, serveCatalogOverHttp } from "./agentSurface.testkit.ts";
import type { McpInvocationScope } from "./McpInvocationContext.ts";
import { layerTestLoopback } from "@ntpo/shared/testing/loopbackHttpServer";

const PROTOCOL = "2025-06-18";
/** Spelled out: it is Claude Code's wire key, so a renamed constant must not move it silently. */
const ALWAYS_LOAD = "anthropic/alwaysLoad";
const thread: McpInvocationScope = {
  environmentId: EnvironmentId.make("environment"),
  capabilities: new Set(["orchestration", "worktree", "pull-requests", "preview"] as const),
  issuedAt: 0,
  requestNamespace: "provider:thread",
  thread: {
    threadId: ThreadId.make("thread"),
    providerSessionId: "provider:thread",
    providerInstanceId: ProviderInstanceId.make("harness"),
  },
  client: undefined,
};
// The testkit authenticates "Bearer <caller>.token" as that caller.
const session = (endpoint: string): McpProviderSessionConfig => ({
  environmentId: thread.environmentId,
  threadId: ThreadId.make("thread"),
  providerSessionId: "provider:thread",
  providerInstanceId: ProviderInstanceId.make("harness"),
  endpoint,
  authorizationHeader: "Bearer thread.token",
  browserToolsAvailable: true,
});

const CORE = ["ntpo_call", "ntpo_describe"];
const threadTools = Object.values(agentSurfaceRegistry)
  .filter(
    (entry) =>
      entry.requires !== "client" &&
      entry.resource !== "device" &&
      entry.resource !== "workspace" &&
      entry.resource !== "terminal" &&
      !("listing" in entry && entry.listing === "prompt"),
  )
  .map(listedToolName);

/** The served tools a harness keeps, checked against the listing it was given. */
const expectOffered = (
  offered: ReadonlyArray<ListedTool>,
  listing: AgentToolListing,
  removedByAdapter: ReadonlyArray<string> = [],
) => {
  const names = offered.map((tool) => tool.name).toSorted();
  const marked = offered
    .filter((tool) => tool._meta?.[ALWAYS_LOAD] === true)
    .map((tool) => tool.name)
    .toSorted();
  expect(marked, listing).toEqual(CORE);
  expect(names, listing).toEqual(
    listing === "core"
      ? CORE
      : threadTools.filter((name) => !removedByAdapter.includes(name)).toSorted(),
  );
};

const rpcResult = (text: string, id: number): unknown => {
  const lines = text.split(/\r?\n/).filter((line) => line.startsWith("data:"));
  const messages = (lines.length > 0 ? lines.map((line) => line.slice(5)) : [text]).map(
    (line) => JSON.parse(line) as { readonly id?: unknown; readonly result?: unknown },
  );
  return messages.find((message) => message.id === id)?.result;
};

/**
 * Codex, Claude Code, OpenCode and Cursor bring their own streamable HTTP MCP clients; this is
 * what any of them sends with the URL and headers its adapter configured.
 */
const listOverHttp = (url: string, headers: Readonly<Record<string, string>>) =>
  Effect.promise(async () => {
    let sessionId: string | null = null;
    let id = 0;
    const rpc = async (method: string, params: object) => {
      const requestId = ++id;
      const response = await fetch(url, {
        method: "POST",
        headers: {
          ...headers,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...(sessionId === null
            ? {}
            : { "mcp-session-id": sessionId, "mcp-protocol-version": PROTOCOL }),
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: requestId, method, params }),
      });
      sessionId = response.headers.get("mcp-session-id") ?? sessionId;
      return rpcResult(await response.text(), requestId);
    };
    await rpc("initialize", {
      protocolVersion: PROTOCOL,
      capabilities: {},
      clientInfo: { name: "harness", version: "1" },
    });
    const tools: Array<ListedTool> = [];
    let cursor: unknown;
    do {
      const page = (await rpc("tools/list", cursor === undefined ? {} : { cursor })) as {
        readonly tools: ReadonlyArray<ListedTool>;
        readonly nextCursor?: unknown;
      };
      tools.push(...page.tools);
      cursor = page.nextCursor;
    } while (cursor !== undefined && cursor !== null);
    return tools;
  });

/** Serves /mcp under each listing, each on its own server, and hands the test its endpoint. */
const forEachListing = <R>(
  run: (endpoint: string, listing: AgentToolListing) => Effect.Effect<void, never, R>,
) =>
  Effect.forEach(
    ["core", "full"] as const,
    (listing) =>
      serveCatalogOverHttp({ thread }, listing).pipe(
        Effect.flatMap((http) => run(http.endpoint, listing)),
        Effect.scoped,
        Effect.provide(layerTestLoopback),
      ),
    { discard: true },
  );

describe("what each harness is offered from NTPO's /mcp", () => {
  it.effect("Codex: its ntpo server config, less the tools it disables", () =>
    forEachListing((endpoint, listing) =>
      Effect.gen(function* () {
        const config = codexThreadRuntimeParams({ mcpSession: session(endpoint) }).config;
        const ntpo = config["mcp_servers.ntpo"] as {
          readonly url: string;
          readonly http_headers: Readonly<Record<string, string>>;
          readonly disabled_tools: ReadonlyArray<string>;
        };
        const listed = yield* listOverHttp(ntpo.url, ntpo.http_headers);
        const offered = listed.filter((tool) => !ntpo.disabled_tools.includes(tool.name));
        expectOffered(offered, listing, ntpo.disabled_tools);
      }),
    ),
  );

  it.effect("Codex code mode: the turn context names every tool the core listing keeps", () =>
    forEachListing((endpoint, listing) =>
      Effect.gen(function* () {
        if (listing !== "core") return;
        const ntpo = codexThreadRuntimeParams({ mcpSession: session(endpoint) }).config[
          "mcp_servers.ntpo"
        ] as { readonly url: string; readonly http_headers: Readonly<Record<string, string>> };
        const offered = yield* listOverHttp(ntpo.url, ntpo.http_headers);
        // Code mode drops tool_search from exec (openai/codex#32101), so a nested tool the
        // context does not name is one the model cannot find.
        const context = Object.values(
          buildCodexAdditionalContext({ model: "gpt-5", reasoningEffort: "high" }),
        )
          .map((entry) => entry.value)
          .join("\n");
        for (const tool of offered) expect(context).toContain("tools.mcp__ntpo__" + tool.name);
      }),
    ),
  );

  it.effect("Claude: its http ntpo server, with the core tools preapproved", () =>
    forEachListing((endpoint, listing) =>
      Effect.gen(function* () {
        for (const readOnlySandbox of [false, true]) {
          const overrides = claudeMcpQueryOverrides({
            mcpSession: session(endpoint),
            readOnlySandbox,
          });
          const ntpo = overrides.mcpServers?.ntpo;
          if (ntpo?.type !== "http") return yield* Effect.die("Claude's ntpo server is not http");
          expectOffered(yield* listOverHttp(ntpo.url, ntpo.headers ?? {}), listing);
          const allowed = overrides.allowedTools ?? [];
          expect(
            allowed.includes("mcp__ntpo__ntpo_describe") || allowed.includes("mcp__ntpo__*"),
            "read-only: " + readOnlySandbox,
          ).toBe(true);
        }
      }),
    ),
  );

  it.effect("OpenCode: the remote ntpo entry both of its adapters add", () =>
    forEachListing((endpoint, listing) =>
      Effect.gen(function* () {
        const { endpoint: url, authorizationHeader } = session(endpoint);
        const ntpo = ntpoRemoteMcpConfig(url, authorizationHeader);
        expectOffered(yield* listOverHttp(ntpo.url, ntpo.headers), listing);
      }),
    ),
  );

  it.effect("Cursor: the http ntpo server it gives the SDK agent", () =>
    forEachListing((endpoint, listing) =>
      Effect.gen(function* () {
        const ntpo = cursorMcpServers(session(endpoint))?.ntpo;
        if (ntpo === undefined || !("url" in ntpo))
          return yield* Effect.die("Cursor's ntpo server is not http");
        expectOffered(yield* listOverHttp(ntpo.url, ntpo.headers ?? {}), listing);
      }),
    ),
  );

  it.effect("ACP: the stdio bridge and the MCP-over-ACP bridge both pass the listing through", () =>
    forEachListing((endpoint, listing) =>
      Effect.gen(function* () {
        const context = acpMcpContext(session(endpoint), {
          command: "ntpo",
          entrypoint: undefined,
        });
        const stdio: unknown = context.servers.find((server) => server.name === "ntpo");
        const variables =
          typeof stdio === "object" && stdio !== null && "env" in stdio && Array.isArray(stdio.env)
            ? (stdio.env as ReadonlyArray<{ readonly name: string; readonly value: string }>)
            : [];
        const env = new Map(variables.map((variable) => [variable.name, variable.value]));
        expectOffered(
          yield* listThroughStdioBridge(
            env.get("NTPO_ACP_MCP_ENDPOINT") ?? "",
            env.get("NTPO_ACP_MCP_AUTHORIZATION") ?? "",
          ),
          listing,
        );

        const bridge = yield* makeAcpMcpOverAcpBridge({
          endpoint: context.endpoint ?? "",
          authorization: context.authorization ?? "",
          allocateConnectionId: Effect.succeed("connection"),
        });
        const { connectionId } = yield* bridge.connect({ serverId: "ntpo" });
        yield* bridge.message({
          connectionId,
          method: "initialize",
          params: {
            protocolVersion: PROTOCOL,
            capabilities: {},
            clientInfo: { name: "acp-agent", version: "1" },
          },
        });
        const listed = (yield* bridge.message({
          connectionId,
          method: "tools/list",
        })) as unknown as {
          readonly tools: ReadonlyArray<ListedTool>;
        };
        expectOffered(listed.tools, listing);
        yield* bridge.dispose;
      }).pipe(Effect.orDie),
    ),
  );

  it.effect("Pi: its bridge declares what /mcp marks to load and defers the rest", () =>
    forEachListing((endpoint, listing) =>
      Effect.gen(function* () {
        const launch = buildPiRpcLaunch({
          launchArgs: [],
          environment: {},
          mcpSession: session(endpoint),
          extensionPath: "/fixture/pi-t3-extension.ts",
        });
        const bridge = yield* Effect.promise(() =>
          loadMcpBridge({ modern: true, toolSearchAvailable: true, server: { env: launch.env } }),
        );
        const names = (exposure?: string) =>
          bridge.tools
            .filter((tool) => exposure === undefined || tool.exposure === exposure)
            .map((tool) => tool.name.slice("mcp__ntpo__".length))
            .toSorted();
        expect(names(), listing).toEqual(listing === "core" ? CORE : threadTools.toSorted());
        // The marked tools are declared to the model; the rest wait for tool_search.
        expect(names("direct"), listing).toEqual(CORE);
      }),
    ),
  );
});

const listThroughStdioBridge = (endpoint: string, authorization: string) =>
  Effect.gen(function* () {
    const input = new NodeStream.PassThrough();
    const answers = new Map<number, (result: unknown) => void>();
    yield* runAcpMcpStdioBridge({
      endpoint,
      authorization,
      input,
      output: {
        write: (chunk: string) => {
          for (const line of chunk.split("\n").filter((text) => text.length > 0)) {
            const message = JSON.parse(line) as { readonly id?: number; readonly result?: unknown };
            if (message.id !== undefined) answers.get(message.id)?.(message.result);
          }
        },
      },
    }).pipe(Effect.forkScoped);
    const send = (id: number, method: string, params: object) =>
      Effect.gen(function* () {
        // Registered before the request is written, so an early answer is not missed.
        const result = new Promise<unknown>((resolve) => answers.set(id, resolve));
        input.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
        return yield* Effect.promise(() => result);
      });
    yield* send(1, "initialize", {
      protocolVersion: PROTOCOL,
      capabilities: {},
      clientInfo: { name: "acp-agent", version: "1" },
    });
    const listed = (yield* send(2, "tools/list", {})) as {
      readonly tools: ReadonlyArray<ListedTool>;
    };
    input.end();
    return listed.tools;
  });
