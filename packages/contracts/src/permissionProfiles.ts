import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { NonNegativeInt, PositiveInt, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { RuntimeMode } from "./providerPolicy.ts";

export const PermissionCapability = Schema.Literals([
  "threads.launch",
  "threads.remote",
  "worktree.create",
  "pr.open",
  "pr.merge",
  "hub.manage",
  "cloud.launch",
  "boat.start",
  "settings.write",
  "goals.apply",
  "providers.manage",
  "workspace.write",
  "terminal.operate",
]);
export type PermissionCapability = typeof PermissionCapability.Type;

export const PermissionProfile = Schema.Struct({
  id: TrimmedNonEmptyString,
  runtimeModeCeiling: RuntimeMode,
  capabilities: Schema.Array(PermissionCapability),
  hosts: Schema.optionalKey(Schema.Array(TrimmedNonEmptyString)),
  maxLanes: NonNegativeInt,
  maxTurns: Schema.optionalKey(PositiveInt),
  maxWallClockMs: Schema.optionalKey(PositiveInt),
});
export type PermissionProfile = typeof PermissionProfile.Type;

const worker = ["threads.launch", "worktree.create", "pr.open"] as const;
const manager = [...worker, "threads.remote", "goals.apply"] as const;
export const BUILTIN_PERMISSION_PROFILES: Readonly<Record<string, PermissionProfile>> = {
  observer: {
    id: "observer",
    runtimeModeCeiling: "approval-required",
    capabilities: [],
    maxLanes: 0,
  },
  worker: { id: "worker", runtimeModeCeiling: "auto", capabilities: worker, maxLanes: 3 },
  manager: { id: "manager", runtimeModeCeiling: "full-access", capabilities: manager, maxLanes: 6 },
  "merge-manager": {
    id: "merge-manager",
    runtimeModeCeiling: "full-access",
    capabilities: [...manager, "pr.merge"],
    maxLanes: 6,
  },
  owner: {
    id: "owner",
    runtimeModeCeiling: "full-access",
    capabilities: [
      "threads.launch",
      "threads.remote",
      "worktree.create",
      "pr.open",
      "pr.merge",
      "hub.manage",
      "cloud.launch",
      "boat.start",
      "settings.write",
      "goals.apply",
      "providers.manage",
    ],
    maxLanes: 32,
  },
};

const DEFAULT_NTPOCLAW_PROFILE = "owner";

export const NtpoclawSettings = Schema.Struct({
  enabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  defaultProfile: TrimmedNonEmptyString.pipe(
    Schema.withDecodingDefault(Effect.succeed(DEFAULT_NTPOCLAW_PROFILE)),
  ),
  profiles: Schema.Record(TrimmedNonEmptyString, PermissionProfile).pipe(
    Schema.withDecodingDefault(Effect.succeed(BUILTIN_PERMISSION_PROFILES)),
  ),
  /**
   * When a person last changed this policy, on whichever connected machine they changed it. The
   * policy applies fleet-wide, so the newest stamp wins on every host it syncs to. Absent means
   * the policy was never deliberately set here.
   */
  updatedAt: Schema.optionalKey(Schema.String),
}).check(
  Schema.makeFilter((settings) => {
    // The settings file stores only what differs from the defaults, and encoding checks that
    // sparse copy, so an absent key means the default it decodes to.
    const stored: Partial<typeof settings> = settings;
    const profiles = stored.profiles ?? BUILTIN_PERMISSION_PROFILES;
    return profiles[stored.defaultProfile ?? DEFAULT_NTPOCLAW_PROFILE] !== undefined &&
      Object.entries(profiles).every(([id, profile]) => id === profile.id)
      ? undefined
      : "Profile keys must match their ids and defaultProfile must name a stored profile.";
  }),
);
export type NtpoclawSettings = typeof NtpoclawSettings.Type;

export const NtpoclawSettingsPatch = Schema.Struct({
  enabled: Schema.optionalKey(Schema.Boolean),
  defaultProfile: Schema.optionalKey(TrimmedNonEmptyString),
  profiles: Schema.optionalKey(Schema.Record(TrimmedNonEmptyString, PermissionProfile)),
  updatedAt: Schema.optionalKey(Schema.String),
});

export const NtpoclawFleetPolicy = Schema.Struct({
  enabled: Schema.Boolean,
  defaultProfile: TrimmedNonEmptyString,
  profiles: Schema.Record(TrimmedNonEmptyString, PermissionProfile),
  updatedAt: Schema.optionalKey(Schema.String),
});
export type NtpoclawFleetPolicy = typeof NtpoclawFleetPolicy.Type;

const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : value !== null && typeof value === "object"
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
        )
      : value;

/** What a ntpoclaw policy enforces, ignoring its stamp and key order; equal on every host that applied it. */
export const ntpoclawPolicyContent = (
  policy: Pick<NtpoclawFleetPolicy, "enabled" | "defaultProfile" | "profiles">,
): string =>
  JSON.stringify(
    canonical({
      enabled: policy.enabled,
      defaultProfile: policy.defaultProfile,
      profiles: policy.profiles,
    }),
  );

export const NtpoNtpoclawSyncInput = Schema.Struct({ policy: NtpoclawFleetPolicy });
export type NtpoNtpoclawSyncInput = typeof NtpoNtpoclawSyncInput.Type;
/** The receiver's policy after the exchange, so the sender can adopt a newer one. */
export const NtpoNtpoclawSyncResult = Schema.Struct({ policy: NtpoclawFleetPolicy });
export type NtpoNtpoclawSyncResult = typeof NtpoNtpoclawSyncResult.Type;

/**
 * Whether a connected host runs the launcher's ntpoclaw policy: `applied` once it holds the same
 * policy, `pending` while it has not answered, `outdated` when its ntpo predates fleet sync.
 */
export const NtpoclawHostSyncState = Schema.Literals(["applied", "pending", "outdated"]);
export type NtpoclawHostSyncState = typeof NtpoclawHostSyncState.Type;
export const NtpoclawHostSync = Schema.Struct({
  state: NtpoclawHostSyncState,
  message: Schema.optional(Schema.String),
});
export type NtpoclawHostSync = typeof NtpoclawHostSync.Type;

/**
 * On a launch or send that forwarded a ntpoclaw ceiling to a host that has not yet shown it
 * enforces one. The call went through anyway, so this only tells the caller the ceiling may not
 * bind there until that host's sync is applied.
 */
export const NtpoclawCeilingAdvice = Schema.Struct({
  enforcement: Schema.Literal("unconfirmed"),
  host: Schema.String,
  sync: NtpoclawHostSync,
  message: Schema.String,
});
export type NtpoclawCeilingAdvice = typeof NtpoclawCeilingAdvice.Type;

export const PermissionProfileView = Schema.Struct({
  enabled: Schema.Boolean,
  profile: PermissionProfile,
  runtimeMode: RuntimeMode,
});
export type PermissionProfileView = typeof PermissionProfileView.Type;

/** ntpoclaw launch presets (design §8.3). Each launches under the stored profile it names. */
export const NtpoclawRole = Schema.Literals([
  "supervisor",
  "domain-manager",
  "merge-manager",
  "issue-sweeper",
]);
export type NtpoclawRole = typeof NtpoclawRole.Type;
export const NTPOCLAW_ROLE_PROFILES: Readonly<Record<NtpoclawRole, string>> = {
  supervisor: "owner",
  "domain-manager": "manager",
  "merge-manager": "merge-manager",
  "issue-sweeper": "worker",
};
