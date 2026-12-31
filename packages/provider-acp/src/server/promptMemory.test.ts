import { assert, it } from "@effect/vitest";
import {
  CheckpointId,
  MemorySpaceId,
  ProviderInstanceId,
  ProviderSessionId,
  ThreadId,
} from "@ntpo/contracts";
import { packMemoryContext, memoryContextText } from "@ntpo/provider-core/server/memoryContext";
import { ProviderAdapterV2RuntimePolicy } from "@ntpo/provider-core/server/ProviderAdapter";
import { resolveSelfInvocation } from "@ntpo/shared/nodeRuntime";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as AcpErrors from "effect-acp/errors";
import {
  ACP_TEST_DRIVER,
  layerTest,
} from "../../../../apps/server/src/orchestration-v2/Adapters/AcpAdapterV2.host.testkit.ts";
import { makeTurnInput } from "../../../../apps/server/src/orchestration-v2/Adapters/AcpAdapterV2.testkit.ts";
import {
  bundledMockAgentPath,
  makeMockRuntime,
} from "../../../../apps/server/src/orchestration-v2/Adapters/AcpMockRuntime.testkit.ts";
import { AcpProviderCapabilitiesV2, makeAcpAdapterV2 } from "./adapter.ts";

it.live(
  "ACP confirms unchanged memory each turn and resends context after revocation, compaction or failure",
  () =>
    Effect.gen(function* () {
      const instanceId = ProviderInstanceId.make("acp-ledger");
      const threadId = ThreadId.make("ledger");
      const modelSelection = { instanceId, model: "default" };
      const runtimePolicy = ProviderAdapterV2RuntimePolicy.make({
        runtimeMode: "full-access",
        interactionMode: "default",
        cwd: process.cwd(),
      });
      const snapshot = packMemoryContext({
        memorySpaceId: MemorySpaceId.make("00000000-0000-4000-8000-000000000099"),
        projectionWatermark: 1,
        items: [],
      })!;
      const memory = memoryContextText(snapshot);
      const prompts: string[] = [];
      let receipts = 0;
      let attempts = 0;
      let allowed = true;
      let action = "send";
      const adapter = yield* makeAcpAdapterV2({
        instanceId,
        selfInvocation: yield* resolveSelfInvocation(),
        flavor: {
          driver: ACP_TEST_DRIVER,
          capabilities: AcpProviderCapabilitiesV2,
          supportsCompaction: true,
          applyModelSelection: ({ modelSelection }) => Effect.succeed(modelSelection.model),
          makeRuntime: makeMockRuntime({
            childProcessSpawner: yield* ChildProcessSpawner.ChildProcessSpawner,
            mockAgentPath: yield* bundledMockAgentPath,
            wrapRuntime: (runtime) => ({
              ...runtime,
              prompt: (request, options) =>
                Effect.gen(function* () {
                  allowed = action !== "revoke";
                  const blocks = yield* (
                    options?.prepareForDispatch ?? Effect.succeed(request.prompt)
                  );
                  prompts.push(
                    blocks.map((block) => (block.type === "text" ? block.text : "")).join("\n"),
                  );
                  if (action === "fail")
                    return yield* AcpErrors.AcpRequestError.internalError("send failed");
                  return { stopReason: "end_turn" as const };
                }),
            }),
          }),
        },
      });
      const session = yield* adapter.openSession({
        threadId,
        providerSessionId: ProviderSessionId.make("acp-ledger"),
        modelSelection,
        runtimePolicy,
      });
      let providerThread = yield* session.ensureThread({
        threadId,
        modelSelection,
        runtimePolicy,
      });
      const turn = Effect.fn("test.acpTurn")(function* (next = "send", model = "default") {
        action = next;
        allowed = true;
        yield* session.startTurn({
          ...makeTurnInput({
            instanceId,
            threadId,
            runtimePolicy,
            providerThread,
            now: yield* DateTime.now,
            modelSelection: { instanceId, model },
            ordinal: prompts.length + 1,
            messageText: next === "compact" ? "/compact" : "continue",
          }),
          memoryContext: snapshot,
          onMemoryDeliveryUncertain: () =>
            Effect.sync(() => {
              attempts++;
            }),
          canDeliverMemory: () => Effect.sync(() => allowed),
          onMemoryDelivered: () =>
            Effect.sync(() => {
              receipts++;
            }),
        });
        yield* session.events.pipe(
          Stream.filter((event) => event.type === "turn.terminal"),
          Stream.runHead,
        );
        return prompts.at(-1)!;
      });
      const first = yield* turn();
      assert.include(first, memory);
      assert.include(first, "<runtime_info>");
      const second = yield* turn();
      assert.notInclude(second, memory);
      assert.notInclude(second, "<runtime_info>");
      assert.equal(receipts, 2);
      assert.equal(attempts, 2);
      assert.notInclude(yield* turn("revoke"), memory);
      assert.equal(receipts, 2);
      const restored = yield* turn();
      assert.include(restored, memory);
      assert.notInclude(restored, "<runtime_info>");
      assert.equal(yield* turn("compact"), "/compact");
      const failed = yield* turn("fail");
      assert.include(failed, memory);
      assert.include(failed, "<runtime_info>");
      assert.equal(receipts, 3);
      const retried = yield* turn();
      assert.include(retried, memory);
      assert.include(retried, "<runtime_info>");
      assert.equal(receipts, 4);
      const switched = yield* turn("send", "other-model");
      assert.include(switched, "as other-model");
      assert.notInclude(switched, memory);
      assert.notInclude(yield* turn("send", "other-model"), "<runtime_info>");
      const rollback = yield* session.rollbackThread({
        providerThread,
        providerThreadTurns: [],
        target: {
          type: "thread_start",
          appRunOrdinal: 0,
          checkpointId: CheckpointId.make("first"),
        },
      });
      providerThread = rollback.providerThread;
      const restarted = yield* turn("send", "other-model");
      assert.include(restarted, memory);
      assert.include(restarted, "<runtime_info>");
    }).pipe(Effect.provide(layerTest), Effect.scoped),
);
