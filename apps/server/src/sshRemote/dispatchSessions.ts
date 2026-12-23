import {
  type DesktopSshEnvironmentTarget,
  type EnvironmentId,
  type MemoryTaskGrantCeiling,
  type RuntimeMode,
} from "@ntpo/contracts";
import { SSH_DISPATCH_SESSION_LABEL } from "../auth/mcpClientSubject.ts";
import { ntpoCallText } from "@ntpo/contracts/agentSurface/callText";
import { targetConnectionKey } from "@ntpo/ssh/command";
import { SshPairingError } from "@ntpo/ssh/errors";
import type * as SshAuth from "@ntpo/ssh/auth";
import type * as SshTunnel from "@ntpo/ssh/tunnel";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Semaphore from "effect/Semaphore";

import {
  describe,
  failure,
  memoryRefusal,
  type RuntimeServices,
  SshRemoteDispatchError,
} from "./dispatchFailure.ts";
import { sessionKey } from "./sshEnvironmentRoute.ts";

export const SESSION_TTL = "12h";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const SESSION_REFRESH_MARGIN_MS = 10 * 60 * 1000;

export interface DispatchSession {
  readonly token: string;
  readonly expiresAt: number;
  readonly ceilingApplied: boolean;
}

/** What the dispatch service lends its session cache. */
interface SessionDeps {
  readonly manager: SshTunnel.SshEnvironmentManager["Service"];
  readonly withRuntime: <A, E>(
    effect: Effect.Effect<A, E, RuntimeServices | SshAuth.SshPasswordPrompt>,
  ) => Effect.Effect<A, E>;
  readonly sessions: Map<string, DispatchSession>;
  readonly launchArguments: Map<string, ReadonlySet<string>>;
}

const sshFailed = (alias: string) =>
  Effect.mapError((error: unknown) =>
    error instanceof SshRemoteDispatchError
      ? error
      : failure("ssh_failed", `SSH to ${alias} failed: ${describe(error)}`),
  );

