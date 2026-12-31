import { MemoryContextSnapshot, type RunId, type ThreadId } from "@ntpo/contracts";
import * as MemoryContext from "@ntpo/provider-core/server/memoryContext";
import type * as ProviderAdapter from "@ntpo/provider-core/server/ProviderAdapter";
import * as Effect from "effect/Effect";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import type * as CodexSchema from "effect-codex-app-server/schema";

import type * as MemoryDerivedCache from "../../memory/MemoryDerivedCache.ts";
import type * as MemorySnapshot from "../../memory/MemorySnapshot.ts";

const encodeMemorySnapshot = Schema.encodeSync(Schema.fromJsonString(MemoryContextSnapshot));

type Context = Record<string, CodexSchema.V2TurnStartParams__AdditionalContextEntry>;
const entryLimit = 4_000;
export const isCodexMemoryKey = (key: string) => /^ntpo_memory(?:_\d+)?$/.test(key);

export function codexMemoryEntries(text: string | undefined, previous?: Context) {
  const entries: Context = {};
  // Codex retains omitted keys, including suffixes from a longer snapshot.
  for (const key of Object.keys(previous ?? {})) {
    if (isCodexMemoryKey(key)) entries[key] = { kind: "untrusted", value: "" };
  }
  if (text === undefined) return entries;
  if (Buffer.byteLength(text) <= entryLimit) {
    entries.ntpo_memory = { kind: "untrusted", value: text };
    return entries;
  }
  const bytes = Buffer.from(text);
  let start = 0;
  let index = 1;
  while (start < bytes.length) {
    let end = Math.min(start + entryLimit, bytes.length);
    if (end < bytes.length) {
      const newline = bytes.subarray(start, end).lastIndexOf(10);
      if (newline >= 0) end = start + newline + 1;
      else {
        // Back up over UTF-8 continuation bytes when a single line exceeds the cap.
        while ((bytes.readUInt8(end) & 0xc0) === 0x80) end--;
      }
    }
    const key = index === 1 ? "ntpo_memory" : `ntpo_memory_${index}`;
    entries[key] = { kind: "untrusted", value: bytes.toString("utf8", start, end) };
    start = end;
    index++;
  }
  return entries;
}

interface DeliveredMemory {
  readonly snapshot: NonNullable<ProviderAdapter.ProviderAdapterV2TurnInput["memoryContext"]>;
  readonly threadId: ThreadId;
  readonly runId: RunId;
  readonly generation: number;
  unregister?: Effect.Effect<void>;
}

/**
 * The ntpo memory snapshot each native Codex thread was last given. Its body is held in the derived
 * cache, which can release it; the thread's additionalContext then keeps empty memory entries.
 */
export const makeCodexMemoryDelivery = (deps: {
  readonly additionalContextByThread: Ref.Ref<Map<string, Context>>;
  readonly derivedCache: MemoryDerivedCache.MemoryDerivedCache["Service"];
  readonly memorySnapshots: MemorySnapshot.MemorySnapshot["Service"] | undefined;
  readonly scope: Scope.Scope;
}) => {
  const byThread = new Map<string, DeliveredMemory>();
  let generation = 0;
  const drop = Effect.fn("CodexMemoryDelivery.drop")(function* (nativeId: string) {
    byThread.delete(nativeId);
    yield* Ref.update(deps.additionalContextByThread, (current) => {
      const context = current.get(nativeId);
      if (!context || !Object.keys(context).some(isCodexMemoryKey)) return current;
      return new Map(current).set(nativeId, {
        ...context,
        ...codexMemoryEntries(undefined, context),
      });
    });
  });
  const clear = Effect.fn("CodexMemoryDelivery.clear")(function* (
    nativeId: string,
    appThreadId?: ThreadId,
  ) {
    const selected = byThread.get(nativeId);
    if (selected?.unregister) yield* selected.unregister;
    yield* drop(nativeId);
    if (appThreadId && deps.memorySnapshots) yield* deps.memorySnapshots.invalidate(appThreadId);
  });
  const retain = Effect.fnUntraced(function* (
    nativeId: string,
    snapshot: MemoryContextSnapshot,
    turnInput: ProviderAdapter.ProviderAdapterV2TurnInput,
  ) {
    const selected: DeliveredMemory = {
      snapshot,
      threadId: turnInput.threadId,
      runId: turnInput.runId,
      generation: ++generation,
    };
    byThread.set(nativeId, selected);
    selected.unregister = yield* deps.derivedCache
      .retain({
        // Snapshot encoding plus its rendered additionalContext copy.
        bytes:
          Buffer.byteLength(encodeMemorySnapshot(snapshot)) +
          Buffer.byteLength(snapshot.renderedText),
        release: Effect.gen(function* () {
          if (byThread.get(nativeId) === selected) yield* drop(nativeId);
        }),
      })
      .pipe(Effect.provideService(Scope.Scope, deps.scope));
    return selected;
  });
  const prepare = Effect.fnUntraced(function* (
    nativeId: string,
    turn: ProviderAdapter.ProviderAdapterV2TurnInput,
    context: Context | undefined,
  ) {
    yield* clear(nativeId);
    const selected = yield* MemoryContext.selectSnapshot(turn, turn.providerThread.driver);
    const owner = selected && (yield* retain(nativeId, selected, turn));
    const admitted = yield* MemoryContext.admitSelected(turn, selected);
    // A clear or eviction during admission must not put the released body back into context.
    const current = owner && byThread.get(nativeId) === owner;
    const snapshot = current ? admitted : undefined;
    if (current && !snapshot) yield* clear(nativeId);
    const previous = (yield* Ref.get(deps.additionalContextByThread)).get(nativeId);
    const entries = codexMemoryEntries(snapshot?.renderedText, previous);
    const additionalContext = Object.keys(entries).length ? { ...context, ...entries } : context;
    yield* Ref.update(deps.additionalContextByThread, (current) => {
      const next = new Map(current);
      if (additionalContext) next.set(nativeId, additionalContext);
      else next.delete(nativeId);
      return next;
    });
    return { additionalContext, receipt: MemoryContext.deliveryReceipt(turn, snapshot) };
  });
  return { byThread, generation: () => generation, clear, retain, prepare };
};
