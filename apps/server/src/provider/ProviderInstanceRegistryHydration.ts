import * as CodexRoute from "./CodexRouteService.ts";
import * as Option from "effect/Option";
import * as McpProviderSessions from "@ntpo/provider-core/server/McpProviderSessions";
import {
  CLOUD_SIBLING_DRIVERS,
  defaultInstanceIdForDriver,
  implicitDefaultInstance,
  ProviderInstanceId,
  providerInstanceConfigEnabledFlag,
  resolveProviderInstanceEnabled,
  type ProviderInstanceConfig,
  type ProviderInstanceConfigMap,
  ServerSettings,
} from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import type * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";

import * as Settings from "../serverSettings.ts";
import { BUILT_IN_DRIVERS, type BuiltInDriversEnv } from "./builtInDrivers.ts";
import * as ProviderInstanceRegistry from "./ProviderInstanceRegistry.ts";
import * as ProviderInstanceRegistryMutator from "./ProviderInstanceRegistryMutator.ts";
import * as ProviderOrchestrationAdapterInfrastructure from "./ProviderOrchestrationAdapterInfrastructure.ts";
import * as ProviderHostLive from "./ProviderHostLive.ts";
import type * as ProviderHost from "@ntpo/provider-core/server/ProviderHost";
import type * as BackgroundPolicy from "../background/BackgroundPolicy.ts";
import * as ServerConfig from "../config.ts";
import { cachedResolveSecret } from "../secrets/secretResolver.ts";

type ProviderInstanceRegistryHydrationEnv =
  | Exclude<
      BuiltInDriversEnv,
      | ProviderOrchestrationAdapterInfrastructure.ProviderOrchestrationAdapterInfrastructure
      | ProviderHost.ProviderHost
    >
  | Settings.ServerSettingsService
  | BackgroundPolicy.BackgroundPolicy
  | ServerConfig.ServerConfig
  | Path.Path
  | FileSystem.FileSystem
  // Adapter ids read which subagent threads predate short ids.
  | SqlClient.SqlClient;

export const deriveProviderInstanceConfigMap = (
  settings: ServerSettings,
): ProviderInstanceConfigMap => {
  const merged: Record<string, ProviderInstanceConfig> = { ...settings.providerInstances };

  for (const driver of BUILT_IN_DRIVERS) {
    if (driver.metadata.hasDefaultInstance === false) continue;
    const instanceId = defaultInstanceIdForDriver(driver.driverKind);
    if (instanceId in merged) continue;
    const implicit = implicitDefaultInstance(settings, driver.driverKind);
    if (!implicit.present) continue;
    merged[instanceId] = Object.hasOwn(CLOUD_SIBLING_DRIVERS, driver.driverKind)
      ? { driver: driver.driverKind, enabled: implicit.enabled }
      : { driver: driver.driverKind };
  }

  // Probe project-enabled instances even if disabled machine-wide; project threads can still route to them.
  for (const overrides of Object.values(settings.projectSettingsOverrides)) {
    for (const [rawInstanceId, projectOverride] of Object.entries(
      overrides?.providerInstances ?? {},
    )) {
      if (projectOverride.enabled !== true) continue;
      const instanceId = rawInstanceId as ProviderInstanceId;
      const existing = merged[instanceId];
      if (existing === undefined || resolveProviderInstanceEnabled(existing)) continue;
      merged[instanceId] = {
        ...existing,
        enabled: true,
        ...(providerInstanceConfigEnabledFlag(existing.config) === false
          ? { config: { ...(existing.config as Record<string, unknown>), enabled: true } }
          : {}),
      };
    }
  }

  return merged as ProviderInstanceConfigMap;
};

/** Reconciles one settings snapshot; every runtime built from it is bound to its revision. */
export const reconcileSnapshot = (
  mutator: ProviderInstanceRegistryMutator.ProviderInstanceRegistryMutatorShape,
  configMap: ProviderInstanceConfigMap,
  revision: CodexRoute.SettingsRevision | undefined,
  secretProviders?: ServerSettings["secretProviders"],
  deferSecrets?: boolean,
) => mutator.reconcile(configMap, secretProviders, deferSecrets);

