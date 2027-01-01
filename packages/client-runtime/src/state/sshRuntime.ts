import { englishFleetText, type FleetText } from "./fleetText.ts";
import type {
  DesktopSshEnvironmentTarget,
  EnvironmentId,
  SshHostResult,
  SshHostStatus,
  SshRuntimeUpdateMode,
  SshRuntimePhase,
} from "@ntpo/contracts";
import { compareRuntimeBuilds } from "@ntpo/shared/semver";
import * as Effect from "effect/Effect";
import { Atom, type AtomRegistry } from "effect/reactivity";

import { createRuntimeCommand } from "./runtime.ts";

export interface SshRuntimeOwnerGateway {
  readonly status: (target: DesktopSshEnvironmentTarget) => Effect.Effect<SshHostResult>;
  readonly update: (
    target: DesktopSshEnvironmentTarget,
    mode: SshRuntimeUpdateMode,
  ) => Effect.Effect<SshHostResult>;
}

export interface SshRuntimeTarget {
  readonly environmentId: EnvironmentId;
  readonly target: DesktopSshEnvironmentTarget;
}

interface SshRuntimeCommandInput extends SshRuntimeTarget {
  readonly generation: number;
  readonly mode?: SshRuntimeUpdateMode;
}

export function sshRuntimeTargetKey({ environmentId, target }: SshRuntimeTarget) {
  return JSON.stringify([
    environmentId,
    target.alias.trim(),
    target.hostname.trim().toLowerCase(),
    target.username?.trim() || null,
    target.port ?? 22,
  ]);
}

function archivePlatform(key: string | null | undefined, gt: FleetText) {
  if (!key) return gt("this platform");
  const match = /^(linux|darwin|win32|windows)[-_](.+)$/.exec(key);
  if (!match) return key;
  const os = match[1] === "darwin" ? "macOS" : match[1] === "linux" ? "Linux" : "Windows";
  return `${os} (${match[2]})`;
}

export function sshRuntimeBuildOrder(status: SshHostStatus) {
  return status.runtimeVersion === null
    ? undefined
    : compareRuntimeBuilds(
        { version: status.runtimeVersion },
        { version: status.requestedVersion },
      );
}

export function sshRuntimeCanBeUpdated(status: SshHostStatus) {
  return !(
    (status.state === "ready" || status.state === "providers_not_ready") &&
    status.detail &&
    !status.refreshDeferred
  );
}

export function sshRuntimePhaseText(
  phase: SshRuntimePhase,
  gt: FleetText = englishFleetText,
): string {
  switch (phase) {
    case "connecting":
      return gt("Connecting to SSH host");
    case "checking":
      return gt("Checking ntpo runtime");
    case "uploading":
      return gt("Installing ntpo runtime. First setup can take a few minutes");
    case "starting":
      return gt("Starting ntpo");
  }
}