export const makeDispatchSessions = (deps: SessionDeps) => {
  const { manager, sessions } = deps;
  const sessionLocks = new Map<string, Semaphore.Semaphore>();
  const primaryServerKinds = new Map<string, "app" | "external" | "managed">();

  const sessionFor = Effect.fn("SshRemoteDispatch.sessionFor")(function* (
    target: DesktopSshEnvironmentTarget,
    ceiling: RuntimeMode,
    approvals = false,
    memoryGrantCeiling: MemoryTaskGrantCeiling = "none",
    requireReady?: true,
    providersManage = false,
    existingSessionOnly = false,
    settingsWrite = false,
    environmentId?: EnvironmentId | null,
  ) {
    if (environmentId === undefined || environmentId === null) {
      const kind = yield* manager.attachedServerKind?.(target) ?? Effect.succeed(null);
      const previousKind = primaryServerKinds.get(target.alias);
      if (kind !== null && previousKind !== undefined && previousKind !== kind) {
        const primaryPrefix = `${targetConnectionKey(target)}\u0000primary\u0000`;
        for (const session of sessions.keys())
          if (session.startsWith(primaryPrefix)) sessions.delete(session);
      }
      if (kind !== null) primaryServerKinds.set(target.alias, kind);
    }
    const key = sessionKey(
      target,
      ceiling,
      approvals,
      memoryGrantCeiling,
      providersManage,
      settingsWrite,
      environmentId,
    );
    if (existingSessionOnly) {
      const cached = sessions.get(key);
      const now = yield* Clock.currentTimeMillis;
      if (cached !== undefined && cached.expiresAt - SESSION_REFRESH_MARGIN_MS > now) return cached;
      return yield* failure(
        "host_unavailable",
        "No existing NTPO session permits this operation; reconnect explicitly.",
      );
    }
    const gate = sessionLocks.get(key) ?? Semaphore.makeUnsafe(1);
    sessionLocks.set(key, gate);
    const work = Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      const cached = sessions.get(key);
      if (cached !== undefined && cached.expiresAt - SESSION_REFRESH_MARGIN_MS > now) return cached;
      const ttl = SESSION_TTL;
      const memoryScopes: ReadonlyArray<"memory:read" | "memory:write"> =
        memoryGrantCeiling === "none"
          ? []
          : memoryGrantCeiling === "read"
            ? ["memory:read"]
            : ["memory:read", "memory:write"];
      // A session that may answer approvals is never swapped for a narrower one.
      const issueExisting = manager.issueExistingMcpSession;
      if (environmentId !== undefined && environmentId !== null && issueExisting === undefined)
        return yield* failure(
          "host_unavailable",
          "This SSH manager cannot issue a session for the requested environment.",
        );
      const issued = yield* deps
        .withRuntime(
          environmentId === undefined || environmentId === null
            ? manager.issueMcpClientSession(target, {
                ...(requireReady === undefined ? {} : { requireReady }),
                label: `${SSH_DISPATCH_SESSION_LABEL} (${ceiling}${approvals ? ", approvals" : ""}${providersManage ? ", providers" : ""}${settingsWrite ? ", settings" : ""})`,
                ttl,
                runtimeModeCeiling: ceiling,
                ...(approvals ? { approvals: true } : {}),
                ...(providersManage ? { providersManage: true } : {}),
                ...(settingsWrite ? { settingsWrite: true } : {}),
                memoryScopes,
              })
            : issueExisting === undefined
              ? Effect.die("Existing session issuer disappeared")
              : issueExisting(target, environmentId, {
                  label: `${SSH_DISPATCH_SESSION_LABEL} (${ceiling})`,
                  ttl,
                  runtimeModeCeiling: ceiling,
                  ...(approvals ? { approvals: true } : {}),
                  ...(providersManage ? { providersManage: true } : {}),
                  ...(settingsWrite ? { settingsWrite: true } : {}),
                  memoryScopes,
                }),
        )
        .pipe(
          // The remote answered and refused; its message names the runtime and what happens next.
          Effect.mapError((error) =>
            error instanceof SshPairingError && error.reason === "memory-scopes-unsupported"
              ? memoryRefusal(error.message)
              : error,
          ),
          approvals
            ? Effect.mapError((error) =>
                error instanceof SshRemoteDispatchError
                  ? error
                  : failure(
                      "remote_refused",
                      `${target.alias} could not issue an NTPO session that may answer approvals: ${describe(error)}. Update NTPO there, or let the user answer in that thread.`,
                    ),
              )
            : providersManage
              ? Effect.mapError((error) =>
                  error instanceof SshRemoteDispatchError
                    ? error
                    : failure(
                        "remote_refused",
                        `${target.alias} could not issue an NTPO session that may manage providers: ${describe(error)}. Update NTPO there, or manage providers in Settings on ${target.alias}.`,
                      ),
                )
              : sshFailed(target.alias),
        );
      const parsedExpiry = issued.expiresAt === null ? Number.NaN : Date.parse(issued.expiresAt);
      const session: DispatchSession = {
        token: issued.token,
        expiresAt: Number.isFinite(parsedExpiry) ? parsedExpiry : now + SESSION_TTL_MS,
        ceilingApplied: issued.runtimeModeCeilingApplied,
      };
      sessions.set(key, session);
      deps.launchArguments.delete(key);
      return session;
    });
    if (requireReady === true) {
      const result = yield* work.pipe(gate.withPermitsIfAvailable(1));
      if (Option.isNone(result))
        return yield* failure(
          "host_unavailable",
          `Call ${ntpoCallText("ssh.host_prepare")} for ${target.alias}, then call ${ntpoCallText("ssh.host_status")} until setup completes; retry ${ntpoCallText("provider.diagnose")}.`,
        );
      return result.value;
    }
    return yield* work.pipe(gate.withPermit);
  });

  /** Forgets cached primary-server kinds for an alias whose address or host key changed. */
  const forgetAlias = (alias: string) => primaryServerKinds.delete(alias);

  return { sessionFor, forgetAlias };
};
