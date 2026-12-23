import { ProviderInstanceId } from "./providerInstance.ts";
import * as Schema from "effect/Schema";
import { EnvironmentId, ThreadId, TrimmedNonEmptyString, TurnItemId } from "./baseSchemas.ts";

export const HandoffKind = Schema.Literals([
  "oauth",
  "device_code",
  "terminal",
  "secret",
  "approval",
  "mfa",
]);
export type HandoffKind = typeof HandoffKind.Type;
export const HandoffState = Schema.Literals([
  "pending",
  "opened",
  "completed",
  "declined",
  "expired",
  "cancelled",
  "failed",
]);
export type HandoffState = typeof HandoffState.Type;
export const HandoffActor = Schema.Union([
  Schema.Struct({ type: Schema.Literal("agent"), threadId: ThreadId }),
  Schema.Struct({ type: Schema.Literal("client"), label: TrimmedNonEmptyString }),
  Schema.Struct({ type: Schema.Literal("server") }),
]);
export type HandoffActor = typeof HandoffActor.Type;

export const Handoff = Schema.Struct({
  handoffId: TurnItemId,
  kind: HandoffKind,
  title: TrimmedNonEmptyString,
  reason: Schema.String,
  requestedBy: Schema.Struct({
    threadId: ThreadId,
    providerInstanceId: ProviderInstanceId,
    path: TrimmedNonEmptyString,
  }),
  target: Schema.Struct({ environmentId: EnvironmentId, path: TrimmedNonEmptyString }),
  dedupeKey: Schema.String,
  state: HandoffState,
  expiresAt: Schema.NullOr(Schema.DateTimeUtc),
  createdAt: Schema.DateTimeUtc,
  resolvedAt: Schema.optional(Schema.DateTimeUtc),
  resolvedBy: Schema.optional(TrimmedNonEmptyString),
  resultMessage: Schema.optionalKey(Schema.String),
  actor: HandoffActor,

  apps: Schema.optionalKey(Schema.Array(TrimmedNonEmptyString)),
  computerUseScope: Schema.optionalKey(Schema.Literals(["session", "always", "standing"])),
  computerUseConsentSequence: Schema.optionalKey(Schema.Number),
  computerUseForeground: Schema.optionalKey(
    Schema.Struct({ purpose: TrimmedNonEmptyString, target: Schema.Literal("desktop") }),
  ),
});
export type Handoff = typeof Handoff.Type;

export const HandoffSummary = Schema.Struct({
  handoffId: TurnItemId,
  kind: HandoffKind,
  title: TrimmedNonEmptyString,
  state: HandoffState,
  expiresAt: Schema.NullOr(Schema.DateTimeUtc),
  targetPath: TrimmedNonEmptyString,
});
export type HandoffSummary = typeof HandoffSummary.Type;
export const handoffSummary = (record: Handoff): HandoffSummary => ({
  handoffId: record.handoffId,
  kind: record.kind,
  title: record.title,
  state: record.state,
  expiresAt: record.expiresAt,
  targetPath: record.target.path,
});
export const isHandoffPending = (state: HandoffState) => state === "pending" || state === "opened";
const PROVIDER_SETTINGS_HANDOFF_PATHS: ReadonlySet<string> = new Set([
  "provider.host_sync",
  "provider.settings",
  "provider.setup",
]);

export const isProviderHandoffPath = (path: string) => PROVIDER_SETTINGS_HANDOFF_PATHS.has(path);

export const COMPUTER_USE_GRANT_HANDOFF_PATH = "computer_use.grant";
export const BROWSER_CLAIM_ANSWER_HANDOFF_PATH = "browser_claim.answer";

export const HUB_DEVICE_HANDOFF_PATHS = {
  join: "hub.device_join",
  leave: "hub.device_leave",
  repair: "hub.device_repair",
  move: "hub.device_move",
  routes: "hub.device_routes_update",
} as const;
const HUB_PATHS: ReadonlySet<string> = new Set(Object.values(HUB_DEVICE_HANDOFF_PATHS));
export const isHubDeviceHandoffPath = (path: string) => HUB_PATHS.has(path);

export const CLOUD_AGENT_LAUNCH_HANDOFF_PATH = "cloud_agent.launch";

export const STORAGE_CLEAN_HANDOFF_PATH = "storage.clean";

export const PREVIEW_HANDOFF_PATH = "preview.handoff";