export function sshRuntimeStatusText(
  status: SshHostStatus,
  gt: FleetText = englishFleetText,
): string {
  const version = status.runtimeVersion;
  const runtime = version === null ? "" : ` · ${gt("Runtime {version}", { version })}`;
  switch (status.state) {
    case "untrusted":
      return gt("Host fingerprint approval needed");
    case "trust_pending":
      return gt("Waiting for host fingerprint approval");
    case "auth_failed":
      return gt("SSH key authentication failed");
    case "preparing": {
      switch (status.phase) {
        case "connecting":
          return sshRuntimePhaseText("connecting", gt);
        case "checking":
          return gt("Checking ntpo runtime");
        case "uploading": {
          const upload = status.upload;
          if (upload === undefined) return sshRuntimePhaseText("uploading", gt);
          if (upload.sentBytes === upload.totalBytes) return gt("Installing ntpo runtime");
          const sent = Math.floor(upload.sentBytes / (1024 * 1024));
          const total = Math.ceil(upload.totalBytes / (1024 * 1024));
          return gt("Uploading ntpo runtime: {sent} of {total} MB", { sent, total });
        }
        case "starting":
          return gt("Starting ntpo");
        case undefined:
          return gt("Starting setup");
      }
      const phase: never = status.phase;
      return phase;
    }
    case "stopped":
      return `${gt("Not running")}${runtime}`;
    case "ready": {
      if (status.refreshDeferred)
        return `${version === null ? gt("Runtime ready") : gt("Running {version}", { version })} · ${status.refreshDeferred.detail}`;
      if (version === null) return gt("Runtime ready");
      if (status.runtimeVersion === status.requestedVersion) return `${gt("Up to date")}${runtime}`;
      const order = sshRuntimeBuildOrder(status);
      const label =
        order !== undefined && order < 0
          ? sshRuntimeCanBeUpdated(status)
            ? gt("Update available")
            : gt("Kept")
          : order !== undefined && order > 0
            ? gt("Newer than this app")
            : gt("Kept");
      return `${label}${runtime}`;
    }
    case "update_waiting":
      return `${gt("Update waits for running work")}${runtime}`;
    case "update_blocked": {
      if (status.detail !== undefined) return status.detail;
      const order =
        status.runtimeVersion === null
          ? undefined
          : compareRuntimeBuilds(
              { version: status.runtimeVersion },
              { version: status.requestedVersion },
            );
      return order !== undefined && order > 0
        ? gt(
            "{host} runs a newer ntpo ({version}). Update this app from the update button next to Settings.",
            { host: status.host, version: version ?? "" },
          )
        : gt(
            "An ntpo server that this app didn't start is running on {host}. Stop it on the host, then reconnect.",
            { host: status.host },
          );
    }
    case "providers_not_ready":
      return `${gt("Providers need attention")}${runtime}${status.refreshDeferred ? ` · ${status.refreshDeferred.detail}` : ""}`;
    case "failed": {
      const failure = status.failure;
      if (!failure)
        return status.detail ?? gt("ntpo setup failed on {host}.", { host: status.host });
      switch (failure.reason) {
        case "archive_unavailable":
          return gt(
            "No ntpo runtime for {platform} that works with ntpo {version} could be installed.",
            {
              platform: archivePlatform(failure.archive?.platformKey, gt),
              version: failure.archive?.requestedVersion ?? status.requestedVersion,
            },
          );
        case "host_key_changed":
          return gt(
            "The host key for {host} changed, so ntpo stopped connecting. If you rebuilt this server, forget it and add it again.",
            { host: status.host },
          );
        case "start_timeout":
          return gt(
            "ntpo didn't start on {host} in time. Try again; if it repeats, check the host's server.log.",
            { host: status.host },
          );
        case "missing_tools":
          return (
            status.detail ??
            gt("{host} is missing required tools. Install them on the host, then try again.", {
              host: status.host,
            })
          );
        case "approval_expired":
        case "authorization_revoked":
        case "diagnosis_failed":
        case "operation_failed":
          return status.detail ?? failure.fix.instruction;
        case "unsupported_platform":
          return (
            status.detail ??
            gt(
              "ntpo's server doesn't run on Intel Macs. Use Linux, an Apple Silicon Mac, or Windows.",
            )
          );
      }
      const reason: never = failure.reason;
      return reason;
    }
  }
  const state: never = status.state;
  return state;
}

export function sshRuntimeRecoveryText(status: SshHostStatus, gt: FleetText = englishFleetText) {
  const deferredRecovery = status.refreshDeferred
    ? gt("ntpo is connected. It retries the upgrade every 10 minutes.")
    : null;
  switch (status.state) {
    case "failed":
      return status.failure?.reason === "archive_unavailable"
        ? status.failure.fix.instruction
        : null;
    case "stopped":
      return gt("ntpo starts it the next time you connect.");
    case "preparing":
      return gt("The first setup can take a few minutes.");
    case "update_waiting":
      return status.waitingReason === "unknown"
        ? gt("ntpo can't tell whether {host} is busy. It retries every 10 minutes.", {
            host: status.host,
          })
        : status.waitingReason === "contended"
          ? gt("Another computer is updating {host}. ntpo will retry.", { host: status.host })
          : null;
    case "untrusted":
      return gt("Add this host again to review its fingerprint.");
    case "trust_pending":
      return gt("Open the host approval card.");
    case "auth_failed":
      return status.publicKey
        ? gt(
            "ntpo created a key for {host}. Add this public key to the server. Most providers ask for it when you create a server.",
            { host: status.host },
          )
        : gt("Register your public SSH key on the host, then try again.");
    case "providers_not_ready":
      return (
        [status.providers?.fixes[0]?.instruction, deferredRecovery ?? status.detail]
          .filter(Boolean)
          .join(" ") || null
      );
    case "ready": {
      if (deferredRecovery) return deferredRecovery;
      if (status.detail) return status.detail;
      if (status.runtimeVersion === null) return null;
      if (status.runtimeVersion === status.requestedVersion) return null;
      const order = sshRuntimeBuildOrder(status);
      if (order !== undefined && order > 0) return gt("Update this app to manage it.");
      if (order !== undefined && order < 0) return null;
      return gt(
        "ntpo can't tell whether {version} is older than this app's build, so it leaves it running. Stop it on {host} when its work is done, then reconnect to move it to {requested}.",
        {
          version: status.runtimeVersion,
          host: status.host,
          requested: status.requestedVersion,
        },
      );
    }
    case "update_blocked":
      return null;
  }
}

