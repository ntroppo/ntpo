import { CheckpointId, MessageId, RunAttemptId, RunId } from "@ntpo/contracts";
import { assert, it } from "@effect/vitest";
import * as IdAllocator from "@ntpo/provider-core/server/IdAllocator";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import { vi } from "vite-plus/test";
import { CLAUDE_PROVIDER } from "./ClaudeAdapterV2.ts";
import { CaptureEventQueue } from "./ClaudeAdapterV2.observations.testkit.ts";
import { layerClaudeAdapterTest } from "./ClaudeAdapterTestLayer.testkit.ts";
import { wp4Memory } from "./ClaudeMemoryDelivery.testkit.ts";
import { makeClaudeTestTurnInput } from "./ClaudeTestInput.testkit.ts";
import {
  claudeSdkFrame,
  makeResultFrame,
  WAKE_NATIVE_SESSION,
} from "./ClaudeWakeFrames.testkit.ts";
import { makeWakeHarnessWithOptions } from "./ClaudeWakeHarness.testkit.ts";

vi.mock("effect/Queue", async (importOriginal) => {
  const actual = await importOriginal<typeof Queue>();
  return {
    ...actual,
    take: <A, E>(queue: Queue.Dequeue<A, E>) =>
      Effect.gen(function* () {
        const capture = yield* CaptureEventQueue;
        if (capture !== undefined && actual.isEnqueue<unknown, never>(queue))
          yield* capture((marker) => actual.offer(queue, marker));
        return yield* actual.take(queue);
      }),
  };
});

type Memory = ReturnType<typeof wp4Memory> | undefined;

const conversation = Effect.fnUntraced(function* () {
  const harness = yield* makeWakeHarnessWithOptions({
    close: (queue) => Queue.shutdown(queue),
    freshQueueOnReopen: true,
  });
  const allocator = yield* IdAllocator.IdAllocatorV2;
  let current: Memory;
  let attempt = RunAttemptId.make("none");
  let ordinal = 0;
  let receipts = 0;
  const carriesMemory = () =>
    JSON.stringify(harness.offeredMessages.at(-1)?.message.content).includes(
      "<external_ntpo_memory>",
    );
  const emit = (frame: Parameters<typeof harness.offerAndWait>[0]) => harness.offerAndWait(frame);
  /** Whether the turn's prompt carried the memory body. */
  const start = Effect.fnUntraced(function* (memory: Memory, text = "Continue") {
    current = memory;
    attempt = RunAttemptId.make(`memory-dedup-${++ordinal}`);
    yield* harness.runtime.startTurn({
      ...makeClaudeTestTurnInput({
        threadId: harness.threadId,
        providerThread: harness.providerThread,
        now: DateTime.makeUnsafe(0),
        attemptId: attempt,
        text,
        attachments: [],
        providerTurnOrdinal: ordinal,
      }),
      refreshMemoryContext: () => Effect.sync(() => current),
      onMemoryDelivered: () =>
        Effect.sync(() => {
          receipts++;
        }),
    });
    return carriesMemory();
  });
  const steer = Effect.fnUntraced(function* (memory: Memory) {
    current = memory;
    yield* harness.runtime.steerTurn({
      threadId: harness.threadId,
      runId: RunId.make(`run-${attempt}`),
      providerThread: harness.providerThread,
      providerTurnId: allocator.derive.providerTurn({
        driver: CLAUDE_PROVIDER,
        nativeTurnId: `turn:${attempt}`,
      }),
      message: {
        createdBy: "user",
        creationSource: "web",
        messageId: MessageId.make(`steer-${++ordinal}`),
        text: "steer",
        attachments: [],
      },
    });
    return carriesMemory();
  });
  const lifecycle = (state: string) =>
    emit(
      claudeSdkFrame({
        type: "command_lifecycle",
        command_uuid: harness.offeredMessages.at(-1)?.uuid,
        state,
        uuid: `00000000-0000-4000-8000-${String(700 + ++ordinal).padStart(12, "0")}`,
        session_id: WAKE_NATIVE_SESSION,
      }),
    );
  const finish = Effect.fnUntraced(function* (failed = false) {
    yield* emit(
      makeResultFrame({
        uuid: `00000000-0000-4000-8000-${String(800 + ++ordinal).padStart(12, "0")}`,
        result: failed ? "API Error" : "Done",
        ...(failed ? { isError: true, apiErrorStatus: 502, terminalReason: "api_error" } : {}),
      }),
    );
    assert.equal(
      (yield* Queue.take(harness.terminalReceipts)).status,
      failed ? "failed" : "completed",
    );
  });
  return { harness, start, steer, finish, lifecycle, emit, receipts: () => receipts };
});

