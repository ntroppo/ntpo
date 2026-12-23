import { layerRecordingTools } from "./McpHttpServer.recordingTools.testkit.ts";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { EnvironmentId, ProviderInstanceId, ThreadId } from "@ntpo/contracts";
import { agentSurfaceRegistry } from "@ntpo/contracts/agentSurface";

import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";

import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { McpSchema, McpServer } from "effect/ai";
import {
  HttpBody,
  HttpClient,
  HttpClientRequest,
  HttpRouter,
  HttpServer,
  HttpServerRequest,
} from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import * as TestClock from "effect/testing/TestClock";

import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as McpHttpServer from "./McpHttpServer.ts";
import * as McpInvocationContext from "./McpInvocationContext.ts";
import * as McpSessionRegistry from "./McpSessionRegistry.ts";
import * as McpToolAccessTestkit from "./McpToolAccess.testkit.ts";

import { OrchestratorToolkit } from "./toolkits/orchestrator/tools.ts";
import { inertPullRequestServices } from "./toolkits/pullRequests/pullRequestServices.testkit.ts";
import { layerTestLoopback } from "@ntpo/shared/testing/loopbackHttpServer";

const environmentId = EnvironmentId.make("environment-mcp-test");
const threadId = ThreadId.make("thread-mcp-test");
const decodeJsonText = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Unknown));
const invocation = {
  environmentId,
  requestNamespace: "provider-session-mcp-test",
  thread: {
    threadId,
    providerSessionId: "provider-session-mcp-test",
    providerInstanceId: ProviderInstanceId.make("codex"),
  },
  client: undefined,
  capabilities: new Set(["preview"] as const),
  issuedAt: 1,
};
const client = McpSchema.McpServerClient.of({
  clientId: 1,
  clientCapabilities: {},
  clientInfo: { name: "mcp-test", version: "1.0.0" },
  protocolVersion: "2025-06-18",
  initializePayload: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "mcp-test", version: "1.0.0" },
  },
  getClient: Effect.die("unused"),
});
const layerPullRequestsTest = McpHttpServer.layerPullRequestsToolkit.pipe(
  Layer.provide(McpToolAccessTestkit.layerPermissionProfilesOff),
  Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
  Layer.provideMerge(McpToolAccessTestkit.liveThreadsLayer),
  Layer.provide(
    Layer.mergeAll(
      Layer.mock(ProjectService.ProjectService)({}),
      inertPullRequestServices,
      Layer.mock(Orchestrator.OrchestratorV2)({}),
      Layer.mock(ProjectionStore.ProjectionStoreV2)({}),
      NodeServices.layer,
      NodeCrypto.layer,
    ),
  ),
);

const callTool = (name: string, args: Record<string, unknown>) =>
  Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    return yield* server
      .callTool({ name, arguments: args })
      .pipe(
        Effect.provideService(McpInvocationContext.McpInvocationContext, invocation),
        Effect.provideService(McpSchema.McpServerClient, client),
      );
  });

it.effect("decodes null optional arguments the way it decodes omitted ones", () => {
  const calls: Array<unknown> = [];
  return Effect.gen(function* () {
    const thread = { threadId: "thread-null-arguments" };
    yield* callTool("ntpo_thread_read", thread);
    yield* callTool("ntpo_thread_read", { ...thread, afterPosition: null, view: null });
    yield* callTool("ntpo_task_create", { task: "Inspect", target: {} });
    yield* callTool("ntpo_task_create", { task: "Inspect", title: null, target: { model: null } });
    // A null the schema declares keeps its meaning: here it clears the project icon.
    yield* callTool("ntpo_project_update", { projectId: "project-1", projectIcon: null });

    expect(calls).toHaveLength(5);
    expect(calls[1]).toEqual(calls[0]);
    expect(calls[3]).toEqual(calls[2]);
    expect(calls[4]).toStrictEqual({ projectId: "project-1", projectIcon: null });
  }).pipe(Effect.provide(layerRecordingTools(calls)));
});

