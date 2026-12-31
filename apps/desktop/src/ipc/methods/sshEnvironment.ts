import {
  bootstrapRemoteBearerSession,
  fetchRemoteSessionState,
  issueRemoteWebSocketTicket,
  RemoteEnvironmentAuthUndeclaredStatusError,
  type RemoteEnvironmentAuthError,
} from "@ntpo/client-runtime/authorization";
import { fetchRemoteEnvironmentDescriptor } from "@ntpo/client-runtime/environment";
import {
  EnvironmentAuthInvalidError,
  DesktopDiscoveredSshHostSchema,
  DeviceTerminalOpen,
  DeviceTerminalAction,
  DesktopTmuxCloseRequest,
  DesktopTmuxCloseResult,
  DesktopTmuxCloseSessionRequest,
  DesktopTmuxLaunchResult,
  DesktopTmuxRequest,
  DesktopTmuxResult,
  DesktopSshBearerBootstrapInputSchema,
  DesktopSshBearerRequestInputSchema,
  DesktopSshEnvironmentEnsureInputSchema,
  DesktopSshEnvironmentEnsureResultSchema,
  DesktopSshEnvironmentTargetSchema,
  DesktopSshHostStatusInputSchema,
  DesktopSshRuntimeUpdateInputSchema,
  SshHostResult,
  DesktopSshHttpBaseUrlInputSchema,
  DesktopSshPasswordPromptCancelledType,
  DesktopSshPasswordPromptResolutionInputSchema,
  ExecutionEnvironmentDescriptor,
  EnvironmentInternalError,
  EnvironmentOperationForbiddenError,
  EnvironmentRequestInvalidError,
  EnvironmentScopeRequiredError,
  AuthAccessTokenResult,
  AuthSessionState,
  AuthWebSocketTicketResultJson,
  isCloudMachineAlias,
} from "@ntpo/contracts";
import { observe } from "../../ssh/observations.ts";
import { loopFile } from "../../loopSnapshot.ts";
import { openTerminal, terminalAction } from "../../ssh/deviceTerminal.ts";
import {
  closeTmuxPane as closeRemoteTmuxPane,
  closeTmuxSession as closeRemoteTmuxSession,
  readRemoteTmux,
  validAlias,
} from "../../ssh/tmux.ts";
import { resolveSshCommand, SshHostAnswered, targetConnectionKey } from "@ntpo/ssh/command";
import { SshHttpBridgeError, SshInvalidTargetError } from "@ntpo/ssh/errors";
import { resolveLoopbackSshHttpBaseUrl } from "@ntpo/ssh/tunnel";
import * as Clock from "effect/Clock";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import * as DesktopEnvironment from "../../app/DesktopEnvironment.ts";
import * as IpcChannels from "../channels.ts";
import * as DesktopIpc from "../DesktopIpc.ts";
import * as DesktopSshEnvironment from "../../ssh/DesktopSshEnvironment.ts";
import * as DesktopSshPasswordPrompts from "../../ssh/DesktopSshPasswordPrompts.ts";

type DesktopSshEnvironmentRequestOperation =
  | "fetch-environment-descriptor"
  | "bootstrap-bearer-session"
  | "fetch-session-state"
  | "issue-websocket-ticket";

type DesktopSshEnvironmentRequestCause = RemoteEnvironmentAuthError | SshHttpBridgeError;

const isEnvironmentAuthInvalidError = Schema.is(EnvironmentAuthInvalidError);
const isEnvironmentInternalError = Schema.is(EnvironmentInternalError);
const isEnvironmentOperationForbiddenError = Schema.is(EnvironmentOperationForbiddenError);
const isEnvironmentRequestInvalidError = Schema.is(EnvironmentRequestInvalidError);
const isEnvironmentScopeRequiredError = Schema.is(EnvironmentScopeRequiredError);

function readSshHttpStatus(cause: DesktopSshEnvironmentRequestCause): number | null {
  if (
    cause instanceof RemoteEnvironmentAuthUndeclaredStatusError ||
    cause instanceof SshHttpBridgeError
  ) {
    return cause.status ?? null;
  }
  if (isEnvironmentRequestInvalidError(cause)) {
    return 400;
  }
  if (isEnvironmentAuthInvalidError(cause)) {
    return 401;
  }
  if (isEnvironmentScopeRequiredError(cause)) {
    return 403;
  }
  if (isEnvironmentOperationForbiddenError(cause)) {
    return 403;
  }
  if (isEnvironmentInternalError(cause)) {
    return 500;
  }
  return null;
}