export const isClockedHandoffPath = (path: string) =>
  isProviderHandoffPath(path) ||
  path === BROWSER_CLAIM_ANSWER_HANDOFF_PATH ||
  path === COMPUTER_USE_GRANT_HANDOFF_PATH ||
  isHubDeviceHandoffPath(path) ||
  path === CLOUD_AGENT_LAUNCH_HANDOFF_PATH ||
  path === STORAGE_CLEAN_HANDOFF_PATH ||
  path === PREVIEW_HANDOFF_PATH;

export const endsWithItsRun = (handoff: Pick<Handoff, "kind" | "target">) =>
  handoff.kind === "secret" ||
  (handoff.kind === "approval" &&
    !handoff.target.path.startsWith("ssh.") &&
    !isClockedHandoffPath(handoff.target.path));

export const computerUseGrantLiveUntil = (
  handoff: Pick<Handoff, "state" | "expiresAt" | "target">,
  nowMillis: number,
): number | null =>
  handoff.target.path === COMPUTER_USE_GRANT_HANDOFF_PATH &&
  handoff.state === "completed" &&
  handoff.expiresAt !== null &&
  handoff.expiresAt.epochMilliseconds > nowMillis
    ? handoff.expiresAt.epochMilliseconds
    : null;

export const HandoffHuman = Schema.Struct({
  location: TrimmedNonEmptyString,
  fingerprint: Schema.optional(TrimmedNonEmptyString),
  url: Schema.optional(TrimmedNonEmptyString),
  userCode: Schema.optional(TrimmedNonEmptyString),
  command: Schema.optional(TrimmedNonEmptyString),

  providerSetup: Schema.optional(
    Schema.Struct({
      driver: Schema.optional(TrimmedNonEmptyString),
      instanceId: Schema.optional(ProviderInstanceId),
    }),
  ),
});
export type HandoffHuman = typeof HandoffHuman.Type;
export const HandoffReadInput = Schema.Struct({ threadId: ThreadId, handoffId: TurnItemId });
export type HandoffReadInput = typeof HandoffReadInput.Type;
export const HandoffRespondInput = Schema.Struct({
  ...HandoffReadInput.fields,
  action: Schema.Literals(["opened", "completed", "declined", "cancelled"]),
  computerUseScope: Schema.optionalKey(Schema.Literals(["session", "always"])),
});
export type HandoffRespondInput = typeof HandoffRespondInput.Type;
export const HandoffOpenResult = Schema.Struct({
  handoff: Handoff,
  human: Schema.NullOr(HandoffHuman),
});

export const HandoffWithdrawInput = Schema.Struct({ handoffId: TurnItemId });
export type HandoffWithdrawInput = typeof HandoffWithdrawInput.Type;
export const HandoffWithdrawResult = Schema.Struct({ handoff: HandoffSummary });
export type HandoffWithdrawResult = typeof HandoffWithdrawResult.Type;

export const HandoffErrorReason = Schema.Literals([
  "not_found",
  "expired",
  "conflict",
  "unavailable",
  "limit_reached",
  "invalid_request",
]);
export type HandoffErrorReason = typeof HandoffErrorReason.Type;

export class HandoffError extends Schema.TaggedError<HandoffError>()("HandoffError", {
  reason: HandoffErrorReason,

  outcome: Schema.optionalKey(Schema.Literals(["apply_failed", "apply_unknown"])),

  detail: Schema.optionalKey(Schema.String),
  cause: Schema.optionalKey(Schema.Defect()),
}) {
  override get message() {
    if (this.outcome === "apply_failed")
      return this.detail === undefined
        ? "ntpo could not apply this change."
        : `ntpo could not apply this change: ${this.detail}`;
    if (this.outcome === "apply_unknown")
      return `This change may have been applied${this.detail === undefined ? "" : ` (${this.detail})`}. Check the provider with Diagnose before you approve it again.`;
    if (
      (this.reason === "conflict" || this.reason === "limit_reached") &&
      this.detail !== undefined
    )
      return this.detail;
    return {
      not_found: "This handoff no longer exists.",
      expired: "This handoff expired. Ask for a new one.",
      conflict: "This handoff can no longer accept that action.",
      unavailable: "Could not update the handoff. Try again.",
      limit_reached: "This thread already has three pending handoffs.",
      invalid_request: "This handoff request is not valid.",
    }[this.reason];
  }
}

export const HandoffJson = Handoff.mapFields((fields) => ({
  ...fields,
  expiresAt: Schema.NullOr(Schema.DateTimeUtcFromString),
  createdAt: Schema.DateTimeUtcFromString,
  resolvedAt: Schema.optional(Schema.DateTimeUtcFromString),
}));
