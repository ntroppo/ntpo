import type { AgentSurfaceEntry } from "@ntpo/contracts/agentSurface";
import * as Effect from "effect/Effect";

import * as Profiles from "../ntpoclaw/PermissionProfiles.ts";
import type * as McpInvocationContext from "./McpInvocationContext.ts";

export interface Availability {
  readonly now: boolean;
  readonly reason?: string;
}

/**
 * What this host knows now that no scope or profile shows: agent computer use connections that
 * keep failing (ComputerUseAgentConnections), which no request can get past.
 */
export interface HostConditions {
  readonly computerUseFailure?: string;
}

/**
 * Device access is a person's grant: no agent path may turn it on (#1196), so the refusal says who
 * can and where.
 */
export const AGENT_DEVICE_ACCESS_OFF =
  "Agent device access is off for this thread. Only a person can turn it on, in Settings → Integrations → Devices → Agent device access (a project can override it). Ask the user to turn it on, and stop device work until they do.";

/** A thread caller's ntpoclaw profile as its calls resolve it, or why it does not resolve. */
export type CallerProfile =
  | { readonly resolved: true; readonly effective: Profiles.EffectiveProfile }
  | { readonly resolved: false; readonly reason: string };

/**
 * The profile a call from this caller would be held to. Outside clients have none: the call gate
 * bounds them by their approved access alone.
 */
export const callerProfile = Effect.fn("toolAvailability.callerProfile")(function* (
  permissions: Profiles.PermissionProfiles["Service"],
  scope: McpInvocationContext.McpInvocationScope,
) {
  if (scope.thread === undefined) return undefined;
  return yield* permissions.resolve(scope).pipe(
    Effect.match({
      onFailure: (failure): CallerProfile => ({ resolved: false, reason: failure.message }),
      onSuccess: (effective): CallerProfile => ({ resolved: true, effective }),
    }),
  );
});

/**
 * What McpToolAccess.requireDeclaredCapability refuses before arguments are read. A write that
 * declares `none` can still be refused for a host it names; that depends on the call's arguments.
 */
const profileRefusal = (entry: AgentSurfaceEntry, profile: CallerProfile) => {
  if (entry.effect === "read" || entry.capability === "none") return undefined;
  if (!profile.resolved) return profile.reason;
  if (!profile.effective.enabled) return undefined;
  if (entry.capability === undefined) return "It declares no ntpoclaw capability.";
  const checked = Profiles.checkProfile(profile.effective, entry.capability, {});
  return checked.ok
    ? undefined
    : `Needs the ntpoclaw ${entry.capability} capability. ${checked.reason}`;
};

export const availability = (
  entry: AgentSurfaceEntry,
  scope: McpInvocationContext.McpInvocationScope,
  served: boolean,
  profile?: CallerProfile,
  host: HostConditions = {},
): Availability => {
  if (!served) return { now: false, reason: "This NTPO server does not serve it." };
  if (entry.resource === "workspace" || entry.resource === "terminal") {
    const permission =
      entry.resource === "workspace"
        ? entry.effect === "read"
          ? "filesystem:read"
          : "filesystem:write"
        : entry.effect === "read"
          ? "terminal:read"
          : "terminal:operate";
    if (!scope.grantedScopes?.includes(permission) || !scope.reauthorize)
      return {
        now: false,
        reason: `Needs an explicit ${permission} grant. A person enables access in Settings → Integrations → Agent tools and approves outside clients separately.`,
      };
  }
  if (entry.resource === "computer_use" && host.computerUseFailure !== undefined)
    return { now: false, reason: host.computerUseFailure };
  if (entry.requires === "thread" && scope.thread === undefined)
    return { now: false, reason: "Needs an agent running inside an NTPO thread." };
  if (entry.resource === "surface") {
    if (entry.verb === "screen_run" && !scope.capabilities.has("screen"))
      return {
        now: false,
        reason: "Needs the built-in browser or computer use attached to this turn.",
      };
    return { now: true };
  }
  if (entry.requires === "client" && scope.thread !== undefined)
    return { now: false, reason: "Only an outside MCP client can call it." };
  if (entry.effect !== "read" && scope.client?.access === "read-only")
    return { now: false, reason: "This MCP client was approved for read-only access." };
  if (
    entry.resource === "device" &&
    scope.thread !== undefined &&
    !scope.capabilities.has("device")
  )
    return { now: false, reason: AGENT_DEVICE_ACCESS_OFF };
  const refusal = profile === undefined ? undefined : profileRefusal(entry, profile);
  return refusal === undefined ? { now: true } : { now: false, reason: refusal };
};