export class DesktopSshEnvironmentRequestError extends Data.TaggedError(
  "DesktopSshEnvironmentRequestError",
)<{
  readonly operation: DesktopSshEnvironmentRequestOperation;
  readonly cause: DesktopSshEnvironmentRequestCause;
  readonly sshHttpStatus: number | null;
}> {
  override get message() {
    const prefix = this.sshHttpStatus === null ? "" : `[ssh_http:${this.sshHttpStatus}] `;
    return `${prefix}SSH remote API request failed during ${this.operation}.`;
  }
}

const withLoopbackSshApi =
  <A, R>(
    operation: DesktopSshEnvironmentRequestOperation,
    use: (httpBaseUrl: string) => Effect.Effect<A, RemoteEnvironmentAuthError, R>,
  ) =>
  (httpBaseUrl: string): Effect.Effect<A, DesktopSshEnvironmentRequestError, R> =>
    resolveLoopbackSshHttpBaseUrl(httpBaseUrl).pipe(
      Effect.flatMap(use),
      Effect.mapError(
        (cause) =>
          new DesktopSshEnvironmentRequestError({
            operation,
            cause,
            sshHttpStatus: readSshHttpStatus(cause),
          }),
      ),
    );

export const CLOUD_MACHINE_READY_WINDOW_MS = 10 * 60_000;

export const requireReadiedCloudMachine = Effect.fn("desktop.ipc.sshEnvironment.cloudMachine")(
  function* (alias: string) {
    if (!isCloudMachineAlias(alias)) return;
    const environment = yield* DesktopEnvironment.DesktopEnvironment;
    const fileSystem = yield* FileSystem.FileSystem;
    const conf = environment.path.join(
      environment.homeDirectory,
      ".ssh",
      "ntpo-cloud",
      `${alias}.conf`,
    );
    const info = yield* fileSystem.stat(conf).pipe(Effect.option);
    if (Option.isNone(info))
      return yield* new SshInvalidTargetError({
        message: "This cloud machine belongs to another ntpo server. Open it from that server.",
      });
    const modified = Option.match(info.value.mtime, {
      onNone: () => 0,
      onSome: (date) => date.getTime(),
    });
    if ((yield* Clock.currentTimeMillis) - modified > CLOUD_MACHINE_READY_WINDOW_MS)
      return yield* new SshInvalidTargetError({
        message: "Prepare this cloud machine from Settings → Connections → Cloud machines first.",
      });
  },
);

export const discoverSshHosts = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.DISCOVER_SSH_HOSTS_CHANNEL,
  payload: Schema.Void,
  result: Schema.Array(DesktopDiscoveredSshHostSchema),
  handler: Effect.fn("desktop.ipc.sshEnvironment.discoverHosts")(function* () {
    const sshEnvironment = yield* DesktopSshEnvironment.DesktopSshEnvironment;
    return yield* sshEnvironment.discoverHosts();
  }),
});

const tmuxHost = Effect.fn("desktop.ipc.sshEnvironment.tmuxHost")(function* (
  input: DesktopTmuxRequest,
) {
  const env = yield* DesktopEnvironment.DesktopEnvironment;
  if (env.isDevelopment && process.env.NTPO_DEV_SSH !== "on")
    return { kind: "error", code: "disabled" } as const;
  const service = yield* DesktopSshEnvironment.DesktopSshEnvironment;
  if (
    !validAlias(input.alias) ||
    !(yield* service.discoverHosts()).some(
      (h) => h.source === "ssh-config" && h.alias === input.alias,
    )
  )
    return { kind: "error", code: "host" } as const;
  yield* requireReadiedCloudMachine(input.alias);
  return { kind: "ready", ssh: yield* resolveSshCommand } as const;
});
export const openDeviceTerminal = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.DEVICE_TERMINAL_CHANNEL,
  payload: DeviceTerminalOpen,
  result: DesktopTmuxLaunchResult,
  handler: Effect.fn("desktop.ipc.sshEnvironment.openDeviceTerminal")(function* (input, event) {
    const host = yield* tmuxHost(input.target);
    if (host.kind === "error") return host;
    return yield* Effect.promise(() => openTerminal(host.ssh, input, event));
  }),
});
export const deviceTerminalAction = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.DEVICE_TERMINAL_ACTION_CHANNEL,
  payload: DeviceTerminalAction,
  result: Schema.Boolean,
  handler: (input, event) => Effect.sync(() => terminalAction(input, event?.sender)),
});
export const readTmux = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.SSH_TMUX_READ_CHANNEL,
  payload: DesktopTmuxRequest,
  result: DesktopTmuxResult,
  handler: Effect.fn("desktop.ipc.sshEnvironment.readTmux")(function* (input) {
    const host = yield* tmuxHost(input);
    if (host.kind === "error") return host;
    const env = yield* DesktopEnvironment.DesktopEnvironment;
    const result = yield* Effect.promise(() => readRemoteTmux(host.ssh, input));
    observe(loopFile(env.homeDirectory), input, result);
    return result;
  }),
});
export const closeTmuxPane = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.SSH_TMUX_CLOSE_CHANNEL,
  payload: DesktopTmuxCloseRequest,
  result: DesktopTmuxCloseResult,
  handler: Effect.fn("desktop.ipc.sshEnvironment.closeTmuxPane")(function* (input) {
    const host = yield* tmuxHost(input);
    if (host.kind === "error") return host;
    return yield* Effect.promise(() => closeRemoteTmuxPane(host.ssh, input));
  }),
});
export const closeTmuxSession = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.SSH_TMUX_CLOSE_SESSION_CHANNEL,
  payload: DesktopTmuxCloseSessionRequest,
  result: DesktopTmuxCloseResult,
  handler: Effect.fn("desktop.ipc.sshEnvironment.closeTmuxSession")(function* (input) {
    const host = yield* tmuxHost(input);
    if (host.kind === "error") return host;
    return yield* Effect.promise(() => closeRemoteTmuxSession(host.ssh, input));
  }),
});
export const resolveSshHost = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.RESOLVE_SSH_HOST_CHANNEL,
  payload: Schema.String,
  result: DesktopSshEnvironmentTargetSchema,
  handler: Effect.fn("desktop.ipc.sshEnvironment.resolveHost")(function* (alias) {
    const sshEnvironment = yield* DesktopSshEnvironment.DesktopSshEnvironment;
    return yield* sshEnvironment.resolveHost(alias);
  }),
});