it.effect(
  "clamps ntpo_thread_read page sizes above their maximum instead of rejecting the call",
  () => {
    const calls: Array<unknown> = [];
    return Effect.gen(function* () {
      const thread = { threadId: "thread-clamped-arguments" };
      // Codex never shows the model these bounds, so an over-large page must still read.
      yield* callTool("ntpo_thread_read", {
        ...thread,
        limit: 150,
        runLimit: 80,
        maxCharsPerItem: 60_000,
      });
      yield* callTool("ntpo_thread_read", {
        ...thread,
        limit: 100,
        runLimit: 50,
        maxCharsPerItem: 20_000,
      });
      yield* callTool("ntpo_thread_read", { ...thread, limit: 7, runLimit: 1, maxCharsPerItem: 1 });

      expect(calls).toEqual([
        { ...thread, limit: 100, runLimit: 50, maxCharsPerItem: 20_000 },
        { ...thread, limit: 100, runLimit: 50, maxCharsPerItem: 20_000 },
        { ...thread, limit: 7, runLimit: 1, maxCharsPerItem: 1 },
      ]);
    }).pipe(Effect.provide(layerRecordingTools(calls)));
  },
);

it.effect.each(["limit", "runLimit", "maxCharsPerItem"])(
  "still rejects a ntpo_thread_read %s below its minimum",
  (field) => {
    const calls: Array<unknown> = [];
    return Effect.gen(function* () {
      // Zero is a different request than one item, so it fails rather than answering another question.
      const rejected = yield* callTool("ntpo_thread_read", {
        threadId: "thread-below-minimum",
        [field]: 0,
      }).pipe(Effect.flip);

      expect(String(rejected)).toContain("greater than or equal to 1");
      expect(calls).toEqual([]);
    }).pipe(Effect.provide(layerRecordingTools(calls)));
  },
);

it("keeps NTPO task isolation and completion guidance in the delegate_task description", () => {
  const description = OrchestratorToolkit.tools.delegate_task.description ?? "";
  expect(description).toContain("Delegate a child task");
  expect(description).toContain("ntpo-managed checkout");
  expect(description).toContain("Completion wakes this thread");
  expect(description).not.toContain("ntpo_thread_send");
  expect(description).not.toContain("Prefer native");
});

it.effect(
  "registers the pull request toolkit and surfaces a missing capability as a tool error",
  () =>
    Effect.gen(function* () {
      const server = yield* McpServer.McpServer;
      const names = server.tools.map(({ tool }) => tool.name);
      expect(names).toEqual(
        expect.arrayContaining([
          "ntpo_pull_request_link",
          "ntpo_pull_request_unlink",
          "ntpo_pull_request_list",
        ]),
      );
      const linkTool = server.tools.find(({ tool }) => tool.name === "ntpo_pull_request_link");
      expect(linkTool?.tool.annotations?.idempotentHint).toBe(true);
      expect(linkTool?.tool.annotations?.openWorldHint).toBe(false);
      expect(linkTool?.tool.description).toContain("Register every pull request you open");
      expect(linkTool?.tool.description).toContain("link every layer");

      const denied = yield* server
        .callTool({ name: "ntpo_pull_request_list", arguments: {} })
        .pipe(
          Effect.provideService(McpInvocationContext.McpInvocationContext, invocation),
          Effect.provideService(McpSchema.McpServerClient, client),
        );
      expect(denied.isError).toBe(true);
      expect(denied.content).toEqual([
        { type: "text", text: "MCP credential does not grant the pull-requests capability." },
      ]);
    }).pipe(Effect.provide(layerPullRequestsTest)),
);

