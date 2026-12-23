import {
  ServerSettingsError,
  type AuthSessionId,
  type ProviderInstanceId,
  type ProviderInstanceMutation,
  type ServerSettings,
  type ServerSettingsPatch,
} from "@ntpo/contracts";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
// @effect-diagnostics-next-line nodeBuiltinImport:off -- fingerprints and process-local revision epochs contain no plaintext configuration.
import * as NodeCrypto from "node:crypto";
import * as Settings from "../serverSettings.ts";
import * as SessionStore from "../auth/SessionStore.ts";

export type SettingsRevision = { readonly epoch: string; readonly sequence: number };
export const instanceFingerprint = (instance: unknown) =>
  NodeCrypto.createHash("sha256")
    .update(
      JSON.stringify(instance, (_key, value: unknown) =>
        value !== null && typeof value === "object" && !Array.isArray(value)
          ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
          : value,
      ) ?? "null",
    )
    .digest("hex");
/**
 * Rejects an upsert whose client-confirmed instance no longer matches the stored one; null means
 * none was stored. Clients see redacted settings, so both sides are compared in that form. Called
 * under the settings lock.
 */
export const ensureExpectedProviderInstance = (
  settings: ServerSettings,
  mutation: ProviderInstanceMutation,
  settingsPath: string,
) => {
  if (mutation.operation !== "upsert" || mutation.expectedInstance === undefined)
    return Effect.void;
  const current =
    Settings.redactServerSettingsForClient(settings).providerInstances[mutation.instanceId];
  return (
    mutation.expectedInstance === null
      ? current === undefined
      : current !== undefined &&
        instanceFingerprint(current) === instanceFingerprint(mutation.expectedInstance)
  )
    ? Effect.void
    : Effect.fail(
        new ServerSettingsError({
          settingsPath,
          operation: "normalize",
          providerInstanceId: mutation.instanceId,
          code: "provider_instance_stale",
        }),
      );
};
class RouteSettingsError extends ServerSettingsError {
  declare readonly explanation: string;
  static explained(explanation: string) {
    return Object.assign(
      new RouteSettingsError({ settingsPath: "<provider-route>", operation: "normalize" }),
      { explanation },
    );
  }
  override get message() {
    return this.explanation;
  }
}
/** Internal coordination port. Settings owns persistence; the facade owns authorization.
 * The short admission lock serializes reservation with atomic settings commits;
 * pending revisions fence only the affected instances while hydration runs. */
export class CodexRouteState extends Context.Service<
  CodexRouteState,
  {
    readonly admission: Semaphore.Semaphore;
    readonly revision: () => SettingsRevision;
    readonly reserveUse: (
      id: ProviderInstanceId,
    ) => Effect.Effect<void, ServerSettingsError, Scope.Scope>;
    readonly validate: (
      current: ServerSettings,
      next: ServerSettings,
    ) => Effect.Effect<void, ServerSettingsError>;
    readonly committed: (
      current: ServerSettings,
      next: ServerSettings,
    ) => Effect.Effect<SettingsRevision>;
    readonly applied: (revision: SettingsRevision, failed?: boolean) => Effect.Effect<void>;
    readonly watcherStopped: Effect.Effect<void>;
    readonly awaitApplied: (
      ids: ReadonlyArray<ProviderInstanceId>,
    ) => Effect.Effect<void, ServerSettingsError>;
  }
