import {
  compareNtpoBotHomeClaims,
  type EnvironmentId,
  type ExecutionEnvironmentCapabilities,
  type ThreadId,
} from "@ntpo/contracts";
import { SESSION_ENDED_STEP } from "../connection/diagnosis.ts";
import { pickNtpoBotHomeCandidate, resolveNtpoBotHome, type NtpoBotHomeTarget } from "./home.ts";

export interface NtpoBotEnvironmentInput {
  readonly environmentId: EnvironmentId;
  readonly connected: boolean;
  readonly supportsChannelLedger: boolean;

  readonly supportsBotStatus?: boolean;
  readonly primary: boolean;
  readonly label?: string;
  readonly homeTarget?: NtpoBotHomeTarget;
  readonly settingsSnapshot?: object | null;

  readonly refused?: boolean;

  readonly sessionEnded?: boolean;
}

export interface NtpoBotRef {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}

export type NtpoBotEnsureState =
  | { readonly state: "idle" }
  | { readonly state: "pending" }
  | { readonly state: "confirmed"; readonly bot: NtpoBotRef }
  | { readonly state: "legacy_active" }
  | { readonly state: "failed"; readonly message?: string };

export type NtpoBotAvailability =
  | { readonly kind: "unsupported" }
  | {
      readonly kind: "offline";
      readonly environmentId: EnvironmentId;
      readonly refused?: undefined;
    }
  | {
      readonly kind: "offline";
      readonly environmentId: EnvironmentId;
      readonly refused: true;
      readonly label: string;
      readonly sessionEnded?: true;
    }
  | {
      readonly kind: "home_offline";
      readonly known: boolean;
      readonly environmentId: EnvironmentId;
      readonly label: string;
      readonly refused?: true;
      readonly sessionEnded?: true;
    }
  | { readonly kind: "connecting"; readonly environmentId: EnvironmentId }
  | { readonly kind: "legacy_active"; readonly environmentId: EnvironmentId }
  | { readonly kind: "error"; readonly environmentId: EnvironmentId; readonly message?: string }
  | { readonly kind: "ready"; readonly bot: NtpoBotRef };

export function ntpoBotRefusedBy(availability: NtpoBotAvailability): string | null {
  return (availability.kind === "offline" || availability.kind === "home_offline") &&
    availability.refused === true
    ? availability.label
    : null;
}

export function ntpoBotRefusalStep(availability: NtpoBotAvailability): string | null {
  return ntpoBotRefusedBy(availability) !== null &&
    "sessionEnded" in availability &&
    availability.sessionEnded === true
    ? SESSION_ENDED_STEP
    : null;
}

export const ntpoBotRefusedText = (label: string) => `ntpo on ${label} did not accept this device`;

const environmentLabel = (entry: NtpoBotEnvironmentInput) => entry.label ?? entry.environmentId;

function offlineOn(entry: NtpoBotEnvironmentInput): NtpoBotAvailability {
  return entry.refused === true
    ? {
        kind: "offline",
        environmentId: entry.environmentId,
        refused: true,
        label: environmentLabel(entry),
        ...(entry.sessionEnded === true ? { sessionEnded: true as const } : {}),
      }
    : { kind: "offline", environmentId: entry.environmentId };
}

export function resolveNtpoBotHomeSelection(
  environments: ReadonlyArray<NtpoBotEnvironmentInput>,
  botRef: NtpoBotRef | null,
) {
  const targets = environments.flatMap((entry) => (entry.homeTarget ? [entry.homeTarget] : []));
  const resolution = resolveNtpoBotHome({ targets });
  const primary = environments.find((entry) => entry.primary);
  const candidateId = pickNtpoBotHomeCandidate({
    targets,
    knownBotEnvironmentId: botRef?.environmentId ?? null,
    primaryEnvironmentId: primary?.environmentId ?? null,
  });

  const legacyPrimary =
    resolution.state !== "claimed" &&
    candidateId === null &&
    primary?.supportsChannelLedger === true &&
    primary.homeTarget?.supportsHome !== true;
  const supported = !legacyPrimary && targets.some((target) => target.supportsHome);
  return { targets, supported, resolution, candidateId };
}

export function ntpoBotSupportUnknown(environment: NtpoBotEnvironmentInput | null): boolean {
  return environment?.homeTarget !== undefined && !environment.homeTarget.settingsLoaded;
}

export function ntpoBotHomeReadBack(
  selection: Pick<ReturnType<typeof resolveNtpoBotHomeSelection>, "targets" | "resolution">,
): boolean {
  const { resolution } = selection;
  if (resolution.state !== "claimed") return false;
  const home = selection.targets.find(
    (target) => target.environmentId === resolution.claim.environmentId,
  )?.home;
  return (
    home != null &&
    home.environmentId === resolution.claim.environmentId &&
    compareNtpoBotHomeClaims(home, resolution.claim) === 0
  );
}

