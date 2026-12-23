import type {
  AuthEnvironmentScope,
  DesktopDiscoveredSshHost,
  DesktopSshEnvironmentReadyOrPending,
  DesktopSshEnvironmentTarget,
  SshHostResult,
  SshRuntimeUpdateMode,
} from "@ntpo/contracts";
import { AuthStandardClientScopes } from "@ntpo/contracts";
import * as NetService from "@ntpo/shared/Net";
import * as SshAuth from "@ntpo/ssh/auth";
import { resolveSshTarget, SshHostAnswered } from "@ntpo/ssh/command";
import { discoverSshHosts } from "@ntpo/ssh/config";
import {
  SshCommandError,
  SshEnsureSupersededError,
  SshHostDiscoveryError,
  SshInvalidTargetError,
  SshLaunchError,
  SshPairingError,
  SshPasswordPromptError,
  SshPreparationTimeoutError,
  SshReadinessError,
} from "@ntpo/ssh/errors";
import * as SshTunnel from "@ntpo/ssh/tunnel";
import { PEN_EXACT_ALIAS } from "@ntpo/ssh/penRoute";
import * as Context from "effect/Context";
import type * as Digest from "effect/crypto/Digest";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as HttpClient from "effect/http/HttpClient";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as DesktopSshPasswordPrompts from "./DesktopSshPasswordPrompts.ts";

export type DesktopSshEnvironmentRuntimeServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | Digest.Digest
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | HttpClient.HttpClient
  | NetService.NetService;

export type DesktopSshEnvironmentOperationError =
  | SshCommandError
  | SshInvalidTargetError
  | SshLaunchError
  | SshEnsureSupersededError
  | SshPreparationTimeoutError
  | SshPairingError
  | SshReadinessError
  | SshPasswordPromptError
  | NetService.NetError;

export type DesktopSshEnvironmentDiscoverError = SshHostDiscoveryError;

export type DesktopSshEnvironmentEnsureOptions = Pick<
  SshTunnel.SshEnvironmentEnsureOptions,
  | "issuePairingToken"
  | "keyOnly"
  | "installation"
  | "preparedAttachmentId"
  | "onPreparationProgress"
  | "onPreparationAdmission"
>;

export class DesktopSshEnvironment extends Context.Service<
  DesktopSshEnvironment,
  {
    readonly discoverHosts: (input?: {
      readonly homeDir?: string;
    }) => Effect.Effect<readonly DesktopDiscoveredSshHost[], DesktopSshEnvironmentDiscoverError>;
    readonly resolveHost: (
      alias: string,
    ) => Effect.Effect<DesktopSshEnvironmentTarget, SshCommandError | SshInvalidTargetError>;
    readonly ensureEnvironment: (
      target: DesktopSshEnvironmentTarget,
      options?: DesktopSshEnvironmentEnsureOptions,
    ) => Effect.Effect<DesktopSshEnvironmentReadyOrPending, DesktopSshEnvironmentOperationError>;

    readonly issuePenMemberSession: (
      target: DesktopSshEnvironmentTarget,
      self: { readonly selfNodeId: string; readonly selfName: string },
    ) => Effect.Effect<
      {
        readonly token: string;
        readonly expiresAt: string | null;
        readonly scopes: ReadonlyArray<AuthEnvironmentScope>;
      },
      DesktopSshEnvironmentOperationError
    >;
    readonly status: (
      target: DesktopSshEnvironmentTarget,
    ) => Effect.Effect<SshHostResult, DesktopSshEnvironmentOperationError>;
    readonly update: (
      target: DesktopSshEnvironmentTarget,
      mode?: SshRuntimeUpdateMode,
    ) => Effect.Effect<SshHostResult, DesktopSshEnvironmentOperationError>;
    readonly disconnectEnvironment: (
      target: DesktopSshEnvironmentTarget,
    ) => Effect.Effect<void, DesktopSshEnvironmentOperationError>;

    readonly revalidateTunnels: Effect.Effect<void>;
    readonly closeAllTunnels: Effect.Effect<void>;
  }
>()("@ntpo/desktop/ssh/DesktopSshEnvironment") {}

export interface DesktopSshEnvironmentLayerOptions {
  readonly resolveCliRunner?: Effect.Effect<SshTunnel.RemoteNtpoRunnerOptions>;
}

const PEN_MEMBER_SESSION_TTL = "24h";

function discoverDesktopSshHostsEffect(input?: { readonly homeDir?: string }) {
  return discoverSshHosts(input ?? {});
}

export function isDesktopSshPasswordPromptCancellation(
  error: unknown,
): error is SshPasswordPromptError {
  return (
    error instanceof SshPasswordPromptError &&
    DesktopSshPasswordPrompts.isDesktopSshPasswordPromptCancellation(error.cause)
  );
}

