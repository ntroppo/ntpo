import * as Context from "effect/Context";
import { awaitChat } from "./offline.ts";
import { takeTarget, reviewOrigin, isReviewMain } from "./review.ts";
import { pinLoop, listPins } from "./ssh/observations.ts";
import { loopFile, saveLoops, loopTarget } from "./loopSnapshot.ts";
import * as MacPermissions from "./permissions/MacPermissions.ts";
import * as MediaPermissions from "./permissions/MediaPermissions.ts";
import { handleStdioError } from "./app/stdioErrors.ts";

for (const stream of [process.stdout, process.stderr]) {
  stream.on("error", handleStdioError);
}

import * as NodeHttpClient from "@effect/platform-node/NodeHttpClient";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
// @effect-diagnostics-next-line nodeBuiltinImport:off - Version output must flush before Electron exits, without acquiring the runtime.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import * as Electron from "electron";

import * as NetService from "@ntpo/shared/Net";
import * as HostProcess from "@ntpo/shared/HostProcess";
import serverPackageJson from "../../server/package.json" with { type: "json" };

import * as DesktopIpc from "./ipc/DesktopIpc.ts";
import * as ElectronApp from "./electron/ElectronApp.ts";
import * as ElectronDialog from "./electron/ElectronDialog.ts";
import * as ElectronMenu from "./electron/ElectronMenu.ts";
import * as ElectronNotification from "./electron/ElectronNotification.ts";
import * as ElectronPowerMonitor from "./electron/ElectronPowerMonitor.ts";
import * as ElectronProtocol from "./electron/ElectronProtocol.ts";
import * as ElectronSafeStorage from "./electron/ElectronSafeStorage.ts";
import * as ElectronShell from "./electron/ElectronShell.ts";
import * as ElectronTheme from "./electron/ElectronTheme.ts";
import * as ElectronUpdater from "./electron/ElectronUpdater.ts";
import * as ElectronWindow from "./electron/ElectronWindow.ts";
import * as DesktopApp from "./app/DesktopApp.ts";
import * as DesktopAppActivation from "./app/DesktopAppActivation.ts";
import * as DesktopWebLinks from "./app/DesktopWebLinks.ts";
import * as DesktopAppIdentity from "./app/DesktopAppIdentity.ts";
import * as DesktopConnectionCatalogStore from "./app/DesktopConnectionCatalogStore.ts";
import * as DesktopClerk from "./app/DesktopClerk.ts";
import * as DesktopCliCommand from "./app/DesktopCliCommand.ts";
import * as DesktopApplicationMenu from "./window/DesktopApplicationMenu.ts";
import * as DesktopAssets from "./app/DesktopAssets.ts";
import * as DesktopPrimaryPaste from "./app/DesktopPrimaryPaste.ts";
import * as DesktopBackendConfiguration from "./backend/DesktopBackendConfiguration.ts";
import * as DesktopBackendPool from "./backend/DesktopBackendPool.ts";
import * as DesktopHeadlessServer from "./backend/DesktopHeadlessServer.ts";
import * as DesktopLocalEnvironmentAuth from "./backend/DesktopLocalEnvironmentAuth.ts";
import * as DesktopNetworkInterfaces from "./backend/DesktopNetworkInterfaces.ts";
import * as DesktopEnvironment from "./app/DesktopEnvironment.ts";
import * as DesktopChannelStateMigration from "./app/DesktopChannelStateMigration.ts";
import * as DesktopConfig from "./app/DesktopConfig.ts";
import * as DesktopLifecycle from "./app/DesktopLifecycle.ts";
import * as DesktopLinuxUrlHandler from "./app/DesktopLinuxUrlHandler.ts";
import * as DesktopShutdown from "./app/DesktopShutdown.ts";
import * as DesktopSystemWake from "./app/DesktopSystemWake.ts";
import * as DesktopObservability from "./app/DesktopObservability.ts";
import * as DesktopServerExposure from "./backend/DesktopServerExposure.ts";
import * as DesktopClientSettings from "./settings/DesktopClientSettings.ts";
import * as DesktopSavedEnvironments from "./settings/DesktopSavedEnvironments.ts";
import * as DesktopSnapShot from "./snapShot/DesktopSnapShot.ts";
import * as DesktopAppSettings from "./settings/DesktopAppSettings.ts";
import * as DesktopPreReadyFileSystem from "./app/DesktopPreReadyFileSystem.ts";
import * as DesktopPreReadyPlatform from "./app/DesktopPreReadyPlatform.ts";
import * as DesktopShellEnvironment from "./shell/DesktopShellEnvironment.ts";
import * as DesktopSshEnvironment from "./ssh/DesktopSshEnvironment.ts";
import { DESKTOP_BUILD_COMMIT_TIME } from "./ssh/buildCommitTime.ts";
import { resolveDesktopSshCliRunner } from "./ssh/desktopSshCliRunner.ts";
import * as DesktopSshPasswordPrompts from "./ssh/DesktopSshPasswordPrompts.ts";
import * as DesktopState from "./app/DesktopState.ts";
import * as DesktopTelemetryPublisher from "./telemetry/DesktopTelemetryPublisher.ts";
import * as DesktopRendererHistory from "./telemetry/DesktopRendererHistory.ts";
import * as DesktopUpdates from "./updates/DesktopUpdates.ts";
import * as DesktopWindow from "./window/DesktopWindow.ts";
import * as DesktopWindowMaterial from "./window/material/DesktopWindowMaterial.ts";
import * as WindowMaterialAdapters from "./window/material/adapters.ts";
import * as MaterialPlatform from "./window/material/materialPlatform.ts";
import * as MacosObjcRuntime from "./electron/MacosObjcRuntime.ts";
import * as DesktopWslBackend from "./wsl/DesktopWslBackend.ts";
import * as DesktopWslEnvironment from "./wsl/DesktopWslEnvironment.ts";
import * as DesktopWslServerTree from "./wsl/DesktopWslServerTree.ts";

