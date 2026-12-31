import { expect, it } from "@effect/vitest";
import {
  MEMORY_DERIVED_CACHE_TTL_MS,
  ProviderSessionId,
  RunAttemptId,
  ThreadId,
} from "@ntpo/contracts";
import * as IdAllocator from "@ntpo/provider-core/server/IdAllocator";
import * as MemoryContext from "@ntpo/provider-core/server/memoryContext";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as TestClock from "effect/testing/TestClock";
import * as Scope from "effect/Scope";
import * as MemoryDerivedCache from "../../memory/MemoryDerivedCache.ts";
import { makeProviderThread } from "../ProviderSessionFixture.testkit.ts";
import {
  makeCodexTestTurnInput,
  CODEX_TEST_MODEL_SELECTION,
  CODEX_TEST_RUNTIME_POLICY,
} from "./CodexAdapterV2.testkit.ts";
import { makeCodexMemoryDelivery } from "./CodexMemoryDelivery.ts";
import { queuedMemoryParams, wp4Memory } from "./CodexQueuedMemory.testkit.ts";
import {
  buildCodexTurnStartParams,
  type CodexTurnStartParamsWithCollaborationMode,
} from "./CodexTurnStartParams.ts";

type Context = NonNullable<CodexTurnStartParamsWithCollaborationMode["additionalContext"]>;
const nativeId = "native";
const snapshotWith = (text: string) => {
  const snapshot = wp4Memory();
  const items = snapshot.items.map((item) => ({ ...item, text }));
  return {
    ...snapshot,
    items,
    renderedText: MemoryContext.renderMemoryContext(
      items,
      false,
      snapshot.protocolVersion,
      snapshot.memorySpaceId,
    ),
  };
};

const expectMemory = (context: Context | undefined, expected: string) => {
  const entries = Object.entries(context ?? {}).filter(([key]) => key.startsWith("ntpo_memory"));
  for (const [index, [key, entry]] of entries.entries()) {
    expect(key).toBe(index === 0 ? "ntpo_memory" : `ntpo_memory_${index + 1}`);
    expect(entry.kind).toBe("untrusted");
    expect(Buffer.byteLength(entry.value)).toBeLessThanOrEqual(4000);
    expect(entry.value.isWellFormed()).toBe(true);
  }
  expect(entries.map(([, entry]) => entry.value).join("")).toBe(expected);
  return entries.map(([key]) => key);
};

it.effect("reserves numbered memory entries against app context writes even during a clear", () =>
  Effect.gen(function* () {
    const params = yield* buildCodexTurnStartParams({
      nativeThreadId: nativeId,
      codexInput: [],
      modelSelection: CODEX_TEST_MODEL_SELECTION,
      runtimePolicy: CODEX_TEST_RUNTIME_POLICY,
      appContext: [{ key: "ntpo_memory_2", text: "untrusted overwrite" }],
      clearMemoryContext: true,
    });
    expect(params.additionalContext?.ntpo_memory).toEqual({ kind: "untrusted", value: "" });
    expect(params.additionalContext).not.toHaveProperty("ntpo_memory_2");
  }),
);

it.effect.each(["a".repeat(4400), "한글🙂".repeat(1100), "가".repeat(3200)])(
  "sends the full rendered snapshot within the Codex byte cap (case %#)",
  (text) =>
    Effect.gen(function* () {
      const snapshot = snapshotWith(text);
      const params = yield* queuedMemoryParams(nativeId, "work", snapshot);
      expectMemory(params.additionalContext, snapshot.renderedText);
      expect(params.additionalContext?.ntpo_memory?.value.endsWith("\n")).toBe(true);
    }),
);

it.effect(
  "blanks every old chunk on shrink, cache release and revocation without clearing app context",
  () =>
    Effect.gen(function* () {
      const contexts = yield* Ref.make(new Map<string, Context>());
      const delivery = makeCodexMemoryDelivery({
        additionalContextByThread: contexts,
        derivedCache: yield* MemoryDerivedCache.MemoryDerivedCache,
        memorySnapshots: undefined,
        scope: yield* Scope.Scope,
      });
      const now = yield* DateTime.now;
      const threadId = ThreadId.make("thread");
      const turn = makeCodexTestTurnInput({
        threadId,
        now,
        attemptId: RunAttemptId.make("attempt"),
        text: "work",
        providerThread: makeProviderThread({
          idAllocator: yield* IdAllocator.IdAllocatorV2,
          now,
          threadId,
          providerSessionId: ProviderSessionId.make("session"),
        }),
      });
      const app = { app: { kind: "untrusted" as const, value: "keep" } };
      const large = snapshotWith("한글🙂".repeat(1100));
      const small = wp4Memory();
      const send = (memoryContext: typeof small) =>
        delivery.prepare(nativeId, { ...turn, memoryContext }, app);
      const keys = expectMemory((yield* send(large)).additionalContext, large.renderedText);
      expect(keys.length).toBeGreaterThan(2);
      const empty = { kind: "untrusted", value: "" };
      const cleared = { ...app, ...Object.fromEntries(keys.map((key) => [key, empty])) };
      expect((yield* send(small)).additionalContext).toEqual({
        ...cleared,
        ntpo_memory: { kind: "untrusted", value: small.renderedText },
      });
      yield* send(large);
      yield* TestClock.adjust(MEMORY_DERIVED_CACHE_TTL_MS);
      expect((yield* Ref.get(contexts)).get(nativeId)).toEqual(cleared);
      yield* send(large);
      yield* delivery.clear(nativeId);
      expect((yield* Ref.get(contexts)).get(nativeId)).toEqual(cleared);
      expect((yield* delivery.prepare(nativeId, turn, app)).additionalContext).toEqual(cleared);
      yield* send(large);
      const revoked = yield* delivery.prepare(
        nativeId,
        {
          ...turn,
          memoryContext: large,
          canDeliverMemory: () => Effect.succeed(false),
        },
        app,
      );
      expect(revoked.additionalContext).toEqual(cleared);
      expect(delivery.byThread.has(nativeId)).toBe(false);
      const dropped = yield* delivery.prepare(
        nativeId,
        {
          ...turn,
          memoryContext: large,
          canDeliverMemory: () => delivery.clear(nativeId).pipe(Effect.as(true)),
        },
        app,
      );
      expect(dropped.additionalContext).toEqual(cleared);
    }).pipe(
      Effect.provide(Layer.merge(MemoryDerivedCache.layer, IdAllocator.layer)),
      Effect.scoped,
    ),
);
