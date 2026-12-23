import * as NodeChildProcessSpawner from "@effect/platform-node/NodeChildProcessSpawner";
import * as HostProcess from "@ntpo/shared/HostProcess";
import {
  CLI_RELEASE_CHANNELS,
  cliReleaseChannelOf,
  type CliReleaseChannel,
} from "@ntpo/shared/cliRelease";
import { NTPO_RELEASE_REPOSITORY_ENV } from "@ntpo/shared/releaseAssets";
import * as Console from "effect/Console";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as References from "effect/References";
import * as Schema from "effect/Schema";
import { Argument, Command, Flag, GlobalFlag, Prompt } from "effect/cli";
import { FetchHttpClient } from "effect/http";

import packageJson from "../../package.json" with { type: "json" };
import * as BootService from "../cloud/bootService.ts";
import { findPosixLauncher, writePosixLauncher } from "../cloud/posixLauncher.ts";
import {
  launcherOwnsVersionsDir,
  pinnedRuntimePaths,
  pinnedRuntimeVersionsDir,
  resolveLauncherPath,
  recordPinnedRuntimeLauncher,
  windowsShimTarget,
} from "../cloud/pinnedRuntime.ts";
export { resolveLauncherPath } from "../cloud/pinnedRuntime.ts";
import { compareExactServiceVersions, isExactServiceVersion } from "../cloud/serviceProtocol.ts";
import * as ProcessRunner from "../processRunner.ts";
import { isProcessAlive, readPersistedServerRuntimeState } from "../serverRuntimeState.ts";
import * as ServerConfig from "../config.ts";
import { projectLocationFlags, resolveCliAuthConfig } from "./config.ts";
import * as CliService from "./service.ts";
import * as UpdateChannel from "./updateChannel.ts";
import {
  describeReleaseUpdateFailure,
  type ReleaseUpdateError,
} from "../releaseUpdate/ReleaseUpdateErrors.ts";
import { createUpdateProgress } from "./updateProgress.ts";

export class CliUpdateError extends Schema.TaggedError<CliUpdateError>()("CliUpdateError", {
  reason: Schema.String,
}) {
  override get message(): string {
    return this.reason;
  }
}

export const releaseUpdateFailure = (error: ReleaseUpdateError): CliUpdateError =>
  new CliUpdateError({
    reason: `${describeReleaseUpdateFailure(error).line}${error.message.includes("The installed version is unchanged.") ? "" : " The installed version is unchanged."}`,
  });

const channelUserAgent = `ntpo-cli/${packageJson.version}`;

export const resolveNewestRelease = Effect.fn("cli.update.resolveNewestRelease")(
  (input: { readonly channel: CliReleaseChannel; readonly baseDir: string }) =>
    Effect.flatMap(UpdateChannel.UpdateChannelAdapter, (adapter) =>
      adapter
        .resolveNewest({ ...input, userAgent: channelUserAgent })
        .pipe(Effect.mapError(releaseUpdateFailure)),
    ).pipe(
      Effect.provide(
        UpdateChannel.layer.pipe(
          Layer.provide(ProcessRunner.layer),
          Layer.provide(NodeChildProcessSpawner.layer),
        ),
      ),
    ),
);

export const resolveNewestVersion = (input: Parameters<typeof resolveNewestRelease>[0]) =>
  resolveNewestRelease(input).pipe(Effect.map((release) => release.version));