export const ensureSshEnvironment = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.ENSURE_SSH_ENVIRONMENT_CHANNEL,
  payload: DesktopSshEnvironmentEnsureInputSchema,
  result: DesktopSshEnvironmentEnsureResultSchema,
  handler: Effect.fn("desktop.ipc.sshEnvironment.ensureEnvironment")(function* (
    { target, options, requestId, caller, attemptContext },
    event,
  ) {
    const sshEnvironment = yield* DesktopSshEnvironment.DesktopSshEnvironment;
    yield* requireReadiedCloudMachine(target.alias);
    const { penNodeId, ...ensureOptions } = options ?? {};

    if (penNodeId !== undefined) {
      if (ensureOptions.issuePairingToken !== false)
        return yield* new SshInvalidTargetError({
          message: "A Pen machine is never paired with; it is signed in to as a Pen member.",
        });
      return yield* new SshInvalidTargetError({
        message: "Pen machines are not available in ntpo.",
      });
    }
    yield* Effect.annotateCurrentSpan({
      senderId: event?.sender.id,
      caller: caller ?? "unknown",
      requestId,
      requestedTargetKey: targetConnectionKey(target),
      ...attemptContext,
    });
    const span = yield* Effect.currentSpan.pipe(Effect.option);
    const annotate = (fields: Record<string, unknown>) => {
      if (Option.isSome(span)) {
        for (const [key, value] of Object.entries(fields)) span.value.attribute(key, value);
      }
    };
    let detached = false;
    const send = (channel: string, payload: unknown) => {
      if (detached || requestId === undefined || event?.sender.send === undefined) return;
      try {
        const sender = event.sender;
        if (
          "isDestroyed" in sender &&
          typeof sender.isDestroyed === "function" &&
          sender.isDestroyed()
        ) {
          detached = true;
          annotate({ observerDetached: true });
          return;
        }
        sender.send?.(channel, payload);
      } catch {
        detached = true;
        annotate({ observerDetached: true });
      }
    };
    let answered = false;
    return yield* sshEnvironment
      .ensureEnvironment(target, {
        ...ensureOptions,
        onPreparationProgress: (progress) => {
          annotate({
            operationId: progress.operationId,
            ...(progress.outcome === undefined ? {} : { preparationOutcome: progress.outcome }),
          });
          send(IpcChannels.SSH_ENVIRONMENT_PROGRESS_CHANNEL, { requestId, ...progress });
        },
        onPreparationAdmission: (admission) => annotate({ ...admission }),
      })
      .pipe(
        Effect.provideService(SshHostAnswered, () => {
          if (answered || requestId === undefined) return;
          answered = true;
          send(IpcChannels.SSH_ENVIRONMENT_ANSWERED_CHANNEL, requestId);
        }),
        Effect.tap((result) =>
          Effect.annotateCurrentSpan({
            outcome: "type" in result ? "pending" : "ready",
            key: targetConnectionKey(result.target),
          }),
        ),
        Effect.tapError((error) =>
          Effect.annotateCurrentSpan({
            outcome: error._tag === "SshEnsureSupersededError" ? "superseded" : "failed",
          }),
        ),
        Effect.catchIf(DesktopSshEnvironment.isDesktopSshPasswordPromptCancellation, (error) =>
          Effect.succeed({
            type: DesktopSshPasswordPromptCancelledType,
            message: error.message,
          }),
        ),
      );
  }),
});