function unexpectedPasswordPromptError(error: never): never {
  throw new Error(`Unhandled desktop SSH password prompt error: ${String(error)}`);
}

function toSshPasswordPromptError(
  cause: DesktopSshPasswordPrompts.DesktopSshPasswordPromptRequestError,
): SshPasswordPromptError {
  let message: string;
  switch (cause._tag) {
    case "DesktopSshPromptRequestIdGenerationError":
      message = "Secure randomness is unavailable.";
      break;
    case "DesktopSshPromptWindowUnavailableError":
    case "DesktopSshPromptPresentationError":
      message = "ntpo window is not available for SSH authentication.";
      break;
    case "DesktopSshPromptTimedOutError":
      message = `SSH authentication timed out for ${cause.destination}.`;
      break;
    case "DesktopSshPromptCancelledError":
      message = `SSH authentication cancelled for ${cause.destination}.`;
      break;
    case "DesktopSshPromptWindowClosedError":
      message = "SSH authentication was cancelled because the app window closed.";
      break;
    case "DesktopSshPromptServiceStoppedError":
      message = "SSH password prompt service stopped.";
      break;
    default:
      return unexpectedPasswordPromptError(cause);
  }
  return new SshPasswordPromptError({ message, cause });
}

const makePasswordPrompt = (
  prompts: DesktopSshPasswordPrompts.DesktopSshPasswordPrompts["Service"],
): SshAuth.SshPasswordPrompt["Service"] => ({
  isAvailable: true,
  request: (request: SshAuth.SshPasswordRequest) =>
    prompts.request(request).pipe(Effect.mapError(toSshPasswordPromptError)),
});