export const repointLauncher = Effect.fn("cli.update.repoint_launcher")(function* (input: {
  readonly launchedAs: string | undefined;
  readonly baseDir: string;
  readonly targetEntryPath: string;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const platform = yield* HostProcess.Platform;
  const launchedAs = input.launchedAs;
  if (launchedAs === undefined) return Option.none<string>();
  const ownsTarget = (candidate: string) =>
    launcherOwnsVersionsDir(path, pinnedRuntimeVersionsDir(path, input.baseDir), candidate);
  const remember = (launcher: string) =>
    recordPinnedRuntimeLauncher({ baseDir: input.baseDir, launcher }).pipe(
      Effect.mapError(
        () => new CliUpdateError({ reason: `Could not record the ntpo launcher at ${launcher}.` }),
      ),
    );

  if (platform === "win32") {
    const shimPath = yield* findWindowsShim(launchedAs, input.baseDir);
    if (shimPath === undefined) return Option.none<string>();
    const current = yield* fs.readFileString(shimPath).pipe(Effect.option);
    const quoted = Option.isSome(current) ? windowsShimTarget(current.value) : undefined;
    if (quoted === undefined || !ownsTarget(quoted)) return Option.none<string>();
    yield* remember(shimPath);
    yield* fs
      .writeFileString(shimPath, `@echo off\r\n"${input.targetEntryPath}" %*`)
      .pipe(
        Effect.mapError(
          () =>
            new CliUpdateError({ reason: `Could not rewrite the ntpo launcher at ${shimPath}.` }),
        ),
      );
    return Option.some(shimPath);
  }

  const environment = yield* HostProcess.Environment;
  const cwd = yield* HostProcess.WorkingDirectory;
  const home = yield* HostProcess.HomeDirectory;
  const launcher = yield* Effect.promise(() =>
    findPosixLauncher({
      launchedAs,
      versionsDir: pinnedRuntimeVersionsDir(path, input.baseDir),
      environment,
      cwd,
      home,
    }),
  );
  if (launcher === undefined) return Option.none<string>();
  if (!ownsTarget(input.targetEntryPath)) {
    return yield* new CliUpdateError({ reason: "The target runtime is outside this ntpo home." });
  }
  const realVersions = yield* fs
    .realPath(pinnedRuntimeVersionsDir(path, input.baseDir))
    .pipe(Effect.option);
  const realTarget = yield* fs.realPath(input.targetEntryPath).pipe(Effect.option);
  if (
    Option.isSome(realVersions) &&
    Option.isSome(realTarget) &&
    !launcherOwnsVersionsDir(path, realVersions.value, realTarget.value)
  ) {
    return yield* new CliUpdateError({
      reason: "The target runtime resolves outside this ntpo home.",
    });
  }
  yield* remember(launcher);
  yield* Effect.tryPromise({
    try: () => writePosixLauncher(launcher, input.targetEntryPath),
    catch: () => "launcher-write-failed" as const,
  }).pipe(
    Effect.mapError(
      () =>
        new CliUpdateError({
          reason: `Could not repoint the ntpo launcher at ${launcher}. Check that the target runtime exists.`,
        }),
    ),
  );
  return Option.some(launcher);
});

export const findWindowsShim = Effect.fn("cli.update.find_windows_shim")(function* (
  executablePath: string,
  baseDir?: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const environment = yield* HostProcess.Environment;
  const recorded =
    baseDir === undefined
      ? ""
      : yield* fs
          .readFileString(path.join(baseDir, "runtime", "launchers"))
          .pipe(Effect.orElseSucceed(() => ""));
  const candidates = [
    ...(environment["NTPO_INSTALL_BIN_DIR"] ? [environment["NTPO_INSTALL_BIN_DIR"]] : []),
    ...(environment["PATH"] ?? environment["Path"] ?? "").split(";"),
  ]
    .filter((entry) => entry.trim().length > 0)
    .map((directory) => path.join(directory, "ntpo.cmd"));
  candidates.push(
    ...recorded
      .split(/\r?\n/)
      .filter(
        (entry) => path.isAbsolute(entry) && path.basename(entry).toLowerCase() === "ntpo.cmd",
      ),
  );
  for (const shimPath of candidates) {
    const contents = yield* fs.readFileString(shimPath).pipe(Effect.option);
    if (Option.isNone(contents)) continue;
    const target = windowsShimTarget(contents.value);
    if (
      target !== undefined &&
      path.resolve(target).toLowerCase() === path.resolve(executablePath).toLowerCase()
    ) {
      return shimPath;
    }
  }
  return undefined;
});

const updateFlags = {
  ...projectLocationFlags,
  channel: Flag.Literals("channel", CLI_RELEASE_CHANNELS).pipe(
    Flag.withDescription(
      "Release channel to update from. Defaults to the channel of the installed version.",
    ),
    Flag.optional,
  ),
  repository: Flag.String("repository").pipe(
    Flag.withDescription(
      `Release repository as owner/name. Overrides ${NTPO_RELEASE_REPOSITORY_ENV}.`,
    ),
    Flag.optional,
  ),
  allowDowngrade: Flag.Boolean("allow-downgrade").pipe(
    Flag.withDescription("Install an older ntpo version than the one already installed."),
    Flag.withDefault(false),
  ),
  yes: Flag.Boolean("yes").pipe(
    Flag.withAlias("y"),
    Flag.withDescription(
      "Skip confirmation for preview builds. Running servers are not restarted.",
    ),
    Flag.withDefault(false),
  ),
};

const versionArgument = Argument.String("version").pipe(
  Argument.withDescription(
    "Exact ntpo version to install. Defaults to the newest release on the channel.",
  ),
  Argument.optional,
);

export const updateCommand = Command.make("update", {
  ...updateFlags,
  version: versionArgument,
}).pipe(
  Command.withDescription(
    `Download and verify a new ntpo runtime from ${NTPO_RELEASE_REPOSITORY_ENV}, then stage it without restarting running servers.`,
  ),
  Command.withHandler((flags) => runUpdateCommand(flags)),
);

export const updateCommandLayers = (
  config: ServerConfig.ServerConfig["Service"],
  extra = UpdateChannel.layer,
) =>
  extra.pipe(
    Layer.provideMerge(
      Layer.mergeAll(CliService.layer(config), ProcessRunner.layer, FetchHttpClient.layer),
    ),
  );

export const runUpdateCommand = Effect.fn("cli.update.command")(function* (flags: {
  readonly baseDir: Option.Option<string>;
  readonly channel: Option.Option<CliReleaseChannel>;
  readonly version: Option.Option<string>;
  readonly repository: Option.Option<string>;
  readonly allowDowngrade: boolean;
  readonly yes: boolean;
}) {
  const logLevel = yield* GlobalFlag.LogLevel;
  const config = yield* resolveCliAuthConfig(flags, logLevel);
  return yield* runUpdate({
    baseDir: config.baseDir,
    logsDir: config.logsDir,
    databasePath: config.dbPath,
    serverRuntimeStatePath: config.serverRuntimeStatePath,
    channel: Option.getOrUndefined(flags.channel),
    requestedVersion: Option.getOrUndefined(flags.version),
    repository: Option.getOrUndefined(flags.repository),
    allowDowngrade: flags.allowDowngrade,
    assumeYes: flags.yes,
  }).pipe(
    Effect.provide(updateCommandLayers(config, yield* UpdateChannel.TestCommandChannelLayer)),
    Effect.provideService(References.LogToStderr, true),
  );
});

const findForegroundServer = Effect.fn("cli.update.find_foreground_server")(function* (input: {
  readonly serverRuntimeStatePath: string;
  readonly serviceInstalled: boolean;
}) {
  const state = yield* readPersistedServerRuntimeState(input.serverRuntimeStatePath);
  if (Option.isNone(state) || state.value.serviceManaged || !isProcessAlive(state.value.pid)) {
    return undefined;
  }
  if (input.serviceInstalled && (yield* belongsToBootService(state.value.pid))) return undefined;
  return state.value;
});

const belongsToBootService = Effect.fn("cli.update.belongs_to_boot_service")(function* (
  pid: number,
) {
  const platform = yield* HostProcess.Platform;
  const fs = yield* FileSystem.FileSystem;
  const runner = yield* ProcessRunner.ProcessRunner;
  if (platform === "linux") {
    const cgroup = yield* fs.readFileString(`/proc/${pid}/cgroup`).pipe(Effect.option);
    return (
      Option.isSome(cgroup) &&
      [BootService.BOOT_SERVICE_NAMES, BootService.LEGACY_BOOT_SERVICE_NAMES].some((names) =>
        cgroup.value.includes(`/${names.unitFile}`),
      )
    );
  }
  if (platform === "darwin") {
    const parent = yield* runner
      .run({
        command: "ps",
        args: ["-o", "ppid=", "-p", String(pid)],
        timeout: Duration.seconds(5),
      })
      .pipe(Effect.option);
    const ppid = Option.isSome(parent) && parent.value.code === 0 ? parent.value.stdout.trim() : "";
    if (!/^\d+$/.test(ppid)) return false;
    const command = yield* runner
      .run({ command: "ps", args: ["-o", "command=", "-p", ppid], timeout: Duration.seconds(5) })
      .pipe(
        Effect.map((result) => (result.code === 0 ? result.stdout : "")),
        Effect.orElseSucceed(() => ""),
      );
    return /__service-launcher/.test(command);
  }
  return false;
});

export function backgroundServiceRunningMessage(
  serviceVersion: string | undefined,
  restartPending: boolean,
  targetVersion: string,
): string {
  const running =
    serviceVersion === undefined
      ? "an unknown version"
      : restartPending
        ? `the version before ${serviceVersion}`
        : serviceVersion;
  return `  Background service still running ${running}. Run \`ntpo service restart\` when you are ready to switch it to ${targetVersion}.`;
}

export const runUpdate = Effect.fn("cli.update.run")(function* (input: {
  readonly baseDir: string;
  readonly logsDir: string;
  readonly databasePath: string;
  readonly serverRuntimeStatePath: string;
  readonly channel: CliReleaseChannel | undefined;
  readonly requestedVersion: string | undefined;
  readonly allowDowngrade: boolean;
  readonly assumeYes: boolean;
  readonly repository?: string | undefined;
}) {
  const path = yield* Path.Path;
  const platform = yield* HostProcess.Platform;
  const service = yield* BootService.BootService;

  const currentVersion = packageJson.version;
  const channel = input.channel ?? cliReleaseChannelOf(currentVersion);
  if (input.requestedVersion !== undefined && !isExactServiceVersion(input.requestedVersion)) {
    return yield* new CliUpdateError({
      reason: `'${input.requestedVersion}' is not an exact ntpo version.`,
    });
  }
  const progress = createUpdateProgress();
  if (process.stderr.isTTY) progress.status("Checking for updates...");
  const adapter = yield* UpdateChannel.UpdateChannelAdapter;
  const userAgent = channelUserAgent;
  const target = yield* (
    input.requestedVersion === undefined
      ? adapter
          .resolveNewest({
            channel,
            baseDir: input.baseDir,
            userAgent,
            repository: input.repository,
            repositoryFlag: "--repository",
          })
          .pipe(
            Effect.flatMap((newest) =>
              adapter.resolveRelease({
                channel,
                baseDir: input.baseDir,
                userAgent,
                version: newest.version,
                repository: input.repository,
                repositoryFlag: "--repository",
              }),
            ),
          )
      : adapter.resolveRelease({
          channel,
          baseDir: input.baseDir,
          userAgent,
          version: input.requestedVersion,
          repository: input.repository,
          repositoryFlag: "--repository",
        })
  ).pipe(Effect.mapError(releaseUpdateFailure), Effect.ensuring(Effect.sync(progress.finish)));
  const targetVersion = target.version;
  const targetChannel = cliReleaseChannelOf(targetVersion);

  const currentChannel = cliReleaseChannelOf(currentVersion);
  if (targetChannel === "preview" && currentChannel !== "preview") {
    yield* Console.error(
      [
        `ntpo@${targetVersion} is a preview build.`,
        "  Preview builds are cut by maintainers from unreleased branches to exercise the release",
        "  pipeline. They can be broken, receive no fixes, and are never offered as updates; you",
        `  will have to switch back to ${currentChannel} yourself with \`ntpo update --channel ${currentChannel} --allow-downgrade\`.`,
      ].join("\n"),
    );
    if (!input.assumeYes) {
      if (!(process.stdin.isTTY && process.stdout.isTTY)) {
        return yield* new CliUpdateError({
          reason:
            "Refusing to install a preview build without confirmation. Run this from a terminal to confirm, or pass --channel preview from an interactive shell.",
        });
      }
      const confirmed = yield* Prompt.run(
        Prompt.Confirm({ message: "Install the preview build anyway?", initial: false }),
      ).pipe(Effect.catchTags({ QuitError: () => Effect.succeed(false) }));
      if (!confirmed) {
        yield* Console.log("Left as is.");
        return;
      }
    }
  }

  const status = yield* service.status;
  const servesThisHome =
    status.installedBaseDir !== undefined &&
    path.resolve(status.installedBaseDir) === path.resolve(input.baseDir);
  const serviceInstalled = status.supported && status.installed && servesThisHome;
  const foreground = yield* findForegroundServer({
    serverRuntimeStatePath: input.serverRuntimeStatePath,
    serviceInstalled,
  });
  const serviceVersion = serviceInstalled ? status.installedVersion : undefined;
  const executableCurrent = targetVersion === currentVersion;
  const restartPending = status.problems?.includes("restart-pending") === true;
  const serviceCurrent =
    !serviceInstalled ||
    (serviceVersion === targetVersion &&
      (executableCurrent ? status.current : (status.problems ?? []).length === 0));
  const newestInstalled =
    serviceVersion !== undefined && compareExactServiceVersions(serviceVersion, currentVersion) > 0
      ? serviceVersion
      : currentVersion;

  if (executableCurrent && serviceCurrent) {
    yield* Console.log(
      serviceVersion !== undefined
        ? `ntpo and its background service are already on ${targetVersion} (${targetChannel}).`
        : `ntpo is already on ${targetVersion} (${targetChannel}).`,
    );
    return;
  }
  if (!input.allowDowngrade && compareExactServiceVersions(targetVersion, newestInstalled) < 0) {
    return yield* new CliUpdateError({
      reason: `ntpo@${targetVersion} is older than the installed ${newestInstalled}. Pass --allow-downgrade to install it anyway.`,
    });
  }

  yield* adapter
    .stage({
      release: target,
      baseDir: input.baseDir,
      currentVersion,
      userAgent,
      onProgress: process.stderr.isTTY ? progress.report : undefined,
    })
    .pipe(Effect.ensuring(Effect.sync(progress.finish)), Effect.mapError(releaseUpdateFailure));

  const runtime = pinnedRuntimePaths(path, input.baseDir, targetVersion, platform);

  const launchedAs = (yield* HostProcess.IsExecutable) ? yield* resolveLauncherPath : undefined;
  const repointed = yield* repointLauncher({
    launchedAs,
    baseDir: input.baseDir,
    targetEntryPath: runtime.entryPath,
  });
  progress.success(`Staged ntpo ${targetVersion}; running servers were left unchanged.`);
  if (Option.isSome(repointed)) {
    yield* Console.log(
      "Run ntpo to use the staged version. Restart running servers manually when ready.",
    );
  } else {
    yield* Console.log(
      `Run ${runtime.entryPath} to use the staged version. Restart running servers manually when ready.`,
    );
  }
  if (serviceInstalled) {
    yield* Console.log(
      backgroundServiceRunningMessage(serviceVersion, restartPending, targetVersion),
    );
  }
  if (foreground !== undefined && foreground.serverVersion !== targetVersion) {
    yield* Console.log(
      `The server at ${foreground.origin} (pid ${foreground.pid}) keeps running until you restart it manually.`,
    );
  }
});
