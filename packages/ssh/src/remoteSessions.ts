import { existingRunnerError } from "./existingOnly.ts";
import type {
  AuthEnvironmentScope,
  DesktopSshEnvironmentTarget,
  RuntimeSessionRequest,
} from "@ntpo/contracts";
import { AuthEnvironmentScopes, AuthSessionId } from "@ntpo/contracts";
import { fromLenientJson } from "@ntpo/shared/schemaJson";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { ChildProcessSpawner } from "effect/process";
import * as SshAuth from "./auth.ts";
import { appServerSessionRequest, issueAppServerCredential } from "./appServer.ts";
import {
  applyScriptPlaceholders,
  decodeRemoteJsonOutput,
  isNodeScriptRunner,
  REMOTE_ARCHIVE_LAUNCH_TIMEOUT_MS,
  requestedRuntime,
  shellSingleQuote,
  sshTargetLogFields,
  type PreparedRemoteRuntime,
  type RemoteNtpoRunnerOptions,
} from "./remoteRuntime.ts";
import {
  getLastNonEmptyOutputLine,
  REMOTE_RUNTIME_STATE_KEY,
  runSshCommand,
  targetConnectionKey,
} from "./command.ts";
import { SshPreparationAdmission } from "./preparationAdmission.ts";
import {
  SshCommandError,
  SshInvalidTargetError,
  SshLaunchError,
  SshPairingError,
} from "./errors.ts";
import type { makeRuntimeProvisioning } from "./runtimeProvisioning.ts";
import { issueWindowsCredential } from "./runtimeWindows.ts";

export interface RemoteMcpClientSessionOptions {
  readonly installation?: "existing-only";
  readonly requireReady?: boolean;
  readonly label: string;
  /** A duration the remote CLI accepts, such as `12h`. */
  readonly ttl: string;
  /** Most a thread started through this session may run with; null keeps the remote default. */
  readonly runtimeModeCeiling: string | null;
  /** Also grant `orchestration:approve`. A remote CLI that predates it fails the issue. */
  readonly approvals?: boolean;
  /** Also grant `providers:manage`, only for a caller that holds it live on this machine. */
  readonly providersManage?: boolean;
  /** Also grant `settings:write`, for this machine's own fleet settings sync. */
  readonly settingsWrite?: boolean;
  /** Explicit task memory grants; an older CLI must refuse rather than omit them. */
  readonly memoryScopes?: ReadonlyArray<"memory:read" | "memory:write">;
}

export interface RemoteMcpClientSession {
  readonly token: string;
  readonly expiresAt: string | null;
  /** False when the remote CLI predates `--runtime-mode-ceiling` and kept its default. */
  readonly runtimeModeCeilingApplied: boolean;
}

export type RemoteClientSessionOptions = {
  readonly installation?: "existing-only";
  readonly label: string;
  readonly ttl: string;
  readonly scopes: ReadonlyArray<AuthEnvironmentScope>;
} & (
  | { readonly subject: string; readonly penMember?: never }
  | { readonly penMember: string; readonly subject?: never }
);

/**
 * A ntpo CLI that predates `--pen-member` rejects the flag by name. Only that refusal proves an
 * older issuer; any other failure stays what it is and is never retried under a subject.
 */
export const refusesPenMemberFlag = (error: {
  readonly stderr: string;
  readonly stdout?: string | undefined;
}) =>
  /(?:unknown|unrecognized|unexpected) (?:option|argument|flag)[^\n]*--pen-member/iu.test(
    `${error.stderr}\n${error.stdout ?? ""}`,
  );

export interface RemoteClientSession {
  readonly token: string;
  readonly expiresAt: string | null;
  readonly scopes: ReadonlyArray<AuthEnvironmentScope>;
}

const RemoteMcpSessionResult = Schema.Struct({
  token: Schema.String,
  expiresAt: Schema.optional(Schema.NullOr(Schema.String)),
  sessionId: Schema.optional(AuthSessionId),
});

const RemoteClientSessionResult = Schema.Struct({
  token: Schema.String,
  expiresAt: Schema.optional(Schema.NullOr(Schema.String)),
  scopes: AuthEnvironmentScopes,
});

const decodeRemoteMcpSessionResult = Schema.decodeEffect(fromLenientJson(RemoteMcpSessionResult));