if (process.argv.includes("--version")) {
  try {
    NodeFS.writeSync(process.stdout.fd, `${Electron.app.getVersion()}\n`);
  } catch (error) {
    if (!(error instanceof Error) || !("code" in error) || error.code !== "EPIPE") throw error;
  }
  Electron.app.exit(0);
}

{
  const file = loopFile(Electron.app.getPath("home"));
  const launch = process.argv
    .find((a) => a.startsWith("--ntpo-loop="))
    ?.slice("--ntpo-loop=".length)
    .split(".");
  const target = launch?.[0] ? loopTarget(file, launch[0], launch[1]) : null;
  function trusted(event: Electron.IpcMainInvokeEvent) {
    if (!isReviewMain(event.sender)) return false;
    const win = Electron.BrowserWindow.fromWebContents(event.sender);
    if (
      !win ||
      event.senderFrame !== event.sender.mainFrame ||
      win.webContents !== event.sender ||
      !event.senderFrame
    )
      return false;
    return reviewOrigin(event.senderFrame.url);
  }
  let delivered = false;
  Electron.ipcMain.handle("ntpo:loop-target", (event) => {
    if (!trusted(event)) return null;
    const next = takeTarget();
    if (next || delivered) return next;
    delivered = true;
    return target;
  });
  Electron.ipcMain.handle(
    "ntpo:save-loops",
    (event, rows) => trusted(event) && saveLoops(file, rows, true),
  );
  Electron.ipcMain.handle("ntpo:pins", (event) => (trusted(event) ? listPins(file) : []));
  Electron.ipcMain.handle(
    "ntpo:pin",
    (event, token, alias, key) => trusted(event) && pinLoop(file, token, alias, key),
  );
}
Electron.app.on("session-created", (session) => {
  session.setSpellCheckerEnabled(false);
  session.setSpellCheckerLanguages([]);
});

Electron.app.setName(
  DesktopEnvironment.desktopRuntimeAppName(
    DesktopEnvironment.resolveDesktopAppBranding({
      isDevelopment: (process.env.VITE_DEV_SERVER_URL ?? "").trim() !== "",
    }).stageLabel,
  ),
);