/** Translates the standard key instruction; an origin that words it differently is shown as sent. */
export function sshKeyAuthInstructionText(
  instruction: string,
  gt: FleetText = englishFleetText,
): string {
  const created =
    /^ntpo created a key for (.+)\. Add this public key to the server\. Most providers ask for it when you create a server\. Run this on (.+)\.$/u.exec(
      instruction,
    );
  const refused =
    /^(.+) refused the SSH key\. Add your public key to the server, then try again\. Run this on (.+)\.$/u.exec(
      instruction,
    );
  const match = created ?? refused;
  const [, host, device] = match ?? [];
  if (host === undefined || device === undefined) return instruction;
  const introduction = created
    ? gt(
        "ntpo created a key for {host}. Add this public key to the server. Most providers ask for it when you create a server.",
        { host },
      )
    : gt("{host} refused the SSH key. Add your public key to the server, then try again.", {
        host,
      });
  return `${introduction} ${gt("Run this on {device}.", { device })}`;
}

export function createSshRuntimeState<R, E>(
  runtime: Atom.AtomRuntime<R, E>,
  gateway: SshRuntimeOwnerGateway,
) {
  const atoms = Atom.family((_key: string) =>
    Atom.make<SshHostResult | null>(null).pipe(Atom.keepAlive),
  );
  const generations = new WeakMap<AtomRegistry.AtomRegistry, Map<string, number>>();
  const revisions = new WeakMap<AtomRegistry.AtomRegistry, Map<string, number>>();
  const revisionsFor = (registry: AtomRegistry.AtomRegistry) => {
    let values = revisions.get(registry);
    if (!values) {
      values = new Map<string, number>();
      revisions.set(registry, values);
    }
    return values;
  };
  const generationsFor = (registry: AtomRegistry.AtomRegistry) => {
    let values = generations.get(registry);
    if (!values) {
      values = new Map<string, number>();
      generations.set(registry, values);
    }
    return values;
  };
  const invalidate = (registry: AtomRegistry.AtomRegistry, input: SshRuntimeTarget) => {
    const key = sshRuntimeTargetKey(input);
    const values = generationsFor(registry);
    values.set(key, (values.get(key) ?? 0) + 1);
  };
  const command = createRuntimeCommand(runtime, {
    label: "sshRuntime.owner",

    concurrency: {
      mode: "serial",
      key: (input: SshRuntimeCommandInput) =>
        `${input.mode === undefined ? "status" : "update"}:${sshRuntimeTargetKey(input)}`,
    },
    execute: (input: SshRuntimeCommandInput, registry) =>
      Effect.gen(function* () {
        const key = sshRuntimeTargetKey(input);
        const current = () => (generationsFor(registry).get(key) ?? 0) === input.generation;
        if (!current()) return null;
        const versions = revisionsFor(registry);
        if (input.mode !== undefined) versions.set(key, (versions.get(key) ?? 0) + 1);
        const revision = versions.get(key) ?? 0;
        const result = yield* input.mode === undefined
          ? gateway.status(input.target)
          : gateway.update(input.target, input.mode);
        if (current()) {
          if (input.mode !== undefined) versions.set(key, (versions.get(key) ?? 0) + 1);

          if (input.mode !== undefined || (versions.get(key) ?? 0) === revision) {
            registry.set(atoms(key), { ...result });
          }
        }
        return result;
      }),
  });
  const run = (
    registry: AtomRegistry.AtomRegistry,
    input: SshRuntimeTarget & { readonly mode?: SshRuntimeUpdateMode },
  ) =>
    command.run(registry, {
      ...input,
      generation: generationsFor(registry).get(sshRuntimeTargetKey(input)) ?? 0,
    });
  return {
    statusAtom: (input: SshRuntimeTarget) => atoms(sshRuntimeTargetKey(input)),
    refresh: {
      label: "sshRuntime.refresh",
      run: (registry: AtomRegistry.AtomRegistry, input: SshRuntimeTarget) => run(registry, input),
    },
    update: {
      label: "sshRuntime.update",
      run: (
        registry: AtomRegistry.AtomRegistry,
        input: SshRuntimeTarget & { readonly mode: SshRuntimeUpdateMode },
      ) => run(registry, input),
    },
    invalidate,
    forget: (registry: AtomRegistry.AtomRegistry, input: SshRuntimeTarget) => {
      invalidate(registry, input);
      registry.set(atoms(sshRuntimeTargetKey(input)), null);
    },
  };
}