export function pickNtpoBotEnvironment(
  environments: ReadonlyArray<NtpoBotEnvironmentInput>,
  botRef: NtpoBotRef | null,
): NtpoBotEnvironmentInput | null {
  const { supported, resolution, candidateId } = resolveNtpoBotHomeSelection(environments, botRef);
  if (supported) {
    const environmentId =
      resolution.state === "claimed" ? resolution.claim.environmentId : candidateId;
    return environments.find((entry) => entry.environmentId === environmentId) ?? null;
  }
  if (botRef !== null) {
    const known = environments.find((entry) => entry.environmentId === botRef.environmentId);
    if (known) return known;
  }
  return (
    environments.find((entry) => entry.primary) ??
    environments.find((entry) => entry.supportsChannelLedger) ??
    null
  );
}

export function resolveNtpoBotAvailabilityBeforeEnsure(input: {
  readonly environments: ReadonlyArray<NtpoBotEnvironmentInput>;
  readonly botRef: NtpoBotRef | null;
}): NtpoBotAvailability | { readonly kind: "ensure"; readonly environmentId: EnvironmentId } {
  const { supported, resolution, candidateId } = resolveNtpoBotHomeSelection(
    input.environments,
    input.botRef,
  );
  if (supported) {
    if (resolution.state === "claimed" && !resolution.homeConnected) {
      const environmentId = resolution.claim.environmentId;
      const home = resolution.homeKnown
        ? input.environments.find((entry) => entry.environmentId === environmentId)
        : undefined;
      return {
        kind: "home_offline",
        known: resolution.homeKnown,
        environmentId,
        label: home
          ? environmentLabel(home)
          : resolution.homeKnown
            ? environmentId
            : environmentId.slice(0, 8),
        ...(home?.refused === true ? { refused: true as const } : {}),
        ...(home?.refused === true && home.sessionEnded === true
          ? { sessionEnded: true as const }
          : {}),
      };
    }
    if (resolution.state !== "claimed") {
      const primary = input.environments.find((entry) => entry.primary);

      if (candidateId === null && primary?.connected && primary.homeTarget?.settingsLoaded)
        return { kind: "unsupported" };
      const environmentId =
        candidateId ??
        primary?.environmentId ??
        input.environments.find((entry) => entry.homeTarget?.supportsHome)?.environmentId;
      if (environmentId === undefined) return { kind: "unsupported" };
      const waitingOn = input.environments.find((entry) => entry.environmentId === environmentId);
      return waitingOn?.connected === false
        ? offlineOn(waitingOn)
        : { kind: "connecting", environmentId };
    }
  }
  const environment = pickNtpoBotEnvironment(input.environments, input.botRef);
  if (environment === null) return { kind: "unsupported" };
  const { environmentId } = environment;
  if (!environment.supportsChannelLedger) {
    if (!ntpoBotSupportUnknown(environment)) return { kind: "unsupported" };
    return environment.connected ? { kind: "connecting", environmentId } : offlineOn(environment);
  }
  if (!environment.connected) return offlineOn(environment);
  return { kind: "ensure", environmentId };
}

export function resolveNtpoBotAvailability(input: {
  readonly environments: ReadonlyArray<NtpoBotEnvironmentInput>;
  readonly botRef: NtpoBotRef | null;
  readonly ensure: NtpoBotEnsureState;
}): NtpoBotAvailability {
  const before = resolveNtpoBotAvailabilityBeforeEnsure(input);
  if (before.kind !== "ensure") return before;
  const { environmentId } = before;
  switch (input.ensure.state) {
    case "legacy_active":
      return { kind: "legacy_active", environmentId };
    case "failed":
      return {
        kind: "error",
        environmentId,
        ...(input.ensure.message === undefined ? {} : { message: input.ensure.message }),
      };
    case "confirmed":
      return input.ensure.bot.environmentId === environmentId
        ? { kind: "ready", bot: input.ensure.bot }
        : { kind: "connecting", environmentId };
    default:
      return { kind: "connecting", environmentId };
  }
}

export function canSendToNtpoBot(availability: NtpoBotAvailability, canOperate: boolean): boolean {
  return availability.kind === "ready" && canOperate;
}

export function environmentSupportsChannelLedger(
  capabilities: ExecutionEnvironmentCapabilities | undefined,
): boolean {
  return capabilities?.channelLedger === true;
}

export type NtpoBotRemoval = "archived" | "deleted" | "unchecked" | null;

export function resolveNtpoBotRemoval(input: {
  readonly shell: object | null;
  readonly shellSeen: boolean;

  readonly archived: boolean | null;
  readonly bootstrapped: boolean;
  readonly confirmedHere: boolean;
}): NtpoBotRemoval {
  if (
    input.shell !== null ||
    !input.bootstrapped ||
    !input.confirmedHere ||
    input.archived === null
  )
    return null;
  if (input.archived) return "archived";
  return input.shellSeen ? "deleted" : null;
}