it.effect("terminates HTTP MCP sessions with DELETE", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const token = "providerTokenWithoutDots";
      const scope: McpInvocationContext.McpInvocationScope = {
        environmentId,
        requestNamespace: "provider-session",
        thread: {
          threadId: ThreadId.make("thread-provider"),
          providerSessionId: "provider-session",
          providerInstanceId: ProviderInstanceId.make("codex"),
        },
        client: undefined,
        capabilities: new Set(["orchestration"]),
        issuedAt: 1,
      };
      const layerServer = McpHttpServer.layerMcpTransport(Layer.empty).pipe(
        Layer.provide(
          Layer.mock(McpSessionRegistry.McpSessionRegistry)({
            explainRefusal: () => Effect.succeed({ reason: "unknown" as const }),
            isRegistryToken: () => false,
            resolve: (presented) =>
              Effect.succeed(
                presented === token
                  ? (scope as McpInvocationContext.McpThreadInvocationScope)
                  : undefined,
              ),
          }),
        ),
      );
      yield* HttpRouter.serve(layerServer, {
        disableListenLog: true,
        disableLogger: true,
      }).pipe(Layer.build);
      const httpClient = (yield* HttpClient.HttpClient).pipe(
        HttpClient.mapRequest(HttpClientRequest.bearerToken(token)),
      );

      const initializeResponse = yield* httpClient.post("/mcp", {
        headers: { accept: "application/json, text/event-stream" },
        body: HttpBody.text(
          `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"mcp-test","version":"1.0.0"}}}`,
          "application/json",
        ),
      });
      const sessionId = initializeResponse.headers["mcp-session-id"];
      expect(initializeResponse.status).toBe(200);
      const initializeText = yield* initializeResponse.text;
      const initializeData = initializeText.split(/\r?\n/).find((line) => line.startsWith("data:"));
      expect(
        decodeJsonText(initializeData === undefined ? initializeText : initializeData.slice(5)),
      ).toMatchObject({ result: { serverInfo: { name: "NTPO" } } });
      expect(sessionId).not.toBeNull();

      const missingSessionResponse = yield* httpClient.del("/mcp");
      expect(missingSessionResponse.status).toBe(400);

      const unknownSessionResponse = yield* httpClient.del("/mcp", {
        headers: { "mcp-session-id": "unknown-session" },
      });
      expect(unknownSessionResponse.status).toBe(404);

      const terminateResponse = yield* httpClient.del("/mcp", {
        headers: { "mcp-session-id": sessionId! },
      });
      expect(terminateResponse.status).toBe(204);

      const reusedSessionResponse = yield* httpClient.post("/mcp", {
        headers: {
          accept: "application/json, text/event-stream",
          "mcp-session-id": sessionId!,
        },
        body: HttpBody.text(
          `{"jsonrpc":"2.0","id":2,"method":"ping","params":{}}`,
          "application/json",
        ),
      });
      expect(reusedSessionResponse.status).toBe(404);
    }),
  ).pipe(Effect.provide(layerTestLoopback)),
);

