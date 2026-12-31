import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as M from "@ntpo/contracts";
import * as IdAllocator from "@ntpo/provider-core/server/IdAllocator";
import * as McpProviderSessions from "@ntpo/provider-core/server/McpProviderSessions";
import { memoryContextText, packMemoryContext } from "@ntpo/provider-core/server/memoryContext";
import { ProviderAdapterV2RuntimePolicy } from "@ntpo/provider-core/server/ProviderAdapter";
import * as TestProviderHost from "@ntpo/provider-testing/TestProviderHost";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { CursorSettings } from "../settings.ts";
import { makeCursorAdapterV2 } from "./adapter.ts";
import { cursorReceiptCounter, wp4Snapshot } from "./adapterMemory.testkit.ts";
import * as CursorAgentSdk from "./CursorAgentSdk.ts";

const decodeCursorSettings = Schema.decodeEffect(CursorSettings);

it.effect(
  "Cursor suppresses confirmed context only until it changes, is revoked or gets compacted",
  () =>
    Effect.gen(function* () {
      const cwd = yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped();
      const threadId = M.ThreadId.make("cursor-ledger");
      const instanceId = M.ProviderInstanceId.make("cursor");
      const modelSelection = { instanceId, model: "composer-2.5" };
      const runtimePolicy = ProviderAdapterV2RuntimePolicy.make({
        runtimeMode: "full-access",
        interactionMode: "default",
        cwd,
      });
      const sessions = yield* McpProviderSessions.McpProviderSessions;
      const config = {
        environmentId: M.EnvironmentId.make("env"),
        threadId,
        providerInstanceId: instanceId,
        providerSessionId: "cursor-ledger",
        endpoint: "http://fixture.invalid/mcp",
        authorizationHeader: "Bearer fixture",
        browserToolsAvailable: false,
      };
      yield* sessions.set({ ...config, grantedScopes: ["memory:read"] });
      const messages: string[] = [];
      let allowed = true;
      let action = "send";
      const adapter = yield* makeCursorAdapterV2({
        instanceId,
        settings: yield* decodeCursorSettings({}),
        environment: { HOME: cwd },
      }).pipe(
        Effect.provideService(CursorAgentSdk.CursorAgentSdkRunner, {
          assertComplete: Effect.void,
          open: () =>
            Effect.succeed({
              agentId: "cursor-agent",
              close: Effect.void,
              listMessages: Effect.succeed([]),
              send: (input) =>
                Effect.gen(function* () {
                  allowed = action !== "revoke";
                  const msg = yield* input.beforeDispatch ?? Effect.succeed(input.message);
                  messages.push(typeof msg === "string" ? msg : msg.text);
                  if (action === "fail")
                    return yield* new CursorAgentSdk.CursorAgentSdkRunnerError({
                      method: "send",
                      cause: "rejected",
                    });
                  const id = String(messages.length);
                  return {
                    agentId: "cursor-agent",
                    runId: id,
                    cancel: Effect.void,
                    wait: Effect.succeed({
                      id,
                      requestId: id,
                      status: "finished" as const,
                      model: { id: modelSelection.model },
                      durationMs: 1,
                    }),
                  };
                }),
            }),
        }),
        Effect.provide(TestProviderHost.layer({ cwd })),
      );
      const session = yield* adapter.openSession({
        threadId,
        modelSelection,
        runtimePolicy,
        providerSessionId: M.ProviderSessionId.make("cursor-ledger"),
      });
      const providerThread = yield* session.ensureThread({
        threadId,
        modelSelection,
        runtimePolicy,
      });
      const receipts = cursorReceiptCounter();
      let memory = wp4Snapshot();
      const now = yield* DateTime.now;
      const turn = Effect.fn("test.cursorTurn")(function* (next = "send") {
        action = next;
        allowed = true;
        const ordinal = messages.length + 1;
        const send = session.startTurn({
          threadId,
          modelSelection,
          runtimePolicy,
          providerThread,
          appThread: {
            id: threadId,
            projectId: M.ProjectId.make("project"),
            createdBy: "user",
            creationSource: "web",
            title: "Ledger",
            providerInstanceId: instanceId,
            modelSelection,
            runtimeMode: "full-access",
            interactionMode: "default",
            branch: null,
            worktreePath: null,
            activeProviderThreadId: providerThread.id,
            lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: threadId },
            forkedFrom: null,
            createdAt: now,
            updatedAt: now,
            archivedAt: null,
            settledOverride: null,
            settledAt: null,
            lastVisitedAt: null,
            deletedAt: null,
          },
          runId: M.RunId.make("run-" + ordinal),
          attemptId: M.RunAttemptId.make("attempt-" + ordinal),
          rootNodeId: M.NodeId.make("root-" + ordinal),
          runOrdinal: ordinal,
          providerTurnOrdinal: ordinal,
          message: {
            messageId: M.MessageId.make("message-" + ordinal),
            createdBy: "user",
            creationSource: "web",
            text: next === "compact" ? "/compress" : "continue",
            attachments: [],
          },
          memoryContext: memory,
          ...receipts.hooks,
          canDeliverMemory: () => Effect.sync(() => allowed),
        });
        if (next === "fail") yield* Effect.flip(send);
        else {
          yield* send;
          yield* session.events.pipe(
            Stream.filter((event) => event.type === "turn.terminal"),
            Stream.runHead,
          );
        }
        return messages.at(-1)!;
      });
      const first = yield* turn();
      assert.include(first, memoryContextText(memory));
      assert.include(first, "read=true, write=false, source=false");
      const second = yield* turn();
      assert.notInclude(second, "external_ntpo_memory");
      assert.notInclude(second, "NTPO memory tools:");
      assert.equal(receipts.delivered, 2);
      assert.equal(receipts.uncertain, 2);
      memory = packMemoryContext({
        ...memory,
        items: memory.items.map((item) => ({ ...item, text: "changed" })),
      })!;
      yield* sessions.set({ ...config, grantedScopes: ["memory:read", "memory:write"] });
      const changed = yield* turn();
      assert.include(changed, memoryContextText(memory));
      assert.include(changed, "read=true, write=true, source=false");
      assert.notInclude(yield* turn("revoke"), "external_ntpo_memory");
      assert.equal(receipts.delivered, 3);
      assert.include(yield* turn(), memoryContextText(memory));
      assert.equal(yield* turn("compact"), "/compress");
      const failed = yield* turn("fail");
      assert.include(failed, memoryContextText(memory));
      assert.include(failed, "NTPO memory tools:");
      assert.equal(receipts.delivered, 4);
      const retry = yield* turn();
      assert.include(retry, memoryContextText(memory));
      assert.include(retry, "NTPO memory tools:");
      assert.equal(receipts.delivered, 5);
      const unsupported = yield* Effect.flip(
        session.rollbackThread({
          providerThread,
          providerThreadTurns: [],
          target: {
            type: "thread_start",
            appRunOrdinal: 0,
            checkpointId: M.CheckpointId.make("first"),
          },
        }),
      );
      assert.equal(unsupported._tag, "ProviderAdapterRollbackThreadError");
      const afterRollback = yield* turn();
      assert.include(afterRollback, memoryContextText(memory));
      assert.include(afterRollback, "NTPO memory tools:");
      yield* sessions.set({ ...config, grantedScopes: [] });
      const correction = "read=false, write=false, source=false";
      assert.include(yield* turn("fail"), correction);
      assert.include(yield* turn(), correction);
      assert.notInclude(yield* turn(), "NTPO memory tools:");
    }).pipe(
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(NodeServices.layer, IdAllocator.layer, McpProviderSessions.layer),
      ),
    ),
);