export const getSshHostStatus = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.SSH_HOST_STATUS_CHANNEL,
  payload: DesktopSshHostStatusInputSchema,
  result: SshHostResult,
  handler: Effect.fn("desktop.ipc.sshEnvironment.status")(function* ({ target }) {
    const sshEnvironment = yield* DesktopSshEnvironment.DesktopSshEnvironment;
    return yield* sshEnvironment.status(target);
  }),
});

export const updateSshRuntime = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.SSH_RUNTIME_UPDATE_CHANNEL,
  payload: DesktopSshRuntimeUpdateInputSchema,
  result: SshHostResult,
  handler: Effect.fn("desktop.ipc.sshEnvironment.update")(function* ({ target, mode }) {
    const sshEnvironment = yield* DesktopSshEnvironment.DesktopSshEnvironment;
    yield* requireReadiedCloudMachine(target.alias);
    return yield* sshEnvironment.update(target, mode);
  }),
});

export const disconnectSshEnvironment = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.DISCONNECT_SSH_ENVIRONMENT_CHANNEL,
  payload: DesktopSshEnvironmentTargetSchema,
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.sshEnvironment.disconnectEnvironment")(function* (target) {
    const sshEnvironment = yield* DesktopSshEnvironment.DesktopSshEnvironment;
    yield* sshEnvironment.disconnectEnvironment(target);
  }),
});

export const fetchSshEnvironmentDescriptor = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.FETCH_SSH_ENVIRONMENT_DESCRIPTOR_CHANNEL,
  payload: DesktopSshHttpBaseUrlInputSchema,
  result: ExecutionEnvironmentDescriptor,
  handler: Effect.fn("desktop.ipc.sshEnvironment.fetchDescriptor")(function* ({ httpBaseUrl }) {
    return yield* withLoopbackSshApi("fetch-environment-descriptor", (resolvedHttpBaseUrl) =>
      fetchRemoteEnvironmentDescriptor({ httpBaseUrl: resolvedHttpBaseUrl }),
    )(httpBaseUrl);
  }),
});

export const bootstrapSshBearerSession = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.BOOTSTRAP_SSH_BEARER_SESSION_CHANNEL,
  payload: DesktopSshBearerBootstrapInputSchema,
  result: AuthAccessTokenResult,
  handler: Effect.fn("desktop.ipc.sshEnvironment.bootstrapBearerSession")(function* ({
    httpBaseUrl,
    credential,
  }) {
    return yield* withLoopbackSshApi("bootstrap-bearer-session", (resolvedHttpBaseUrl) =>
      bootstrapRemoteBearerSession({
        httpBaseUrl: resolvedHttpBaseUrl,
        credential,
      }),
    )(httpBaseUrl);
  }),
});

export const fetchSshSessionState = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.FETCH_SSH_SESSION_STATE_CHANNEL,
  payload: DesktopSshBearerRequestInputSchema,
  result: AuthSessionState,
  handler: Effect.fn("desktop.ipc.sshEnvironment.fetchSessionState")(function* ({
    httpBaseUrl,
    bearerToken,
  }) {
    return yield* withLoopbackSshApi("fetch-session-state", (resolvedHttpBaseUrl) =>
      fetchRemoteSessionState({
        httpBaseUrl: resolvedHttpBaseUrl,
        bearerToken,
      }),
    )(httpBaseUrl);
  }),
});

export const issueSshWebSocketTicket = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.ISSUE_SSH_WEBSOCKET_TOKEN_CHANNEL,
  payload: DesktopSshBearerRequestInputSchema,
  result: AuthWebSocketTicketResultJson,
  handler: Effect.fn("desktop.ipc.sshEnvironment.issueWebSocketTicket")(function* ({
    httpBaseUrl,
    bearerToken,
  }) {
    return yield* withLoopbackSshApi("issue-websocket-ticket", (resolvedHttpBaseUrl) =>
      issueRemoteWebSocketTicket({
        httpBaseUrl: resolvedHttpBaseUrl,
        bearerToken,
      }),
    )(httpBaseUrl);
  }),
});

export const resolveSshPasswordPrompt = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.RESOLVE_SSH_PASSWORD_PROMPT_CHANNEL,
  payload: DesktopSshPasswordPromptResolutionInputSchema,
  result: Schema.Void,
  handler: Effect.fn("desktop.ipc.sshEnvironment.resolvePasswordPrompt")(function* ({
    requestId,
    password,
  }) {
    const prompts = yield* DesktopSshPasswordPrompts.DesktopSshPasswordPrompts;
    yield* prompts.resolve({ requestId, password });
  }),
});