it.effect(
  "explains a refused thread credential to the agent and keeps 401 for everything else",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        let timestamp = 1_000;
        const fakeEnvironment = ServerEnvironment.ServerEnvironment.of({
          getEnvironmentId: Effect.succeed(environmentId),
          getDescriptor: Effect.die("unused"),
        });
        const makeRegistry = McpSessionRegistry.__testing
          .make({ now: () => timestamp, livenessWindowMs: 100 })
          .pipe(
            Effect.provideService(
              HttpServer.HttpServer,
              HttpServer.HttpServer.of({
                address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 43123),
                serve: (() => Effect.void) as HttpServer.HttpServer["Service"]["serve"],
              }),
            ),
            Effect.provideService(ServerEnvironment.ServerEnvironment, fakeEnvironment),
            Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
          );
        const registry = yield* makeRegistry;
        const earlierRun = yield* makeRegistry;
        const tokenOf = (issued: McpSessionRegistry.McpIssuedCredential) =>
          issued.config.authorizationHeader.replace(/^Bearer\s+/, "");
        const issue = (from: McpSessionRegistry.McpSessionRegistryShape, thread: string) =>
          from
            .issue({
              threadId: ThreadId.make(thread),
              providerInstanceId: ProviderInstanceId.make("codex"),
            })
            .pipe(Effect.map(tokenOf));

        yield* HttpRouter.serve(
          McpHttpServer.layerMcpTransport(Layer.empty).pipe(
            Layer.provide(Layer.succeed(McpSessionRegistry.McpSessionRegistry, registry)),
          ),
          { disableListenLog: true, disableLogger: true },
        ).pipe(Layer.build);
        const httpClient = yield* HttpClient.HttpClient;
        const post = (token: string, body: string) =>
          httpClient.post("/mcp", {
            headers: {
              accept: "application/json, text/event-stream",
              authorization: "Bearer " + token,
            },
            body: HttpBody.text(body, "application/json"),
          });
        const toolCall =
          '{"jsonrpc":"2.0","id":"call-7","method":"tools/call","params":{"name":"link_pull_request","arguments":{}}}';
        const initialize =
          '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"probe","version":"1.0.0"}}}';
        const refusedText = (token: string) =>
          Effect.gen(function* () {
            const response = yield* post(token, toolCall);
            expect(response.status).toBe(200);
            const body = (yield* response.json) as {
              readonly id: unknown;
              readonly result: {
                readonly isError: boolean;
                readonly content: ReadonlyArray<{ readonly text: string }>;
              };
            };
            expect(body.id).toBe("call-7");
            expect(body.result.isError).toBe(true);
            return body.result.content[0]!.text;
          });

        const released = yield* issue(registry, "thread-released");
        yield* registry.revokeThread(ThreadId.make("thread-released"));
        expect(yield* refusedText(released)).toBe(
          McpHttpServer.credentialRefusalMessage("revoked"),
        );
        const releasedInitialize = yield* post(released, initialize);
        expect(releasedInitialize.status).toBe(401);
        expect(((yield* releasedInitialize.json) as { message: string }).message).toContain(
          "next turn",
        );

        const fromEarlierRun = yield* issue(earlierRun, "thread-before-restart");
        expect(yield* refusedText(fromEarlierRun)).toContain("restarted or updated");
        // A chunked body declares no length and still gets the explanation.
        const chunked = yield* httpClient.post("/mcp", {
          headers: {
            accept: "application/json, text/event-stream",
            authorization: "Bearer " + fromEarlierRun,
          },
          body: HttpBody.stream(
            Stream.make(
              new TextEncoder().encode(toolCall.slice(0, 20)),
              new TextEncoder().encode(toolCall.slice(20)),
            ),
            "application/json",
          ),
        });
        expect(chunked.status).toBe(200);
        expect(JSON.stringify(yield* chunked.json)).toContain("restarted or updated");
        const streamed = (body: Stream.Stream<Uint8Array>) =>
          httpClient.post("/mcp", {
            headers: {
              accept: "application/json, text/event-stream",
              authorization: "Bearer " + fromEarlierRun,
            },
            body: HttpBody.stream(body, "application/json"),
          });
        // Over the bound, or never finished, the body is not read as a tool call. The
        // server answers before the oversized upload ends, so the client may see the close.
        const oversized = yield* streamed(
          Stream.make(new TextEncoder().encode(toolCall), new Uint8Array(1024 * 1024)),
        ).pipe(
          Effect.map((response) => response.status),
          Effect.catchTags({ HttpClientError: () => Effect.succeed("closed before upload ended") }),
        );
        expect([401, "closed before upload ended"]).toContain(oversized);

        const idle = yield* issue(registry, "thread-idle");
        timestamp += 101;
        expect(yield* registry.resolve(idle)).toBeUndefined();
        expect(yield* refusedText(idle)).toBe(McpHttpServer.credentialRefusalMessage("expired"));

        // Session tokens and garbage are never answered as tool results.
        const sessionToken = yield* post("payload.signature", toolCall);
        expect(sessionToken.status).toBe(401);
        expect(((yield* sessionToken.json) as { message: string }).message).toBe(
          "A valid NTPO MCP credential is required.",
        );
        expect((yield* post("not-a-ntpo-token", toolCall)).status).toBe(401);
      }),
    ).pipe(Effect.provide(layerTestLoopback)),
);

