import { ManagedRelay, relayRequestFailureDetail } from "@ntpo/client-runtime/relay";
import * as Schema from "effect/Schema";

const isRequestFailed = Schema.is(ManagedRelay.ManagedRelayRequestFailedError);
const isRequestTimeout = Schema.is(ManagedRelay.ManagedRelayRequestTimeoutError);

export function relayFailureReason(cause: unknown): string | null {
  for (let current = cause, depth = 0; current instanceof Error && depth < 4; depth += 1) {
    if (isRequestTimeout(current)) return "ntpo Connect timed out. Try again.";
    if (isRequestFailed(current)) {
      if (current.transportFailed) return "Could not reach ntpo Connect. Check your network.";
      if (current.relayError) {
        return current.relayError._tag === "RelayInternalError"
          ? "ntpo Connect is unavailable. Try again."
          : relayRequestFailureDetail(current);
      }
      if (current.status === 504) return "ntpo Connect timed out. Try again.";
      if ((current.status ?? 0) >= 500) return "ntpo Connect is unavailable. Try again.";
      return relayRequestFailureDetail(current);
    }
    current = current.cause;
  }
  return null;
}