const decodeRemoteClientSessionResult = Schema.decodeEffect(
  fromLenientJson(RemoteClientSessionResult),
);

// Issues an `mcp-client` bearer session, the only kind the remote's `/mcp`
// admits from outside a thread. `--runtime-mode-ceiling` is newer than some
// remotes, so an older CLI is retried without it and reports the default.
// Memory grants are explicit consent, so they are never dropped: a CLI that cannot issue
// them refuses with a NTPO_SESSION_ERROR line, and every CLI that can also applies a ceiling.
const REMOTE_MCP_SESSION_SCRIPT = `set -eu
STATE_DIR="$HOME/.ntpo/ssh-launch/@@NTPO_STATE_KEY@@"
DEFAULT_SERVER_HOME="$HOME/.ntpo"
@@NTPO_RUNNER_SETUP@@
set -- auth session issue --base-dir "$DEFAULT_SERVER_HOME" --subject mcp-client --scope orchestration:read --scope orchestration:operate @@NTPO_EXTRA_SCOPES@@--ttl @@NTPO_TTL@@ --label @@NTPO_LABEL@@ --json
CEILING=@@NTPO_CEILING@@
MEMORY_SCOPES=@@NTPO_MEMORY_SCOPES@@
recheck_selected_before_use
if [ "$MEMORY_SCOPES" = required ]; then
  if lacks_memory_scopes "$RUNNER_FILE"; then
    runtime="$("$RUNNER_FILE" --version 2>/dev/null || true)"; runtime="\${runtime#ntpo v}"
    printf 'NTPO_SESSION_ERROR=memory_scopes_unsupported runtime=%s\\n' "\${runtime:-unknown}"
    printf 'NTPO %s on this host cannot grant memory access to tasks.\\n' "\${runtime:-unknown}" >&2
    exit 1
  fi
  CEILING_RESULT=default
  if [ -n "$CEILING" ]; then set -- "$@" --runtime-mode-ceiling "$CEILING"; CEILING_RESULT=applied; fi
  OUTPUT="$("$RUNNER_FILE" "$@")"
  printf 'NTPO_CEILING=%s\\n%s\\n' "$CEILING_RESULT" "$OUTPUT"
elif [ -n "$CEILING" ] && OUTPUT="$("$RUNNER_FILE" "$@" --runtime-mode-ceiling "$CEILING" 2>/dev/null)"; then
  printf 'NTPO_CEILING=applied\\n%s\\n' "$OUTPUT"
else
  recheck_selected_before_use
  OUTPUT="$("$RUNNER_FILE" "$@")"
  printf 'NTPO_CEILING=default\\n%s\\n' "$OUTPUT"
fi
`;

const REMOTE_CLIENT_SESSION_SCRIPT = `set -eu
STATE_DIR="$HOME/.ntpo/ssh-launch/@@NTPO_STATE_KEY@@"
DEFAULT_SERVER_HOME="$HOME/.ntpo"
@@NTPO_RUNNER_SETUP@@
recheck_selected_before_use
"$RUNNER_FILE" auth session issue --base-dir "$DEFAULT_SERVER_HOME" @@NTPO_SUBJECT@@ @@NTPO_SCOPES@@ --ttl @@NTPO_TTL@@ --label @@NTPO_LABEL@@ --json
`;

const REMOTE_PAIRING_SCRIPT = `set -eu
STATE_DIR="$HOME/.ntpo/ssh-launch/@@NTPO_STATE_KEY@@"
DEFAULT_SERVER_HOME="$HOME/.ntpo"
@@NTPO_RUNNER_SETUP@@
PAIRING_BASE_DIR="$DEFAULT_SERVER_HOME"
recheck_selected_before_use
"$RUNNER_FILE" auth pairing create --base-dir "$PAIRING_BASE_DIR" --json
`;

const RemotePairingResult = Schema.Struct({
  credential: Schema.String,
});
const decodeRemotePairingResult = Schema.decodeEffect(fromLenientJson(RemotePairingResult));
const decodeRemotePairingOutput = (stdout: string) =>
  decodeRemoteJsonOutput(stdout, decodeRemotePairingResult);

