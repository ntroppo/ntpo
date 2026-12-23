import {
  ntpoBotHomeReadBack,
  ntpoBotSupportUnknown,
  pickNtpoBotEnvironment,
  resolveNtpoBotAvailability,
  resolveNtpoBotAvailabilityBeforeEnsure,
  resolveNtpoBotHomeSelection,
  type NtpoBotAvailability,
  type NtpoBotEnsureState,
  type NtpoBotEnsureMachine,
  type NtpoBotEnvironmentInput,
  type NtpoBotRef,
  type NtpoBotSendQueue,
} from "@ntpo/client-runtime/ntpoBot";
import type { EnvironmentId } from "@ntpo/contracts";
import { create } from "zustand";

import type { NtpoBotDraftAttachment } from "./ntpoBotAttachments";
import type { NtpoBotChannelPort } from "./ntpoBotChannelPort";

export interface NtpoBotSession {
  readonly homeKey: string;
  readonly notHome: { readonly homeKey: string; readonly settingsSnapshot: object | null } | null;
  readonly connected: boolean;
  readonly capability: boolean;
  readonly generation: number;
  readonly machine: NtpoBotEnsureMachine;
  readonly port: NtpoBotChannelPort | null;
  readonly canOperate: boolean;
  readonly legacyAutoRetried: boolean;
  readonly queue: NtpoBotSendQueue<NtpoBotDraftAttachment>;
  /** Conversation threads of member bots a chat here confirmed active; their messages may send. */
  readonly members: ReadonlySet<string>;
}

/** One ensure and send queue per environment, outliving every view that reads it. */
export const useNtpoBotSessions = create<{
  sessions: ReadonlyMap<EnvironmentId, NtpoBotSession>;
  revision: number;
}>(() => ({ sessions: new Map(), revision: 0 }));

export function updateNtpoBotSession(environmentId: EnvironmentId, session: NtpoBotSession) {
  useNtpoBotSessions.setState((state) => ({
    sessions: new Map(state.sessions).set(environmentId, session),
  }));
}

export function ntpoBotHomeKey(home: ReturnType<typeof resolveNtpoBotHomeSelection>): string {
  return !home.supported
    ? "legacy"
    : home.resolution.state === "claimed"
      ? `${home.resolution.claim.environmentId}:${home.resolution.claim.claimedAt}:${home.resolution.claim.claimId}`
      : home.resolution.state;
}

/** An ensure may start only once the home server holds the winning claim. */
export function ntpoBotHomeReady(home: ReturnType<typeof resolveNtpoBotHomeSelection>): boolean {
  return !home.supported || ntpoBotHomeReadBack(home);
}

/** A not_home refusal holds the ensure until the claim or the server's settings change. */
export function ntpoBotNotHomeHolds(
  session: NtpoBotSession | undefined,
  homeKey: string,
  settingsSnapshot: object | null,
): boolean {
  return (
    session?.notHome != null &&
    session.notHome.homeKey === homeKey &&
    session.notHome.settingsSnapshot === settingsSnapshot
  );
}

export function ntpoBotEnabled(
  port: NtpoBotChannelPort | null,
  environment: NtpoBotEnvironmentInput | null,
): boolean {
  return (
    port !== null &&
    (environment?.supportsChannelLedger === true || ntpoBotSupportUnknown(environment))
  );
}

/** Whether this client offers ntpo bot at all, given the machines it sees. */
export function ntpoBotEnabledFor(
  port: NtpoBotChannelPort | null,
  environments: ReadonlyArray<NtpoBotEnvironmentInput>,
  home: ReturnType<typeof resolveNtpoBotHomeSelection>,
  environment: NtpoBotEnvironmentInput | null,
): boolean {
  return home.supported
    ? port !== null &&
        (home.resolution.state === "claimed" ||
          environments.some((entry) => entry.supportsChannelLedger))
    : ntpoBotEnabled(port, environment);
}

type MainAvailabilityInput = {
  readonly port: NtpoBotChannelPort | null;
  readonly environments: ReadonlyArray<NtpoBotEnvironmentInput>;
  readonly botRef: NtpoBotRef | null;
  readonly session: NtpoBotSession | undefined;
};

/** The ensure recorded for the current connection; idle when there is none. */
function recordedEnsure(
  { port, session }: MainAvailabilityInput,
  homeKey: string,
  environment: NtpoBotEnvironmentInput | null,
): NtpoBotEnsureState {
  return session?.connected === environment?.connected &&
    session?.capability === environment?.supportsChannelLedger &&
    session?.port === port &&
    session.homeKey === homeKey
    ? session.machine.ensure
    : { state: "idle" };
}

/** The main bot's availability: what enables its chat, its Home button and its Home panel. */
export function ntpoBotMainAvailability(input: MainAvailabilityInput): NtpoBotAvailability {
  const { port, environments, botRef } = input;
  const home = resolveNtpoBotHomeSelection(environments, botRef);
  const environment = pickNtpoBotEnvironment(environments, botRef);
  if (!ntpoBotEnabledFor(port, environments, home, environment)) return { kind: "unsupported" };
  return resolveNtpoBotAvailability({
    environments,
    botRef,
    ensure: recordedEnsure(input, ntpoBotHomeKey(home), environment),
  });
}

/**
 * The computer whose bot Home governs Threads: its Home is openable, or will be once its chat
 * confirms the bot. Everything before the ensure is checked in every state, including the Home
 * read-back and a held not_home refusal; only then does an ensure not started, in flight or
 * confirmed pass. Failed and legacy_active do not.
 */
export function ntpoBotGoverningEnvironmentId(input: MainAvailabilityInput): EnvironmentId | null {
  const { port, environments, botRef, session } = input;
  const home = resolveNtpoBotHomeSelection(environments, botRef);
  const environment = pickNtpoBotEnvironment(environments, botRef);
  if (!ntpoBotEnabledFor(port, environments, home, environment)) return null;
  const before = resolveNtpoBotAvailabilityBeforeEnsure({ environments, botRef });
  if (before.kind !== "ensure") return null;
  const homeKey = ntpoBotHomeKey(home);
  if (
    !ntpoBotHomeReady(home) ||
    ntpoBotNotHomeHolds(session, homeKey, environment?.settingsSnapshot ?? null)
  )
    return null;
  const ensure = recordedEnsure(input, homeKey, environment);
  if (ensure.state === "idle" || ensure.state === "pending") return before.environmentId;
  return resolveNtpoBotAvailability({ environments, botRef, ensure }).kind === "ready"
    ? before.environmentId
    : null;
}