>()("ntpo/provider/CodexRouteService/CodexRouteState") {}
const makeState = Effect.gen(function* () {
  const admission = yield* Semaphore.make(1);
  const epoch = NodeCrypto.randomUUID();
  let sequence = 0;
  const pending = new Map<
    number,
    {
      readonly ids: ReadonlyArray<string>;
      readonly ack: Deferred.Deferred<void, ServerSettingsError>;
    }
  >();
  const awaitingApplication = (id: string) =>
    [...pending.values()].some((entry) => entry.ids.includes(id));
  const revision = () => ({ epoch, sequence });
  const awaitApplied = (ids: ReadonlyArray<ProviderInstanceId>) =>
    Effect.forEach(
      [...pending.values()].filter((entry) =>
        entry.ids.some((id) => ids.includes(id as ProviderInstanceId)),
      ),
      ({ ack }) => Deferred.await(ack),
      { discard: true },
    ).pipe(
      Effect.timeout("30 seconds"),
      Effect.mapError(() =>
        RouteSettingsError.explained(
          "Settings may be saved, but provider application is unconfirmed. Refresh and retry.",
        ),
      ),
    );
  return CodexRouteState.of({
    admission,
    revision,
    reserveUse: (id) =>
      admission.withPermits(1)(
        Effect.suspend(() =>
          awaitingApplication(id)
            ? Effect.fail(
                RouteSettingsError.explained(
                  "Provider settings are awaiting application. Refresh and retry.",
                ),
              )
            : Effect.void,
        ),
      ),
    validate: (current, next) =>
      Effect.gen(function* () {
        for (const id of new Set([
          ...Object.keys(current.providerInstances),
          ...Object.keys(next.providerInstances),
        ])) {
          if (
            instanceFingerprint(current.providerInstances[id as ProviderInstanceId]) !==
              instanceFingerprint(next.providerInstances[id as ProviderInstanceId]) &&
            awaitingApplication(id)
          )
            return yield* RouteSettingsError.explained(
              "Provider settings are awaiting application. Refresh and retry.",
            );
        }
      }),
    committed: (current, next) =>
      Effect.gen(function* () {
        sequence++;
        const ids = [
          ...new Set([
            ...Object.keys(current.providerInstances),
            ...Object.keys(next.providerInstances),
          ]),
        ]
          .map((id) => id as ProviderInstanceId)
          .filter(
            (id) =>
              instanceFingerprint(current.providerInstances[id]) !==
              instanceFingerprint(next.providerInstances[id]),
          );
        if (ids.length > 0)
          pending.set(sequence, { ids, ack: yield* Deferred.make<void, ServerSettingsError>() });
        return revision();
      }),
    applied: (applied, failed = false) =>
      Effect.gen(function* () {
        if (applied.epoch !== epoch) return;
        const entry = pending.get(applied.sequence);
        if (!entry) return;
        if (failed) {
          yield* Deferred.fail(
            entry.ack,
            RouteSettingsError.explained(
              "Settings may be saved, but provider application failed. Refresh and retry.",
            ),
          );
          return;
        }
        yield* Deferred.succeed(entry.ack, undefined);
        pending.delete(applied.sequence);
      }),
    watcherStopped: Effect.suspend(() =>
      Effect.forEach(
        [...pending.values()],
        ({ ack }) =>
          Deferred.fail(
            ack,
            RouteSettingsError.explained(
              "Settings may be saved, but the provider watcher stopped. Refresh and retry.",
            ),
          ),
        { discard: true },
      ),
    ),
    awaitApplied,
  });
});
export const layerState = Layer.effect(CodexRouteState, makeState);

export class CodexRouteService extends Context.Service<
  CodexRouteService,
  {
    readonly mutateProviderInstance: (
      input: { readonly mutation: ProviderInstanceMutation; readonly patch?: ServerSettingsPatch },
      caller: { readonly kind: "client"; readonly sessionId: AuthSessionId },
      authorizeAtCommit?: Effect.Effect<void, ServerSettingsError>,
    ) => Effect.Effect<ServerSettings, ServerSettingsError>;
    readonly reserveUse: (
      id: ProviderInstanceId,
    ) => Effect.Effect<void, ServerSettingsError, Scope.Scope>;
  }
>()("ntpo/provider/CodexRouteService") {}
const make = Effect.gen(function* () {
  const state = yield* CodexRouteState;
  const settings = yield* Settings.ServerSettingsService;
  const sessions = yield* SessionStore.SessionStore;
  return CodexRouteService.of({
    reserveUse: state.reserveUse,
    mutateProviderInstance: (input, caller, authorizeAtCommit) =>
      Effect.gen(function* () {
        const authorize = Effect.gen(function* () {
          if (authorizeAtCommit) yield* authorizeAtCommit;
          const active = yield* sessions
            .listActive()
            .pipe(
              Effect.mapError(() =>
                RouteSettingsError.explained("Could not authorize this client."),
              ),
            );
          const session = active.find((value) => value.sessionId === caller.sessionId);
          const permissions = session?.permissions ?? session?.scopes ?? [];
          if (!session || !permissions.includes("providers:manage"))
            return yield* RouteSettingsError.explained("This client cannot manage providers.");
          if (authorizeAtCommit) yield* authorizeAtCommit;
        });
        yield* authorize;
        return yield* settings.updateProviderInstance(input.mutation, input.patch, authorize);
      }),
  });
});
export const layer = Layer.effect(CodexRouteService, make);