export const decodeRemoteClientSessionOutput = Effect.fn(
  "ssh/tunnel.decodeRemoteClientSessionOutput",
)(function* (stdout: string, requestedScopes: ReadonlyArray<AuthEnvironmentScope>) {
  const session = yield* decodeRemoteJsonOutput(stdout, decodeRemoteClientSessionResult).pipe(
    Effect.mapError(
      (cause) =>
        new SshPairingError({
          message: "The remote NTPO CLI did not return a client session with explicit scopes.",
          stdout,
          cause,
        }),
    ),
  );
  if (session.token.trim().length === 0) {
    return yield* new SshPairingError({
      message: "The remote NTPO CLI returned an empty client session token.",
      stdout,
    });
  }
  const requested = new Set(requestedScopes);
  const granted = new Set(session.scopes);
  if (
    requested.size === 0 ||
    granted.size !== requested.size ||
    !session.scopes.every((scope) => requested.has(scope))
  ) {
    return yield* new SshPairingError({
      message: "The remote NTPO CLI returned client session scopes that differ from the request.",
      stdout,
    });
  }
  return {
    token: session.token,
    expiresAt: session.expiresAt ?? null,
    scopes: session.scopes,
  } satisfies RemoteClientSession;
});

/** The session script's refusal when the remote CLI cannot issue requested memory scopes. */
const MEMORY_SCOPES_UNSUPPORTED = /^NTPO_SESSION_ERROR=memory_scopes_unsupported runtime=(\S+)$/m;

/** Turns that refusal into the error a user reads, with what will or should happen next. */
export const memoryScopesUnsupportedError = (stdout: string, alias: string, remedy: string) => {
  const runtime = MEMORY_SCOPES_UNSUPPORTED.exec(stdout)?.[1];
  return runtime === undefined
    ? undefined
    : new SshPairingError({
        reason: "memory-scopes-unsupported",
        message: `NTPO ${runtime} on ${alias} cannot grant memory access to tasks. ${remedy}`,
        stdout,
      });
};

export const decodeRemoteMcpSessionOutput = Effect.fn("ssh/tunnel.decodeRemoteMcpSessionOutput")(
  function* (stdout: string) {
    const marker = /^NTPO_CEILING=(applied|default)$/mu.exec(stdout);
    const session = yield* decodeRemoteJsonOutput(
      marker === null ? stdout : stdout.slice(marker.index + marker[0].length),
      decodeRemoteMcpSessionResult,
    );
    return {
      token: session.token,
      expiresAt: session.expiresAt ?? null,
      runtimeModeCeilingApplied: marker?.[1] === "applied",
    } satisfies RemoteMcpClientSession;
  },
);

export const mcpSessionRequestInput = (sessionOptions: RemoteMcpClientSessionOptions) => ({
  subject: "mcp-client",
  scopes: [
    "orchestration:read",
    "orchestration:operate",
    ...(sessionOptions.approvals === true ? ["orchestration:approve"] : []),
    ...(sessionOptions.providersManage === true ? ["providers:manage"] : []),
    ...(sessionOptions.settingsWrite === true ? ["settings:write"] : []),
    ...(sessionOptions.memoryScopes ?? []),
  ],
  ttl: sessionOptions.ttl,
  label: sessionOptions.label,
  runtimeModeCeiling: sessionOptions.runtimeModeCeiling,
});

interface RemoteSessionHooks {
  readonly buildRemoteRunnerSetupScript: (
    input: RemoteNtpoRunnerOptions | undefined,
    selection: PreparedRemoteRuntime,
  ) => string;
  readonly prepareRemoteRuntime: ReturnType<typeof makeRuntimeProvisioning>["prepareRemoteRuntime"];
}

/**
 * Session issuance runs the runner setup and runtime preparation that tunnel.ts owns, so tunnel.ts
 * passes them in and this module never imports tunnel.ts.
 */
