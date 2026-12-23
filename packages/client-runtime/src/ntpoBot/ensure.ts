import type { NtpoBotEnsureState, NtpoBotRef } from "./availability.ts";

/**
 * Asking the server for its ntpo bot, kept honest across reconnects. Every
 * request gets a token; only the answer to the request still pending counts.
 * A new connection generation or a retry voids whatever was in flight.
 */
export interface NtpoBotEnsureMachine {
  readonly generation: string | null;
  readonly token: number;
  readonly pending: number | null;
  readonly ensure: NtpoBotEnsureState;
}

export type NtpoBotEnsureResult =
  | { readonly kind: "confirmed"; readonly bot: NtpoBotRef }
  | { readonly kind: "legacy_active" }
  | { readonly kind: "failed"; readonly message?: string };

/** The connection dropped. The bot's chat names the bot instead of showing this message. */
export class NtpoBotUnreachable extends Error {
  readonly _tag = "NtpoBotUnreachable";
  constructor() {
    super("The connection dropped. Try again when it reconnects.");
  }
}

/** A failed ensure's stored text, or nothing when the chat should name the bot itself. */
export function ntpoBotEnsureFailure(error: unknown): { readonly message?: string } {
  if (error instanceof NtpoBotUnreachable || !(error instanceof Error) || error.message === "")
    return {};
  return { message: error.message };
}

export const initialNtpoBotEnsure: NtpoBotEnsureMachine = {
  generation: null,
  token: 0,
  pending: null,
  ensure: { state: "idle" },
};

/** A different machine, connection or capability starts over. */
export function syncNtpoBotEnsure(
  machine: NtpoBotEnsureMachine,
  generation: string | null,
): NtpoBotEnsureMachine {
  if (machine.generation === generation) return machine;
  return { generation, token: machine.token + 1, pending: null, ensure: { state: "idle" } };
}

/** Starts a request and returns the token its answer must carry. */
export function startNtpoBotEnsure(machine: NtpoBotEnsureMachine): {
  readonly machine: NtpoBotEnsureMachine;
  readonly token: number;
} {
  const token = machine.token + 1;
  return { machine: { ...machine, token, pending: token, ensure: { state: "pending" } }, token };
}

/** Voids anything in flight so the next start asks again. */
export function retryNtpoBotEnsure(machine: NtpoBotEnsureMachine): NtpoBotEnsureMachine {
  return { ...machine, token: machine.token + 1, pending: null, ensure: { state: "idle" } };
}

/** Applies an answer only when it belongs to the request still pending. */
export function settleNtpoBotEnsure(
  machine: NtpoBotEnsureMachine,
  token: number,
  result: NtpoBotEnsureResult,
): NtpoBotEnsureMachine {
  if (machine.pending === null || machine.pending !== token) return machine;
  const ensure: NtpoBotEnsureState =
    result.kind === "confirmed"
      ? { state: "confirmed", bot: result.bot }
      : result.kind === "legacy_active"
        ? { state: "legacy_active" }
        : {
            state: "failed",
            ...(result.message === undefined ? {} : { message: result.message }),
          };
  return { ...machine, pending: null, ensure };
}
