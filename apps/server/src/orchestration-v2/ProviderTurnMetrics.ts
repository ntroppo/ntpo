import type { MemoryContextSnapshot } from "@ntpo/contracts";
import type {
  ProviderAdapterV2SessionRuntime,
  ProviderAdapterV2TurnInput,
} from "@ntpo/provider-core/server/ProviderAdapter";
import * as Effect from "effect/Effect";
import { providerSkillBytes, providerTurnContextReceipt } from "./ProviderTurnContextReceipt.ts";
import { normalizeModelMetricLabel } from "../observability/Attributes.ts";
import { providerTurnDuration, providerTurnsTotal, withMetrics } from "../observability/Metrics.ts";

export const providerTurnMetrics = (driver: string, operation: string, model?: string) =>
  withMetrics({
    counter: providerTurnsTotal,
    ...(operation === "send" ? { timer: providerTurnDuration } : {}),
    attributes: {
      provider: driver,
      operation,
      modelFamily: normalizeModelMetricLabel(model),
    },
  });

type Session = ProviderAdapterV2SessionRuntime;

export function withTurnContextReceipt(
  session: Session,
  attachmentsDir: string,
  expanded: string,
  original: string,
): Session {
  const skillBytes = providerSkillBytes(expanded, original);
  let historyBytes = 0;
  const measure = <T extends Omit<ProviderAdapterV2TurnInput, "message">>(
    send: (input: T) => ReturnType<Session["startTurn"]>,
  ) =>
    Effect.fn("ProviderTurn.measureContext")(function* (input: T) {
      const { canDeliverMemory } = input;
      let memoryBytes = input.memoryContext
        ? Buffer.byteLength(input.memoryContext.renderedText)
        : 0;
      // Observe the adapter's last admission check without refreshing or retaining a snapshot.
      const measured =
        canDeliverMemory === undefined
          ? input
          : {
              ...input,
              canDeliverMemory: (snapshot: MemoryContextSnapshot) =>
                canDeliverMemory(snapshot).pipe(
                  Effect.map((allowed) => {
                    memoryBytes = allowed ? Buffer.byteLength(snapshot.renderedText) : 0;
                    return allowed;
                  }),
                ),
            };
      yield* send(measured);
      const receipt = yield* providerTurnContextReceipt(input, attachmentsDir, {
        memoryBytes,
        historyBytes,
        skillBytes,
      });
      historyBytes = 0;
      yield* Effect.logInfo("orchestration-v2.turn-context-receipt", receipt);
    });
  const { injectHistory, compactThread, resumeInterruptedTurn, resumeTurn } = session;
  return {
    ...session,
    startTurn: measure(session.startTurn),
    ...(compactThread && { compactThread: measure(compactThread) }),
    ...(resumeInterruptedTurn && { resumeInterruptedTurn: measure(resumeInterruptedTurn) }),
    ...(resumeTurn && { resumeTurn: measure(resumeTurn) }),
    ...(injectHistory && {
      injectHistory: (input) =>
        injectHistory(input).pipe(
          Effect.map((injected) => {
            if (injected)
              historyBytes += input.messages.reduce(
                (sum, message) => sum + Buffer.byteLength(message.text),
                Buffer.byteLength(input.context),
              );
            return injected;
          }),
        ),
    }),
  };
}