it.effect("a refused body that never finishes stops being read at its deadline", () =>
  Effect.gen(function* () {
    const body = new ReadableStream<Uint8Array>({
      start: (controller) =>
        controller.enqueue(
          new TextEncoder().encode('{"jsonrpc":"2.0","id":1,"method":"tools/call"'),
        ),
    });
    const request = HttpServerRequest.fromWeb(
      new Request("http://127.0.0.1/mcp", {
        method: "POST",
        body,
        duplex: "half",
        headers: { "content-type": "application/json" },
      } as RequestInit),
    );
    const read = yield* McpHttpServer.__testing
      .refusedToolCallId(request)
      .pipe(Effect.forkChild({ startImmediately: true }));
    yield* TestClock.adjust("5 seconds");
    expect(yield* Fiber.join(read)).toBeUndefined();
  }),
);

it.effect("serves llms.txt whole without a credential and filtered with one", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const base = {
        environmentId,
        requestNamespace: "llms",
        capabilities: new Set<McpInvocationContext.McpCapability>(),
        issuedAt: 1,
      };
      const threadScope: McpInvocationContext.McpThreadInvocationScope = {
        ...base,
        thread: {
          threadId,
          providerSessionId: "provider-session",
          providerInstanceId: ProviderInstanceId.make("codex"),
        },
        client: undefined,
      };
      const clientScope = (
        access: McpInvocationContext.McpClientCaller["access"],
      ): McpInvocationContext.McpInvocationScope => ({
        ...base,
        thread: undefined,
        client: { sessionId: access, label: access, access },
      });
      const clients: Record<string, McpInvocationContext.McpInvocationScope> = {
        "Bearer client.full": clientScope("auto"),
        "Bearer client.readonly": clientScope("read-only"),
      };
      yield* HttpRouter.serve(
        McpHttpServer.layerLlmsTxtRoute.pipe(
          Layer.provide(
            Layer.mock(McpSessionRegistry.McpSessionRegistry)({
              explainRefusal: () => Effect.succeed({ reason: "unknown" as const }),
              isRegistryToken: () => false,
              resolve: (token) => Effect.succeed(token === "threadToken" ? threadScope : undefined),
            }),
          ),
          Layer.provide(
            Layer.succeed(McpHttpServer.McpClientAuthenticator, {
              authenticate: (request) =>
                Effect.succeed(clients[request.headers.authorization ?? ""]),
            }),
          ),
        ),
        { disableListenLog: true, disableLogger: true },
      ).pipe(Layer.build);
      const httpClient = yield* HttpClient.HttpClient;
      const paths = (token?: string) =>
        Effect.gen(function* () {
          const response = yield* httpClient.get("/llms.txt", {
            headers: token === undefined ? {} : { authorization: "Bearer " + token },
          });
          expect(response.status).toBe(200);
          expect(response.headers["content-type"]).toBe("text/plain; charset=utf-8");
          const body = yield* response.text;
          return new Set(
            body
              .split("\n")
              .filter((line) => line.startsWith("- "))
              .map((line) => line.slice(2, line.indexOf(":"))),
          );
        });
      const all = yield* paths();
      expect(all.size).toBe(
        Object.values(agentSurfaceRegistry).filter(
          (entry) => !("listing" in entry && entry.listing === "prompt"),
        ).length,
      );
      const thread = yield* paths("threadToken");
      expect([all, thread].map((paths) => paths.has("message.show"))).toEqual([false, false]);
      expect(thread.has("device.screenshot")).toBe(true);
      expect(thread.has("permission_profile.sync")).toBe(false);
      const client = yield* paths("client.full");
      expect(client.has("permission_profile.sync")).toBe(true);
      expect(client.has("device.screenshot")).toBe(false);
      const reader = yield* paths("client.readonly");
      expect(reader.has("decision.list")).toBe(true);
      expect(reader.has("decision.request")).toBe(false);
      const refused = yield* httpClient.get("/llms.txt", {
        headers: { authorization: "Bearer stale.token" },
      });
      expect(refused.status).toBe(401);
    }),
  ).pipe(Effect.provide(layerTestLoopback)),
);