const settingsWatcher = (
  suppliedChanges?: Stream.Stream<
    {
      readonly settings: ServerSettings;
      readonly revision: CodexRoute.SettingsRevision | undefined;
    },
    import("@ntpo/contracts").ServerSettingsError
  >,
  initial?: {
    readonly configMap: ProviderInstanceConfigMap;
    readonly revision: CodexRoute.SettingsRevision | undefined;
    readonly secretProviders?: ServerSettings["secretProviders"];
  },
) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      const mutator = yield* ProviderInstanceRegistryMutator.ProviderInstanceRegistryMutator;
      const serverSettings = yield* Settings.ServerSettingsService;
      const routeState = yield* Effect.serviceOption(CodexRoute.CodexRouteState);
      // Initial hydration runs here, not in the registry layer, so it carries its revision too.
      if (initial !== undefined)
        yield* reconcileSnapshot(
          mutator,
          initial.configMap,
          initial.revision,
          initial.secretProviders,
          true,
        );
      if (initial !== undefined && mutator.hydrateSecrets)
        yield* mutator.hydrateSecrets().pipe(Effect.forkScoped);
      const settingsChanges: Stream.Stream<
        {
          readonly settings: ServerSettings;
          readonly revision: CodexRoute.SettingsRevision | undefined;
        },
        import("@ntpo/contracts").ServerSettingsError
      > =
        suppliedChanges ??
        (serverSettings.subscribeProviderChanges
          ? yield* serverSettings.subscribeProviderChanges
          : (yield* serverSettings.subscribeChanges).pipe(
              Stream.map((settings) => ({ settings, revision: undefined })),
            ));
      yield* settingsChanges.pipe(
        Stream.runForEach((next) =>
          Effect.gen(function* () {
            if (next.revision !== undefined)
              return yield* reconcileSnapshot(
                mutator,
                deriveProviderInstanceConfigMap(next.settings),
                next.revision,
                next.settings.secretProviders,
              );
            // Read before the settings, so a commit in between can only make this look older.
            const revision = Option.isSome(routeState) ? routeState.value.revision() : undefined;
            const settings = yield* serverSettings.getSettings;
            yield* reconcileSnapshot(
              mutator,
              deriveProviderInstanceConfigMap(settings),
              revision,
              settings.secretProviders,
            );
          }).pipe(
            Effect.tap(() =>
              Option.isSome(routeState) && next.revision
                ? routeState.value.applied(next.revision)
                : Effect.void,
            ),
            Effect.tapCause(() =>
              Option.isSome(routeState) && next.revision
                ? routeState.value.applied(next.revision, true)
                : Effect.void,
            ),
            Effect.catchCause((cause) =>
              Effect.logError("ProviderInstanceRegistry reconcile failed", cause),
            ),
          ),
        ),
        Effect.onExit(() =>
          Option.isSome(routeState) ? routeState.value.watcherStopped : Effect.void,
        ),
        Effect.catchCause((cause) => Effect.logError("Provider settings watcher stopped", cause)),
        Effect.forkScoped,
      );
    }),
  );

export const providerHostLayer = Layer.fresh(ProviderHostLive.layer);

export const layerSettingsWatcher = settingsWatcher();

export const layer: Layer.Layer<
  ProviderInstanceRegistry.ProviderInstanceRegistry,
  never,
  ProviderInstanceRegistryHydrationEnv
> = Layer.unwrap(
  Effect.gen(function* () {
    const serverSettings = yield* Settings.ServerSettingsService;
    const routeState = yield* Effect.serviceOption(CodexRoute.CodexRouteState);
    const changes: Stream.Stream<
      {
        readonly settings: ServerSettings;
        readonly revision: CodexRoute.SettingsRevision | undefined;
      },
      import("@ntpo/contracts").ServerSettingsError
    > = serverSettings.subscribeProviderChanges
      ? yield* serverSettings.subscribeProviderChanges
      : (yield* serverSettings.subscribeChanges).pipe(
          Stream.map((settings) => ({ settings, revision: undefined })),
        );
    const admission = yield* ProviderOrchestrationAdapterInfrastructure.ProviderMemoryAdmission;
    const sessions = yield* McpProviderSessions.McpProviderSessions;
    // Override only the adapter construction context. The manager retains the raw slot.
    const fencedSessions = McpProviderSessions.McpProviderSessions.of({
      ...sessions,
      read: (threadId) => sessions.read(threadId).pipe(Effect.flatMap(admission.fence)),
    });
    const initial = yield* serverSettings
      .withSettingsSnapshot((settings) =>
        Effect.sync(() => ({
          settings,
          revision: Option.isSome(routeState) ? routeState.value.revision() : undefined,
        })),
      )
      .pipe(Effect.orElseSucceed(() => undefined));
    const initialConfigMap =
      initial === undefined
        ? ({} as ProviderInstanceConfigMap)
        : deriveProviderInstanceConfigMap(initial.settings);

    const layerMutable = ProviderInstanceRegistry.layer({
      drivers: BUILT_IN_DRIVERS,
      configMap: {} as ProviderInstanceConfigMap,
      invalidateSecrets: cachedResolveSecret.invalidate,
      resolveSecret: (reference) =>
        serverSettings.getSettings.pipe(
          Effect.flatMap((settings) =>
            Effect.tryPromise(() => cachedResolveSecret(settings.secretProviders, reference)),
          ),
        ),
    }).pipe(
      Layer.provide(ProviderOrchestrationAdapterInfrastructure.layer),
      Layer.provide(Layer.succeed(McpProviderSessions.McpProviderSessions, fencedSessions)),
      Layer.provide(
        Layer.succeed(
          ProviderOrchestrationAdapterInfrastructure.ProviderMemoryAdmission,
          admission,
        ),
      ),
      Layer.provide(providerHostLayer),
    );

    const afterInitial = changes.pipe(
      Stream.filter(
        (event) =>
          event.revision === undefined ||
          initial?.revision === undefined ||
          event.revision.epoch !== initial.revision.epoch ||
          event.revision.sequence > initial.revision.sequence,
      ),
    );
    const hydrated = settingsWatcher(afterInitial, {
      configMap: initialConfigMap,
      revision: initial?.revision,
      ...(initial ? { secretProviders: initial.settings.secretProviders } : {}),
    }).pipe(
      Layer.provideMerge(layerMutable),
      Layer.tap(() =>
        Option.isSome(routeState) && initial?.revision
          ? routeState.value.applied(initial.revision)
          : Effect.void,
      ),
    );
    return hydrated;
  }),
).pipe(
  Layer.provide(ProviderOrchestrationAdapterInfrastructure.layerMemoryAdmission),
) as Layer.Layer<
  ProviderInstanceRegistry.ProviderInstanceRegistry,
  never,
  ProviderInstanceRegistryHydrationEnv
>;