// A preview copies stable's state into its own home before anything here, including the pre-ready
// Linux setup and the log writer, can create that home. A failed copy publishes nothing, so this
// launch must not start on an empty home: the next launch retries.
const channelStateMigrationFailure = (() => {
  const appVersion = Electron.app.getVersion();
  const plan = DesktopChannelStateMigration.resolveChannelStateMigration({
    homeDirectory: NodeOS.homedir(),
    appVersion,
    isPackaged: Electron.app.isPackaged,
    isDevelopment: (process.env.VITE_DEV_SERVER_URL ?? "").trim() !== "",
    ntpoHome: process.env.NTPO_HOME,
  });
  if (plan === null) return null;
  try {
    DesktopChannelStateMigration.migrateChannelState({
      ...plan,
      appVersion,
      // oxlint-disable-next-line ntpo/no-global-process-runtime -- Runs before any Effect runtime exists.
      platform: process.platform,
      copiedAt: DateTime.formatIso(DateTime.nowUnsafe()),
    });
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
})();

const layerDesktopEnvironment = Layer.unwrap(
  Effect.gen(function* () {
    const metadata = yield* Effect.service(ElectronApp.ElectronApp).pipe(
      Effect.flatMap((app) => app.metadata),
    );
    const platform = yield* HostProcess.Platform;
    const processArch = yield* HostProcess.Architecture;
    return DesktopEnvironment.layer({
      dirname: __dirname,
      homeDirectory: NodeOS.homedir(),
      platform,
      processArch,
      ...metadata,
    });
  }),
);

const layerDesktopSshEnvironment = Layer.unwrap(
  Effect.gen(function* () {
    const environment = yield* DesktopEnvironment.DesktopEnvironment;
    const config = yield* DesktopConfig.DesktopConfig;
    const releaseBaseUrl = Option.getOrUndefined(config.cliReleaseBaseUrl);
    const shellEnvironment = yield* HostProcess.Environment;
    return DesktopSshEnvironment.layer({
      resolveCliRunner: Effect.gen(function* () {
        const notices: Array<{ level: "info" | "warn"; message: string }> = [];
        const runner = resolveDesktopSshCliRunner(
          environment,
          {
            archiveDirectory: Option.getOrElse(config.sshRuntimeArchiveDir, () =>
              environment.path.join(environment.baseDir, "runtime", "archives"),
            ),
            ...(environment.isPackaged
              ? {
                  bundledFontAssetDirectory: environment.path.join(
                    environment.clientAssetsDir,
                    "assets",
                  ),
                  bundledArchiveDirectory: environment.path.join(
                    environment.resourcesPath,
                    "ssh-runtime",
                    "archives",
                  ),
                }
              : {}),
            ...(releaseBaseUrl === undefined ? {} : { releaseBaseUrl }),
          },
          serverPackageJson,
          DESKTOP_BUILD_COMMIT_TIME,
          shellEnvironment,
          (level, message) => notices.push({ level, message }),
        );
        for (const { level, message } of notices) {
          yield* level === "info" ? Effect.logInfo(message) : Effect.logWarning(message);
        }
        return runner;
      }),
    });
  }),
);

const layerElectron = Layer.mergeAll(
  ElectronApp.layer,
  ElectronDialog.layer,
  ElectronMenu.layer,
  ElectronNotification.layer,
  ElectronPowerMonitor.layer,
  ElectronProtocol.layer,
  ElectronShell.layer,
  ElectronTheme.layer,
  ElectronUpdater.layer,
  DesktopIpc.layer(Electron.ipcMain).pipe(Layer.provideMerge(ElectronWindow.layer)),
);

const layerDesktopFoundation = Layer.mergeAll(
  MacPermissions.layer,
  MediaPermissions.layer,
  DesktopState.layer,
  DesktopShutdown.layer,
  DesktopAppSettings.layer,
  DesktopClientSettings.layer,
  DesktopConnectionCatalogStore.layer.pipe(Layer.provideMerge(DesktopSavedEnvironments.layer)),
  DesktopAssets.layer,
  DesktopPrimaryPaste.layer,
  DesktopObservability.layer,
  DesktopRendererHistory.layer,
).pipe(Layer.provideMerge(ElectronSafeStorage.layer), Layer.provideMerge(layerDesktopEnvironment));

const layerDesktopSsh = layerDesktopSshEnvironment.pipe(
  Layer.provideMerge(DesktopSshPasswordPrompts.layer()),
);

// Shares the one SSH environment the IPC handlers use, so a wake check sees
// the same open forwards.
const layerDesktopSystemWake = DesktopSystemWake.layer.pipe(Layer.provideMerge(layerDesktopSsh));

const layerDesktopServerExposure = DesktopServerExposure.layer.pipe(
  Layer.provideMerge(DesktopNetworkInterfaces.layer),
  Layer.provideMerge(layerDesktopFoundation),
);

const layerDesktopMaterial = DesktopWindowMaterial.layer.pipe(
  Layer.provide(
    MaterialPlatform.layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          WindowMaterialAdapters.layer,
          MaterialPlatform.layerMacosVersion,
          MacosObjcRuntime.layer,
        ),
      ),
    ),
  ),
  Layer.provideMerge(layerDesktopFoundation),
);