export const make = Effect.gen(function* () {
  const manager = yield* SshTunnel.SshEnvironmentManager;
  const prompts = yield* DesktopSshPasswordPrompts.DesktopSshPasswordPrompts;
  const runtimeContext = yield* Effect.context<DesktopSshEnvironmentRuntimeServices>();
  const passwordPrompt = SshAuth.SshPasswordPrompt.of(makePasswordPrompt(prompts));
  const keyOnlyPasswordPrompt = SshAuth.SshPasswordPrompt.of({
    isAvailable: false,
    request: () =>
      Effect.fail(new SshPasswordPromptError({ message: "SSH key authentication is required." })),
  });
  const generations = new Map<string, number>();
  const preparations = new Map<string, { answered: boolean; listeners: Set<() => void> }>();
  const targetKey = (target: DesktopSshEnvironmentTarget) =>
    JSON.stringify([target.alias, target.hostname, target.username, target.port]);
  const cancelledResult = (target: DesktopSshEnvironmentTarget): SshHostResult => ({
    kind: "error",
    code: "cancelled",
    message: `SSH runtime request cancelled for ${target.alias || target.hostname}.`,
  });
  const withCurrentRequest = (
    target: DesktopSshEnvironmentTarget,
    operation: (
      isCurrent: () => boolean,
    ) => Effect.Effect<SshHostResult, DesktopSshEnvironmentOperationError>,
  ) =>
    Effect.gen(function* () {
      const key = targetKey(target);
      const generation = generations.get(key) ?? 0;
      const isCurrent = () => (generations.get(key) ?? 0) === generation;
      const result = yield* operation(isCurrent).pipe(
        Effect.catch((error) =>
          isCurrent() ? Effect.fail(error) : Effect.succeed(cancelledResult(target)),
        ),
      );
      return isCurrent() ? result : cancelledResult(target);
    });
  const readStatus = (target: DesktopSshEnvironmentTarget) =>
    manager
      .status(target)
      .pipe(
        Effect.provideService(SshAuth.SshPasswordPrompt, keyOnlyPasswordPrompt),
        Effect.provide(runtimeContext),
      );

  return DesktopSshEnvironment.of({
    discoverHosts: (input) =>
      discoverDesktopSshHostsEffect(input).pipe(
        Effect.provide(runtimeContext),
        Effect.withSpan("desktop.ssh.discoverHosts"),
      ),
    resolveHost: (alias) =>
      resolveSshTarget(alias.trim()).pipe(
        Effect.provide(runtimeContext),
        Effect.withSpan("desktop.ssh.resolveHost"),
      ),
    ensureEnvironment: (target, ensureOptions) =>
      Effect.gen(function* () {
        const onAnswered = yield* SshHostAnswered;
        const listener = () => {
          try {
            onAnswered?.();
          } catch {}
        };
        const key = targetKey(target);
        const safelyNotify =
          <A>(notify: ((value: A) => void) | undefined) =>
          (value: A) => {
            try {
              notify?.(value);
            } catch {}
          };
        const managerOptions =
          ensureOptions === undefined
            ? undefined
            : {
                ...ensureOptions,
                ...(ensureOptions.onPreparationProgress === undefined
                  ? {}
                  : {
                      onPreparationProgress: safelyNotify(ensureOptions.onPreparationProgress),
                    }),
                ...(ensureOptions.onPreparationAdmission === undefined
                  ? {}
                  : {
                      onPreparationAdmission: safelyNotify(ensureOptions.onPreparationAdmission),
                    }),
              };
        return yield* Effect.acquireUseRelease(
          Effect.sync(() => {
            const preparation = preparations.get(key) ?? { answered: false, listeners: new Set() };
            preparations.set(key, preparation);
            preparation.listeners.add(listener);
            return preparation;
          }),
          (preparation) =>
            Effect.gen(function* () {
              if (preparation.answered) listener();
              return yield* manager.ensureEnvironment(target, managerOptions).pipe(
                Effect.provideService(SshHostAnswered, () => {
                  if (preparations.get(key) !== preparation || preparation.answered) return;
                  preparation.answered = true;
                  for (const notify of preparation.listeners) notify();
                }),
              );
            }),
          (preparation) =>
            Effect.sync(() => {
              preparation.listeners.delete(listener);
              if (preparation.listeners.size === 0 && preparations.get(key) === preparation)
                preparations.delete(key);
            }),
        );
      }).pipe(
        Effect.provideService(SshAuth.SshPasswordPrompt, passwordPrompt),
        Effect.provide(runtimeContext),
        Effect.withSpan("desktop.ssh.ensureEnvironment"),
      ),
    issuePenMemberSession: (target, self) =>
      manager
        .issueClientSession(target, {
          penMember: self.selfNodeId,
          label: `ntpo desktop on ${self.selfName} (Pen)`,
          ttl: PEN_MEMBER_SESSION_TTL,
          scopes: AuthStandardClientScopes,
          installation: "existing-only",
        })
        .pipe(
          Effect.provideService(SshAuth.SshPasswordPrompt, keyOnlyPasswordPrompt),
          Effect.provide(runtimeContext),
          Effect.withSpan("desktop.ssh.issuePenMemberSession"),
        ),
    status: (target) =>
      withCurrentRequest(target, () => readStatus(target)).pipe(
        Effect.withSpan("desktop.ssh.status"),
      ),
    update: (target, mode = "when_idle") =>
      withCurrentRequest(target, (isCurrent) =>
        manager
          .ensureEnvironment(target, {
            refreshRuntime: true,
            confirmReplacement: mode === "now",
            keyOnly: true,
            issuePairingToken: false,
          })
          .pipe(
            Effect.provideService(SshAuth.SshPasswordPrompt, keyOnlyPasswordPrompt),
            Effect.provide(runtimeContext),

            Effect.matchEffect({
              onFailure: () =>
                isCurrent() ? readStatus(target) : Effect.succeed(cancelledResult(target)),
              onSuccess: () =>
                isCurrent() ? readStatus(target) : Effect.succeed(cancelledResult(target)),
            }),
          ),
      ).pipe(Effect.withSpan("desktop.ssh.update")),
    disconnectEnvironment: (target) =>
      Effect.suspend(() => {
        const key = targetKey(target);

        generations.set(key, (generations.get(key) ?? 0) + 1);
        preparations.delete(key);
        return manager.disconnectEnvironment(target);
      }).pipe(
        Effect.provideService(SshAuth.SshPasswordPrompt, passwordPrompt),
        Effect.provide(runtimeContext),
        Effect.withSpan("desktop.ssh.disconnectEnvironment"),
      ),
    revalidateTunnels: manager
      .revalidateTunnels()
      .pipe(
        Effect.provideService(SshAuth.SshPasswordPrompt, passwordPrompt),
        Effect.provide(runtimeContext),
        Effect.withSpan("desktop.ssh.revalidateTunnels"),
      ),
    closeAllTunnels: manager.closeAllTunnels,
  });
});

export const layer = (options: DesktopSshEnvironmentLayerOptions = {}) =>
  Layer.effect(DesktopSshEnvironment, make).pipe(
    Layer.provide(
      SshTunnel.SshEnvironmentManager.layer({
        leaveRemoteServerRunning: true,
        ...(options.resolveCliRunner === undefined
          ? {}
          : { resolveCliRunner: options.resolveCliRunner }),
        resolveCanonicalHostKey: (target) =>
          Effect.sync(() => {
            const alias = target.alias.trim();
            if (alias === "") return undefined;
            const exact = PEN_EXACT_ALIAS.exec(alias);
            return exact === null ? undefined : `pen-node:${exact[1]}`;
          }),
      }),
    ),
  );
