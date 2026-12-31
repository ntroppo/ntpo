import type { ProviderDriverKind } from "@ntpo/contracts";
import type { ProviderAdapterV2TurnInput } from "@ntpo/provider-core/server/ProviderAdapter";
import {
  type ContextLedger,
  memoryContextSignature,
} from "@ntpo/provider-core/server/contextLedger";
import * as MemoryContext from "@ntpo/provider-core/server/memoryContext";
import * as EffectAcpErrors from "effect-acp/errors";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import type * as EffectAcpSchema from "effect-acp/compat";
import type { ActiveAcpTurn } from "./activeTurn.ts";
import type { AcpAdapterV2Flavor } from "./adapterFlavor.ts";
import { acpPostSettleWakeEvidence } from "./wakeEvidence.ts";

// Only post-dispatch output already attributed to the foreground root can acknowledge its prompt.
export const confirmPromptMemory = Effect.fnUntraced(function* (
  context: ActiveAcpTurn,
  notification: EffectAcpSchema.SessionNotification,
  flavor: Pick<AcpAdapterV2Flavor, "extractBackgroundToolMutation">,
) {
  const confirm = context.confirmMemory;
  if (
    confirm === undefined ||
    context.promptSettled ||
    !acpPostSettleWakeEvidence(notification, flavor) ||
    !(yield* Deferred.isDone(context.promptDispatched))
  )
    return;
  if (context.confirmMemory !== confirm) return;
  yield* confirm;
  if (context.confirmMemory === confirm) delete context.confirmMemory;
});

/** Validate the initial selection before returning from startTurn. Each resend gets a fresh selection and receipt. */
export const preparePromptMemory = Effect.fnUntraced(function* (
  input: ProviderAdapterV2TurnInput | undefined,
  driver: ProviderDriverKind,
  ledger: ContextLedger,
  runtimeInstructions: string | undefined,
) {
  const select = MemoryContext.selectSnapshot(input, driver);
  let initial: { snapshot: Effect.Success<typeof select> } | undefined = {
    snapshot: yield* select,
  };
  return Effect.fnUntraced(function* (
    context: ActiveAcpTurn,
    send: (
      memory: ReadonlyArray<EffectAcpSchema.ContentBlock>,
      beforeDispatch: Effect.Effect<ReadonlyArray<EffectAcpSchema.ContentBlock>>,
      runtime: ReadonlyArray<EffectAcpSchema.ContentBlock>,
    ) => Effect.Effect<EffectAcpSchema.PromptResponse, EffectAcpErrors.AcpError>,
  ) {
    const id = context.nativeThreadId;
    const current = ledger.beginDelivery(id);
    const selected = initial
      ? initial.snapshot
      : yield* select.pipe(
          Effect.mapError(() =>
            EffectAcpErrors.AcpRequestError.internalError(
              "Could not prepare NTPO memory for the prompt.",
            ),
          ),
        );
    initial = undefined;
    let snapshot = yield* MemoryContext.admitSelected(input, selected);
    const signature = memoryContextSignature(snapshot);
    if (input && !snapshot && current()) ledger.clearKey(id, "memory");
    const blocks: ReadonlyArray<EffectAcpSchema.ContentBlock> =
      snapshot && ledger.shouldDeliver(id, "memory", signature)
        ? [{ type: "text", text: MemoryContext.memoryContextText(snapshot) }]
        : [];
    const runtime: ReadonlyArray<EffectAcpSchema.ContentBlock> =
      runtimeInstructions && ledger.shouldDeliver(id, "runtimeInstructions", runtimeInstructions)
        ? [{ type: "text", text: runtimeInstructions }]
        : [];
    let confirmed = false;
    const confirm = yield* Effect.cached(
      Effect.suspend(() => {
        confirmed = true;
        if (current()) {
          if (snapshot && signature) ledger.markDelivered(id, "memory", signature);
          if (runtimeInstructions)
            ledger.markDelivered(id, "runtimeInstructions", runtimeInstructions);
        }
        return MemoryContext.deliveryReceipt(input, snapshot);
      }),
    );
    const beforeDispatch = Effect.gen(function* () {
      snapshot = yield* MemoryContext.recheckSnapshot(input, snapshot);
      if (signature && !snapshot && current()) ledger.clearKey(id, "memory");
      // The runtime can signal promptDispatched before the last revocation check finishes.
      context.confirmMemory = confirm;
      return snapshot ? blocks : [];
    });
    return yield* send(blocks, beforeDispatch, runtime).pipe(
      Effect.tap(({ stopReason }) => {
        // An RPC response acknowledges the write even when the agent discards the turn.
        if (
          current() &&
          (stopReason === "cancelled" || stopReason === "error" || stopReason === "refusal")
        )
          ledger.reset(id);
        return confirm;
      }),
      Effect.ensuring(
        Effect.sync(() => {
          if (!confirmed && current()) ledger.reset(id);
          if (context.confirmMemory === confirm) delete context.confirmMemory;
        }),
      ),
    );
  });
});
