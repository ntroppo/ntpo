import type { DesktopRuntimeInfo, DesktopUpdateChannel, DesktopUpdateState } from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Ref from "effect/Ref";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { ElectronUpdater, ElectronUpdaterFeedUrl } from "../electron/ElectronUpdater.ts";
import * as DesktopConfig from "../app/DesktopConfig.ts";
import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import { createInitialDesktopUpdateState } from "./updateMachine.ts";

const AppUpdateYmlConfig = Schema.Record(Schema.String, Schema.String);
type AppUpdateYmlConfig = typeof AppUpdateYmlConfig.Type;

const decodeAppUpdateYmlConfig = Schema.decodeUnknownEffect(AppUpdateYmlConfig);

function parseAppUpdateYml(raw: string): Effect.Effect<Option.Option<AppUpdateYmlConfig>> {
  const entries: Record<string, string> = {};
  for (const line of raw.split("\n")) {
    const match = line.match(/^(\w+):\s*(.+)$/);
    if (match?.[1] && match[2]) {
      entries[match[1]] = match[2].trim();
    }
  }

  return decodeAppUpdateYmlConfig(entries).pipe(
    Effect.map((config) => (config.provider ? Option.some(config) : Option.none())),
    Effect.orElseSucceed(() => Option.none<AppUpdateYmlConfig>()),
  );
}

export function createBaseUpdateState(
  channel: DesktopUpdateChannel,
  disabledReason: Option.Option<string>,
  environment: DesktopEnvironment.DesktopEnvironment["Service"],
): DesktopUpdateState {
  const enabled = Option.isNone(disabledReason);
  return {
    ...createInitialDesktopUpdateState(environment.appVersion, environment.runtimeInfo, channel),
    enabled,
    status: enabled ? "idle" : "disabled",
    message: Option.getOrNull(disabledReason),
  };
}

export function getCanRetryFromState(state: DesktopUpdateState): boolean {
  return state.availableVersion !== null || state.downloadedVersion !== null;
}

function getAutoUpdateDisabledReason(args: {
  isDevelopment: boolean;
  isPackaged: boolean;
  isWindowsStore: boolean;
  platform: NodeJS.Platform;
  appImage?: string | undefined;
  isDebPackage: boolean;
  disabledByEnv: boolean;
  hasUpdateFeedConfig: boolean;
}): string | null {
  // Microsoft Store updates its own installs.
  if (args.isWindowsStore || !args.hasUpdateFeedConfig) {
    return "Automatic updates are not available because no update feed is configured.";
  }
  if (args.isDevelopment || !args.isPackaged) {
    return "Automatic updates are only available in packaged production builds.";
  }
  if (args.disabledByEnv) {
    return "Automatic updates are disabled by the NTPO_DISABLE_AUTO_UPDATE setting.";
  }
  if (args.platform === "linux" && !args.appImage && !args.isDebPackage) {
    return "Automatic updates on Linux require the AppImage or the .deb package.";
  }
  return null;
}

export function isArm64HostRunningIntelBuild(runtimeInfo: DesktopRuntimeInfo): boolean {
  return runtimeInfo.hostArch === "arm64" && runtimeInfo.appArch === "x64";
}

export const makeDesktopUpdateAvailability = Effect.fn("desktop.updates.makeAvailability")(
  function* (blockedInstallationReason: string | null) {
    const config = yield* DesktopConfig.DesktopConfig;
    const environment = yield* DesktopEnvironment.DesktopEnvironment;
    const fileSystem = yield* FileSystem.FileSystem;
    const appUpdateYmlConfigRef = yield* Ref.make<Option.Option<AppUpdateYmlConfig>>(Option.none());

    const loadFeed = fileSystem.readFileString(environment.appUpdateYmlPath, "utf-8").pipe(
      Effect.option,
      Effect.flatMap(
        Option.match({
          onNone: () => Effect.succeed(Option.none<AppUpdateYmlConfig>()),
          onSome: parseAppUpdateYml,
        }),
      ),
      Effect.flatMap((feed) => Ref.set(appUpdateYmlConfigRef, feed)),
    );

    // electron-updater uses this marker to install .deb updates with dpkg.
    const isDebPackage =
      environment.platform === "linux" && environment.isPackaged
        ? yield* fileSystem
            .readFileString(environment.path.join(environment.resourcesPath, "package-type"))
            .pipe(
              Effect.map((packageType) => packageType.trim() === "deb"),
              Effect.orElseSucceed(() => false),
            )
        : false;

    const isWindowsQa = Ref.get(appUpdateYmlConfigRef).pipe(
      Effect.map((feed) => Option.isSome(feed) && feed.value.provider === "ntpo-windows-qa"),
    );
    const hasUpdateFeedConfig = Ref.get(appUpdateYmlConfigRef).pipe(
      Effect.map((appUpdateYmlConfig) => Option.isSome(appUpdateYmlConfig) || config.mockUpdates),
    );

    const resolveDisabledReason = Effect.gen(function* () {
      const qa = yield* isWindowsQa;
      const hasFeedConfig = qa
        ? environment.platform === "win32" &&
          environment.processArch === "x64" &&
          /^\d+\.\d+\.\d+-preview\.\d{8}\.\d+$/u.test(environment.appVersion) &&
          (yield* fileSystem
            .readDirectory(environment.path.dirname(environment.resourcesPath))
            .pipe(
              Effect.map((files) => files.some((name) => /^Uninstall NTPO\.exe$/iu.test(name))),
              Effect.orElseSucceed(() => false),
            ))
        : yield* hasUpdateFeedConfig;
      return Option.fromNullishOr(
        getAutoUpdateDisabledReason({
          isDevelopment: environment.isDevelopment,
          isPackaged: environment.isPackaged,
          isWindowsStore: environment.isWindowsStore === true,
          platform: environment.platform,
          appImage: Option.getOrUndefined(config.appImagePath),
          isDebPackage,
          disabledByEnv: config.disableAutoUpdate,
          hasUpdateFeedConfig: hasFeedConfig,
        }) ?? blockedInstallationReason,
      );
    });

    // Only construct the platform updater once the build and installation checks have passed.
    const configureFeed = Effect.fn("desktop.updates.configureFeed")(function* (
      updater: ElectronUpdater["Service"],
    ) {
      if (yield* isWindowsQa) yield* updater.setFeedURL("ntpo:windows-qa");
      else if (config.mockUpdates)
        yield* updater.setFeedURL({
          provider: "generic",
          url: "http://localhost:" + config.mockUpdateServerPort,
        } as ElectronUpdaterFeedUrl);
    });
    return { loadFeed, resolveDisabledReason, isWindowsQa, configureFeed };
  },
);
