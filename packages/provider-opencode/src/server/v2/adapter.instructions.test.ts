import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ProviderSessionId, RunAttemptId } from "@ntpo/contracts";
import * as IdAllocator from "@ntpo/provider-core/server/IdAllocator";
import * as McpProviderSessions from "@ntpo/provider-core/server/McpProviderSessions";
import * as ProviderContinuationRequests from "@ntpo/provider-core/server/ProviderContinuationRequests";
import * as TestProviderHost from "@ntpo/provider-testing/TestProviderHost";
import { OpenCodeEvent } from "@opencode/protocol/groups/event";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import {
  SESSION,
  WORK,
  bigPickle,
  instanceId,
  modelCatalog,
  policy,
  providerThread,
  sessionInfo,
  terminalOf,
  threadId,
  turnInput,
} from "../../../../../apps/server/src/orchestration-v2/Adapters/OpenCode2AdapterV2.fixtures.testkit.ts";
import * as OpenCode2Client from "./OpenCode2Client.ts";
import * as OpenCode2Server from "./OpenCode2Server.ts";
import * as Adapter from "./adapter.ts";

const decodeEvent = Schema.decodeEffect(OpenCodeEvent);

type InstructionCall = { method: string; sessionID: string; key: string };

const harness = Effect.fn("instructionsTest.harness")(function* () {
  const entries = new Map<string, string>();
  entries.set("user-custom", "keep this");
  const calls: InstructionCall[] = [];
  const prompts: unknown[] = [];
  const warnings: unknown[] = [];
  const events = yield* Queue.unbounded<OpenCode2Client.OpenCode2StreamEvent>();
  const http = HttpClient.make((request, url) =>
    Effect.sync(() => {
      const respond = (data: unknown, status = 200) =>
        HttpClientResponse.fromWeb(
          request,
          new Response(status === 204 ? null : JSON.stringify(data), {
            status,
            headers: { "content-type": "application/json" },
          }),
        );
      const body =
        request.body._tag === "Uint8Array"
          ? JSON.parse(new TextDecoder().decode(request.body.body))
          : undefined;
      const match = /^\/api\/experimental\/session\/([^/]+)\/instructions\/entries\/([^/]+)$/.exec(
        url.pathname,
      );
      if (match !== null) {
        const [, sessionID, key] = match;
        calls.push({ method: request.method, sessionID: sessionID!, key: key! });
        if (request.method === "PUT") entries.set(key!, body.value);
        else throw new Error(`Unexpected instruction method: ${request.method}`);
        return respond(null, 204);
      }
      if (url.pathname === "/api/model") return respond(modelCatalog);
      if (url.pathname === `/api/session/${SESSION}`) return respond({ data: sessionInfo() });
      if (url.pathname.endsWith("/permission") || url.pathname.endsWith("/form"))
        return respond({ data: [] });
      if (url.pathname === "/api/message") return respond({ data: [], cursor: {} });
      if (url.pathname.endsWith("/prompt")) {
        prompts.push(body);
        return respond({
          data: {
            id: body.id,
            sessionID: SESSION,
            time: { created: 1 },
            type: "user",
            payload: { text: body.text },
            delivery: "steer",
          },
        });
      }
      if (url.pathname.endsWith("/interrupt")) return respond({ data: {} });
      throw new Error(`Unexpected request: ${request.method} ${url.pathname}`);
    }),
  );
  const api = yield* OpenCode2Client.OpenCode2Client.pipe(
    Effect.flatMap((service) =>
      service.connect({ baseUrl: "http://instructions.test", password: "fixture" }),
    ),
    Effect.provide(OpenCode2Client.layer),
    Effect.provideService(HttpClient.HttpClient, http),
  );
  const server = OpenCode2Server.OpenCode2Server.of({
    supportsMemoryConnection: Effect.succeed(false),
    withMemoryConnection: () => Effect.die("Not used by instruction tests"),
    withConnection: (use) =>
      use({
        ...api,
        events: Effect.succeed(Stream.fromQueue(events)),
        url: "http://instructions.test",
        version: "2.0.28",
        external: true,
      }),
    forget: Effect.void,
    connections: Stream.never,
  });
  const logger = Logger.layer(
    [
      Logger.make(({ logLevel, message }) => {
        if (logLevel === "Warn") warnings.push(message);
      }),
    ],
    { mergeWithExisting: false },
  );
  const runtime = yield* Effect.gen(function* () {
    const adapter = yield* Adapter.make(instanceId);
    return yield* adapter.openSession({
      threadId,
      providerSessionId: ProviderSessionId.make("instruction-test"),
      modelSelection: bigPickle,
      runtimePolicy: policy(),
    });
  }).pipe(Effect.provideService(OpenCode2Server.OpenCode2Server, server), Effect.provide(logger));
  const thread = yield* runtime.resumeThread({
    providerThread: providerThread(yield* DateTime.now),
    threadId,
    modelSelection: bigPickle,
    runtimePolicy: policy(),
  });
  const turn = Effect.fn("instructionsTest.turn")(function* (ordinal: number) {
    const terminal = yield* terminalOf(runtime).pipe(Effect.forkScoped);
    yield* runtime
      .startTurn({
        ...turnInput(thread),
        attemptId: RunAttemptId.make(`instruction-attempt-${ordinal}`),
        runOrdinal: ordinal,
        providerTurnOrdinal: ordinal,
      })
      .pipe(Effect.provide(logger));
    yield* Queue.offer(
      events,
      yield* decodeEvent({
        id: `evt_instruction${ordinal}`,
        created: 1,
        type: "session.execution.succeeded",
        data: { sessionID: SESSION },
        durable: { aggregateID: SESSION, seq: ordinal, version: 1 },
      }),
    );
    assert.equal((yield* Fiber.join(terminal))?.status, "completed");
  });
  return { entries, calls, prompts, warnings, runtime, turn };
});

const services = Layer.mergeAll(
  TestProviderHost.layer({ cwd: WORK }),
  IdAllocator.layer,
  McpProviderSessions.layer,
  ProviderContinuationRequests.layer,
).pipe(Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)));

it.effect("writes the runtime and memory entries and leaves the user's own entries alone", () =>
  Effect.gen(function* () {
    const test = yield* harness();
    yield* test.turn(1);
    yield* test.turn(2);
    assert.deepEqual(test.calls, [
      { method: "PUT", sessionID: SESSION, key: "ntpo" },
      { method: "PUT", sessionID: SESSION, key: "ntpo_memory" },
      { method: "PUT", sessionID: SESSION, key: "ntpo_memory" },
    ]);
    assert.isTrue(test.entries.has("ntpo"));
    assert.equal(test.entries.get("ntpo_memory"), "");
    assert.equal(test.entries.get("user-custom"), "keep this");
    assert.lengthOf(test.prompts, 2);
    assert.isEmpty(test.warnings);
  }).pipe(Effect.scoped, Effect.provide(services)),
);