const layerDesktopWindow = DesktopWindow.layer.pipe(
  Layer.provideMerge(layerDesktopMaterial),
  Layer.provideMerge(layerDesktopServerExposure),
);

const layerDesktopSnapShot = DesktopSnapShot.layer.pipe(
  Layer.provideMerge(layerDesktopWindow),
  Layer.provideMerge(layerDesktopFoundation),
);
const layerDesktopAppActivation = DesktopAppActivation.layer.pipe(
  Layer.provide(layerDesktopWindow),
);

const layerDesktopBackend = DesktopBackendPool.layer.pipe(
  Layer.provideMerge(DesktopAppIdentity.layer),
  Layer.provideMerge(DesktopBackendConfiguration.layer),
  Layer.provideMerge(DesktopWslEnvironment.layer),
  Layer.provideMerge(DesktopWslServerTree.layer),
  Layer.provideMerge(DesktopTelemetryPublisher.layer),
  Layer.provideMerge(DesktopShellEnvironment.layer),
  Layer.provideMerge(layerDesktopWindow),
);

const layerDesktopWslBackend = DesktopWslBackend.layer.pipe(
  Layer.provideMerge(layerDesktopBackend),
);

const layerDesktopLocalEnvironmentAuth = DesktopLocalEnvironmentAuth.layer.pipe(
  Layer.provideMerge(layerDesktopBackend),
);

const layerDesktopApplication = Layer.mergeAll(
  DesktopLifecycle.layer,
  layerDesktopAppActivation,
  DesktopWebLinks.layer,
  DesktopApplicationMenu.layer,
  DesktopLinuxUrlHandler.layer,
  DesktopCliCommand.layer,
  DesktopHeadlessServer.layer,
  layerDesktopSystemWake,
).pipe(
  Layer.provideMerge(layerDesktopSnapShot),
  Layer.provideMerge(DesktopUpdates.layer),
  // Updates closes the same tunnels the SSH IPC opens before quitAndInstall.
  Layer.provideMerge(layerDesktopSsh),
  Layer.provideMerge(layerDesktopWslBackend),
  Layer.provideMerge(layerDesktopLocalEnvironmentAuth),
);

// Clerk resolves userData before Electron is ready, so it gets the synchronous FileSystem.
const layerDesktopClerk = DesktopClerk.layer.pipe(
  Layer.provide(DesktopPreReadyFileSystem.layer),
  Layer.provideMerge(ElectronShell.layer),
  Layer.provideMerge(layerDesktopEnvironment),
  Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
  Layer.provideMerge(ElectronApp.layer),
);

const layerDesktopApplicationRuntime = layerDesktopApplication.pipe(
  Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
  Layer.provideMerge(NodeHttpClient.layerUndici),
  Layer.provideMerge(NetService.layer),
  Layer.provideMerge(layerElectron),
);

// Pre-ready setup and Clerk must not yield before Clerk registers its scheme.
const layerDesktopRuntime = layerDesktopClerk.pipe(
  Layer.flatMap((clerkContext) =>
    Layer.unwrap(
      Effect.promise(() =>
        awaitChat(Context.get(clerkContext, DesktopEnvironment.DesktopEnvironment)),
      ).pipe(
        Effect.map(() =>
          layerDesktopApplicationRuntime.pipe(
            Layer.provideMerge(Layer.succeedContext(clerkContext)),
          ),
        ),
      ),
    ),
  ),
  Layer.provideMerge(DesktopPreReadyPlatform.layer),
);

if (channelStateMigrationFailure === null) {
  DesktopApp.program.pipe(Effect.provide(layerDesktopRuntime), NodeRuntime.runMain);
} else {
  Electron.dialog.showErrorBox(
    "ntpo could not copy your data",
    `This preview keeps its own copy of your ntpo data, and copying it failed. Nothing was changed and your original data is untouched. Free some disk space or fix the folder permissions, then open ntpo again to retry.\n\n${channelStateMigrationFailure}`,
  );
  Electron.app.exit(1);
}