it.effect("sends a memory snapshot to Claude again only after it changes or clears", () =>
  Effect.gen(function* () {
    const chat = yield* conversation();
    assert.isTrue(yield* chat.start(wp4Memory()));
    yield* chat.lifecycle("started");
    yield* chat.finish();
    assert.isFalse(yield* chat.start(wp4Memory()));
    yield* chat.lifecycle("started");
    // The turn still reads the memory from its history, so the turn keeps its receipt.
    assert.equal(chat.receipts(), 2);
    yield* chat.finish();
    assert.isTrue(yield* chat.start(wp4Memory(3)));
    yield* chat.finish();
    assert.isFalse(yield* chat.start(undefined));
    yield* chat.finish();
    assert.isTrue(yield* chat.start(wp4Memory(3)));
  }).pipe(Effect.scoped, Effect.provide(layerClaudeAdapterTest)),
);

it.effect("sends memory on a steer only when it changed since the turn's prompt", () =>
  Effect.gen(function* () {
    const chat = yield* conversation();
    assert.isTrue(yield* chat.start(wp4Memory()));
    assert.isFalse(yield* chat.steer(wp4Memory()));
    yield* chat.lifecycle("started");
    assert.isTrue(yield* chat.steer(wp4Memory(3)));
    yield* chat.lifecycle("started");
    assert.isFalse(yield* chat.steer(wp4Memory(3)));
    yield* chat.lifecycle("started");
    yield* chat.finish();
    assert.isFalse(yield* chat.start(wp4Memory(3)));
  }).pipe(Effect.scoped, Effect.provide(layerClaudeAdapterTest)),
);

it.effect("resends memory whose steer Claude discarded unread", () =>
  Effect.gen(function* () {
    const chat = yield* conversation();
    yield* chat.start(wp4Memory());
    assert.isTrue(yield* chat.steer(wp4Memory(3)));
    yield* chat.lifecycle("discarded");
    assert.isTrue(yield* chat.steer(wp4Memory(3)));
  }).pipe(Effect.scoped, Effect.provide(layerClaudeAdapterTest)),
);

it.effect("resends memory after a failed turn and after a slash command", () =>
  Effect.gen(function* () {
    const chat = yield* conversation();
    yield* chat.start(wp4Memory());
    yield* chat.finish(true);
    assert.isTrue(yield* chat.start(wp4Memory(), "/help"));
    yield* chat.finish();
    assert.isTrue(yield* chat.start(wp4Memory()));
    yield* chat.finish();
    assert.isFalse(yield* chat.start(wp4Memory()));
  }).pipe(Effect.scoped, Effect.provide(layerClaudeAdapterTest)),
);

it.effect("resends memory after compaction, both mid-turn and on the next turn", () =>
  Effect.gen(function* () {
    const compact = (id: string) =>
      claudeSdkFrame({
        type: "system",
        subtype: "compact_boundary",
        compact_metadata: { trigger: "auto", pre_tokens: 1500, post_tokens: 400 },
        uuid: id,
        session_id: WAKE_NATIVE_SESSION,
      });
    const chat = yield* conversation();
    yield* chat.start(wp4Memory());
    yield* chat.emit(compact("00000000-0000-4000-8000-000000000901"));
    assert.isTrue(yield* chat.steer(wp4Memory()));
    yield* chat.lifecycle("started");
    yield* chat.emit(compact("00000000-0000-4000-8000-000000000902"));
    yield* chat.finish();
    assert.isTrue(yield* chat.start(wp4Memory()));
  }).pipe(Effect.scoped, Effect.provide(layerClaudeAdapterTest)),
);

it.effect("resends memory after a rollback and to a new adapter session", () =>
  Effect.gen(function* () {
    const chat = yield* conversation();
    yield* chat.start(wp4Memory());
    yield* chat.finish();
    yield* chat.harness.runtime.rollbackThread({
      providerThread: chat.harness.providerThread,
      providerThreadTurns: [],
      target: {
        type: "thread_start",
        checkpointId: CheckpointId.make("memory-dedup-rollback"),
        appRunOrdinal: 0,
      },
    });
    assert.isTrue(yield* chat.start(wp4Memory()));
    const restarted = yield* conversation();
    assert.isTrue(yield* restarted.start(wp4Memory()));
  }).pipe(Effect.scoped, Effect.provide(layerClaudeAdapterTest)),
);