export function makeRemoteSessions({
  buildRemoteRunnerSetupScript,
  prepareRemoteRuntime,
}: RemoteSessionHooks) {
  function buildRemoteMcpSessionScript(
    stateKey: string,
    options: RemoteMcpClientSessionOptions,
    input?: RemoteNtpoRunnerOptions,
    selection = requestedRuntime(input),
  ): string {
    return applyScriptPlaceholders(REMOTE_MCP_SESSION_SCRIPT, {
      NTPO_STATE_KEY: stateKey,
      NTPO_TTL: shellSingleQuote(options.ttl),
      NTPO_LABEL: shellSingleQuote(options.label),
      NTPO_CEILING: shellSingleQuote(options.runtimeModeCeiling ?? ""),
      NTPO_MEMORY_SCOPES: (options.memoryScopes?.length ?? 0) > 0 ? "required" : "none",
      NTPO_EXTRA_SCOPES:
        (options.approvals === true ? "--scope orchestration:approve " : "") +
        (options.providersManage === true ? "--scope providers:manage " : "") +
        (options.settingsWrite === true ? "--scope settings:write " : "") +
        (options.memoryScopes ?? []).map((scope) => `--scope ${shellSingleQuote(scope)} `).join(""),
      NTPO_RUNNER_SETUP: buildRemoteRunnerSetupScript(input, {
        ...selection,
        mayUpgradeOwnedServer: false,
      }),
    });
  }

  function buildRemoteClientSessionScript(
    stateKey: string,
    options: RemoteClientSessionOptions,
    input?: RemoteNtpoRunnerOptions,
    selection = requestedRuntime(input),
  ): string {
    if (options.scopes.length === 0) {
      throw new Error("A remote client session requires explicit scopes.");
    }
    if (options.subject === "mcp-client") {
      throw new Error("The mcp-client subject cannot access client HTTP or WebSocket endpoints.");
    }
    return applyScriptPlaceholders(REMOTE_CLIENT_SESSION_SCRIPT, {
      NTPO_STATE_KEY: stateKey,
      NTPO_SUBJECT:
        options.penMember === undefined
          ? `--subject ${shellSingleQuote(options.subject)}`
          : `--pen-member ${shellSingleQuote(options.penMember)}`,
      NTPO_SCOPES: options.scopes.map((scope) => `--scope ${shellSingleQuote(scope)}`).join(" "),
      NTPO_TTL: shellSingleQuote(options.ttl),
      NTPO_LABEL: shellSingleQuote(options.label),
      NTPO_RUNNER_SETUP: buildRemoteRunnerSetupScript(input, {
        ...selection,
        mayUpgradeOwnedServer: false,
      }),
    });
  }

  const issueRemoteMcpClientSession = Effect.fn("ssh/tunnel.issueRemoteMcpClientSession")(
    function* (
      target: DesktopSshEnvironmentTarget,
      sessionOptions: RemoteMcpClientSessionOptions,
      input?: SshAuth.SshAuthOptions,
      runner?: RemoteNtpoRunnerOptions,
      prepared?: PreparedRemoteRuntime,
    ): Effect.fn.Return<
      RemoteMcpClientSession,
      SshCommandError | SshInvalidTargetError | SshPairingError | SshLaunchError,
      | ChildProcessSpawner.ChildProcessSpawner
      | Digest.Digest
      | SecureRandom.SecureRandom
      | FileSystem.FileSystem
      | Path.Path
    > {
      const stateKey = REMOTE_RUNTIME_STATE_KEY;
      const fromServer = Effect.fn("ssh/tunnel.issueServerMcpSession")(function* (
        issue: (
          request: RuntimeSessionRequest,
        ) => Effect.Effect<
          string,
          SshCommandError | SshInvalidTargetError | SshPairingError | SshLaunchError,
          ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path
        >,
        server: string,
      ) {
        const request = appServerSessionRequest(mcpSessionRequestInput(sessionOptions));
        if (Option.isNone(request))
          return yield* new SshPairingError({
            message: `The MCP session requested for ${target.alias} has a scope or runtime mode NTPO cannot grant.`,
            stdout: "",
          });
        const body = yield* issue(request.value);
        const session = yield* decodeRemoteMcpSessionOutput(body).pipe(
          Effect.mapError(
            (cause) =>
              new SshPairingError({
                message: `${server} did not return an MCP session.`,
                stdout: body,
                cause,
              }),
          ),
        );
        if (session.token.trim().length === 0)
          return yield* new SshPairingError({
            message: `${server} returned an empty MCP session token.`,
            stdout: body,
          });
        // The server applies a requested ceiling; without one it keeps its default.
        return {
          ...session,
          runtimeModeCeilingApplied: sessionOptions.runtimeModeCeiling !== null,
        };
      });
      const appServerPort = prepared?.appServerPort;
      if (appServerPort !== undefined)
        return yield* fromServer(
          (request) => issueAppServerCredential(target, appServerPort, request, input),
          "The NTPO app server",
        );
      const selected =
        prepared ??
        (yield* prepareRemoteRuntime(
          target,
          input ?? {},
          { ...runner, keepExistingRunner: true },
          stateKey,
        ));
      const native = selected.nativeWindows;
      if (native !== undefined)
        return yield* fromServer(
          (request) => issueWindowsCredential(target, input ?? {}, native, request),
          `NTPO on ${target.alias}`,
        );
      const result = yield* runSshCommand(target, {
        remoteCommandArgs: ["sh", "-s"],
        timeoutStage: "pairing",
        stdin: buildRemoteMcpSessionScript(stateKey, sessionOptions, selected.runner, {
          ...selected,
          mayUpgradeOwnedServer: false,
        }),
        // Like pairing, this may be the first command on a cold remote.
        ...(isNodeScriptRunner(selected.runner)
          ? {}
          : { timeoutMs: REMOTE_ARCHIVE_LAUNCH_TIMEOUT_MS }),
        ...(input?.authSecret === undefined ? {} : { authSecret: input.authSecret }),
        ...(input?.batchMode === undefined ? {} : { batchMode: input.batchMode }),
        ...(input?.interactiveAuth === undefined ? {} : { interactiveAuth: input.interactiveAuth }),
      }).pipe(
        Effect.catchTags({
          SshCommandError: (error) =>
            Effect.fail(
              existingRunnerError(error, selected.runner, target.alias) instanceof SshLaunchError
                ? existingRunnerError(error, selected.runner, target.alias)
                : (memoryScopesUnsupportedError(
                    error.stdout ?? "",
                    target.alias,
                    `Stop it on the remote host when its work is done, then reconnect so ${
                      selected.requestedVersion
                        ? `NTPO ${selected.requestedVersion}`
                        : "this app's NTPO"
                    } replaces it.`,
                  ) ?? error),
            ),
        }),
      );
      const session = yield* decodeRemoteMcpSessionOutput(result.stdout).pipe(
        Effect.mapError(
          (cause) =>
            new SshPairingError({
              message: "The remote NTPO CLI did not return an MCP session.",
              stdout: result.stdout,
              cause,
            }),
        ),
      );
      if (session.token.trim().length === 0) {
        return yield* new SshPairingError({
          message: "The remote NTPO CLI returned an empty MCP session token.",
          stdout: result.stdout,
        });
      }
      yield* Effect.logInfo("ssh.remoteServer.mcpSession.issued", {
        selectedVersion: selected.version,
        requestedVersion: selected.requestedVersion,
        source: selected.source,
        ...sshTargetLogFields(target),
        stateKey,
        runtimeModeCeilingApplied: session.runtimeModeCeilingApplied,
      });
      return session;
    },
  );

  const issueRemoteClientSession = Effect.fn("ssh/tunnel.issueRemoteClientSession")(function* (
    target: DesktopSshEnvironmentTarget,
    sessionOptions: RemoteClientSessionOptions,
    input?: SshAuth.SshAuthOptions,
    runner?: RemoteNtpoRunnerOptions,
    prepared?: PreparedRemoteRuntime,
  ): Effect.fn.Return<
    RemoteClientSession,
    SshCommandError | SshInvalidTargetError | SshPairingError | SshLaunchError,
    | ChildProcessSpawner.ChildProcessSpawner
    | Digest.Digest
    | SecureRandom.SecureRandom
    | FileSystem.FileSystem
    | Path.Path
  > {
    const stateKey = REMOTE_RUNTIME_STATE_KEY;
    if (prepared?.appServerPort !== undefined) {
      const request = appServerSessionRequest({
        subject: sessionOptions.subject,
        penMember: sessionOptions.penMember,
        scopes: sessionOptions.scopes,
        ttl: sessionOptions.ttl,
        label: sessionOptions.label,
      });
      if (Option.isNone(request))
        return yield* new SshPairingError({
          message: `The client session requested for ${target.alias} has a scope NTPO cannot grant.`,
          stdout: "",
        });
      if (sessionOptions.subject === "mcp-client")
        throw new Error("The mcp-client subject cannot access client HTTP or WebSocket endpoints.");
      const body = yield* issueAppServerCredential(
        target,
        prepared.appServerPort,
        request.value,
        input,
      );
      return yield* decodeRemoteClientSessionOutput(body, sessionOptions.scopes);
    }
    const selected =
      prepared ??
      (yield* prepareRemoteRuntime(
        target,
        input ?? {},
        { ...runner, keepExistingRunner: true },
        stateKey,
      ));
    const native = selected.nativeWindows;
    if (native !== undefined) {
      const request = appServerSessionRequest({
        subject: sessionOptions.subject,
        penMember: sessionOptions.penMember,
        scopes: sessionOptions.scopes,
        ttl: sessionOptions.ttl,
        label: sessionOptions.label,
      });
      if (Option.isNone(request) || sessionOptions.subject === "mcp-client")
        return yield* new SshPairingError({
          message: `The client session requested for ${target.alias} has a scope NTPO cannot grant.`,
          stdout: "",
        });
      const body = yield* issueWindowsCredential(target, input ?? {}, native, request.value);
      return yield* decodeRemoteClientSessionOutput(body, sessionOptions.scopes);
    }
    const result = yield* runSshCommand(target, {
      remoteCommandArgs: ["sh", "-s"],
      timeoutStage: "pairing",
      stdin: buildRemoteClientSessionScript(stateKey, sessionOptions, selected.runner, {
        ...selected,
        mayUpgradeOwnedServer: false,
      }),
      ...(isNodeScriptRunner(selected.runner)
        ? {}
        : { timeoutMs: REMOTE_ARCHIVE_LAUNCH_TIMEOUT_MS }),
      ...(input?.authSecret === undefined ? {} : { authSecret: input.authSecret }),
      ...(input?.batchMode === undefined ? {} : { batchMode: input.batchMode }),
      ...(input?.interactiveAuth === undefined ? {} : { interactiveAuth: input.interactiveAuth }),
    }).pipe(
      Effect.catchTags({
        SshCommandError: (error) =>
          existingRunnerError(error, selected.runner, target.alias) instanceof SshLaunchError
            ? Effect.fail(existingRunnerError(error, selected.runner, target.alias))
            : sessionOptions.penMember !== undefined && refusesPenMemberFlag(error)
              ? Effect.fail(
                  new SshPairingError({
                    reason: "pen-member-unsupported",
                    message: `NTPO on ${target.alias} cannot issue Pen member sessions.`,
                    stdout: error.stdout ?? "",
                    cause: error,
                  }),
                )
              : Effect.fail(error),
      }),
    );
    const session = yield* decodeRemoteClientSessionOutput(result.stdout, sessionOptions.scopes);
    yield* Effect.logInfo("ssh.remoteServer.clientSession.issued", {
      selectedVersion: selected.version,
      requestedVersion: selected.requestedVersion,
      source: selected.source,
      ...sshTargetLogFields(target),
      stateKey,
    });
    return session;
  });

  function buildRemotePairingScript(
    stateKey: string,
    input?: RemoteNtpoRunnerOptions,
    selection = requestedRuntime(input),
  ): string {
    return applyScriptPlaceholders(REMOTE_PAIRING_SCRIPT, {
      NTPO_STATE_KEY: stateKey,
      NTPO_RUNNER_SETUP: buildRemoteRunnerSetupScript(input, {
        ...selection,
        mayUpgradeOwnedServer: false,
      }),
    });
  }

  const issueRemotePairingToken = Effect.fn("ssh/tunnel.issueRemotePairingToken")(function* (
    target: DesktopSshEnvironmentTarget,
    input?: SshAuth.SshAuthOptions,
    runner?: RemoteNtpoRunnerOptions,
    prepared?: PreparedRemoteRuntime,
  ): Effect.fn.Return<
    {
      readonly credential: string;
    },
    SshCommandError | SshInvalidTargetError | SshPairingError | SshLaunchError,
    | ChildProcessSpawner.ChildProcessSpawner
    | Digest.Digest
    | SecureRandom.SecureRandom
    | FileSystem.FileSystem
    | Path.Path
  > {
    const stateKey = REMOTE_RUNTIME_STATE_KEY;
    yield* Effect.logDebug("ssh.remoteServer.pairingToken.start", {
      ...sshTargetLogFields(target),
      stateKey,
    });
    if (prepared?.appServerPort !== undefined) {
      const body = yield* issueAppServerCredential(
        target,
        prepared.appServerPort,
        { kind: "pairing" },
        input,
      );
      const pairing = yield* decodeRemotePairingOutput(body).pipe(
        Effect.mapError(
          (cause) =>
            new SshPairingError({
              message: "The NTPO app server returned an unreadable pairing credential.",
              stdout: body,
              cause,
            }),
        ),
      );
      if (pairing.credential.trim().length === 0)
        return yield* new SshPairingError({
          message: "The NTPO app server returned an empty pairing credential.",
          stdout: body,
        });
      return { credential: pairing.credential };
    }
    const selected =
      prepared ??
      (yield* prepareRemoteRuntime(
        target,
        input ?? {},
        { ...runner, keepExistingRunner: true },
        stateKey,
      ));
    const native = selected.nativeWindows;
    if (native !== undefined) {
      const body = yield* issueWindowsCredential(target, input ?? {}, native, { kind: "pairing" });
      const pairing = yield* decodeRemotePairingOutput(body).pipe(
        Effect.mapError(
          (cause) =>
            new SshPairingError({
              message: `NTPO on ${target.alias} returned an unreadable pairing credential.`,
              stdout: "",
              cause,
            }),
        ),
      );
      if (pairing.credential.trim().length === 0)
        return yield* new SshPairingError({
          message: `NTPO on ${target.alias} returned an empty pairing credential.`,
          stdout: "",
        });
      return { credential: pairing.credential };
    }
    const result = yield* runSshCommand(target, {
      remoteCommandArgs: ["sh", "-s"],
      timeoutStage: "pairing",
      stdin: buildRemotePairingScript(stateKey, selected.runner, {
        ...selected,
        mayUpgradeOwnedServer: false,
      }),
      ...(isNodeScriptRunner(selected.runner)
        ? {}
        : { timeoutMs: REMOTE_ARCHIVE_LAUNCH_TIMEOUT_MS }),
      ...(input?.authSecret === undefined ? {} : { authSecret: input.authSecret }),
      ...(input?.batchMode === undefined ? {} : { batchMode: input.batchMode }),
      ...(input?.interactiveAuth === undefined ? {} : { interactiveAuth: input.interactiveAuth }),
    }).pipe(
      Effect.mapError((error) =>
        error._tag === "SshCommandError"
          ? existingRunnerError(error, selected.runner, target.alias)
          : error,
      ),
    );
    if (!getLastNonEmptyOutputLine(result.stdout)) {
      return yield* new SshPairingError({
        message: "SSH pairing did not return a credential.",
        stdout: result.stdout,
      });
    }
    const parsed = yield* decodeRemotePairingOutput(result.stdout).pipe(
      Effect.mapError(
        (cause) =>
          new SshPairingError({
            message: "SSH pairing returned unparseable output.",
            stdout: result.stdout,
            cause,
          }),
      ),
    );
    if (parsed.credential.trim().length === 0) {
      return yield* new SshPairingError({
        message: "SSH pairing command returned an invalid credential.",
        stdout: result.stdout,
      });
    }
    yield* Effect.logDebug("ssh.remoteServer.pairingToken.created", {
      selectedVersion: selected.version,
      requestedVersion: selected.requestedVersion,
      source: selected.source,
      ...sshTargetLogFields(target),
      stateKey,
    });
    return {
      credential: parsed.credential,
    };
  });

  return {
    buildRemoteMcpSessionScript,
    buildRemoteClientSessionScript,
    issueRemoteMcpClientSession: (...args: Parameters<typeof issueRemoteMcpClientSession>) =>
      args[4]?.appServerPort !== undefined
        ? issueRemoteMcpClientSession(...args)
        : Effect.flatMap(SshPreparationAdmission, (admission) =>
            admission.admit(
              targetConnectionKey(args[0]),
              issueRemoteMcpClientSession(...args),
              "session",
            ),
          ),
    issueRemoteClientSession: (...args: Parameters<typeof issueRemoteClientSession>) =>
      args[4]?.appServerPort !== undefined
        ? issueRemoteClientSession(...args)
        : Effect.flatMap(SshPreparationAdmission, (admission) =>
            admission.admit(
              targetConnectionKey(args[0]),
              issueRemoteClientSession(...args),
              "session",
            ),
          ),
    buildRemotePairingScript,
    issueRemotePairingToken: (...args: Parameters<typeof issueRemotePairingToken>) =>
      args[3]?.appServerPort !== undefined
        ? issueRemotePairingToken(...args)
        : Effect.flatMap(SshPreparationAdmission, (admission) =>
            admission.admit(
              targetConnectionKey(args[0]),
              issueRemotePairingToken(...args),
              "session",
            ),
          ),
  };
}
