import * as HostProcess from "@ntpo/shared/HostProcess";
import * as Cause from "effect/Cause";
import * as Config from "effect/Config";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as ProcessRunner from "../processRunner.ts";
import { OLD_BOOT_SERVICE_NAMES, type BootServiceNames } from "./bootServiceNames.ts";
import { defaultSystemdUnitDirectory, readSystemdUnitDirectory } from "./systemdUnitDirectory.ts";
import { bootServiceBaseDirOf, bootServiceRunsLauncher } from "./systemdValues.ts";

export interface RemovedOldServiceUnit {
  readonly names: BootServiceNames;
  readonly unitPath: string;
}

export interface OldServiceUnitCleanupInput {
  readonly baseDir: string;
  readonly homeDir?: string;
}

export interface OldServiceUnitCleanupOptions {
  readonly systemdUnitDirectories?: ReadonlyArray<string | undefined>;
}

export type OldServiceUnitCleanup = (
  options?: OldServiceUnitCleanupOptions,
) => Effect.Effect<
  ReadonlyArray<RemovedOldServiceUnit>,
  never,
  FileSystem.FileSystem | Path.Path | ProcessRunner.ProcessRunner
>;

const RUNNING_UNIT_ENV_NAMES = ["NTPO_BOOT_SERVICE_UNIT"] as const;
const STOP_TIMEOUT = Duration.seconds(120);
const COMMAND_TIMEOUT = Duration.seconds(30);

interface Candidate {
  readonly names: BootServiceNames;
  readonly unitPath: string;
}

const readEnv = (name: string) => Config.String(name).pipe(Config.withDefault(""));

interface HostView {
  readonly input: OldServiceUnitCleanupInput;
  readonly platform: NodeJS.Platform;
  readonly uid: number | undefined;
  readonly homeDir: string;
  readonly runningUnits: ReadonlySet<string>;
  readonly runtimeDir: string;
  readonly sudoUser: string;
  readonly xdgConfigHome: string;
}

const removeOldServiceUnits = Effect.fn("cloud.boot_service.cleanup_old_units")(function* (
  host: HostView,
  options: OldServiceUnitCleanupOptions,
) {
  const { input, platform, uid, homeDir, runningUnits, runtimeDir, sudoUser, xdgConfigHome } = host;
  if (platform !== "linux" && platform !== "darwin") return [];
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const baseRunner = yield* ProcessRunner.ProcessRunner;
  const fallbackEnv =
    platform === "linux" &&
    runtimeDir === "" &&
    uid !== undefined &&
    !(uid === 0 && sudoUser !== "")
      ? { XDG_RUNTIME_DIR: `/run/user/${uid}` }
      : undefined;
  const runner: ProcessRunner.ProcessRunner["Service"] =
    fallbackEnv === undefined
      ? baseRunner
      : {
          run: (request) => baseRunner.run({ ...request, env: { ...fallbackEnv, ...request.env } }),
        };

  const candidates: Candidate[] = [];
  if (platform === "darwin") {
    if (homeDir === "") return [];
    for (const names of OLD_BOOT_SERVICE_NAMES) {
      candidates.push({
        names,
        unitPath: path.join(homeDir, "Library", "LaunchAgents", `${names.launchdLabel}.plist`),
      });
    }
  } else {
    const directories = options.systemdUnitDirectories ?? [
      yield* readSystemdUnitDirectory().pipe(
        Effect.provideService(ProcessRunner.ProcessRunner, runner),
      ),
      homeDir === "" ? undefined : defaultSystemdUnitDirectory(path, homeDir, xdgConfigHome),
    ];
    const unique = Array.from(
      new Set(
        directories.filter(
          (directory): directory is string => directory !== undefined && directory !== "",
        ),
      ),
    );
    for (const directory of unique) {
      for (const names of OLD_BOOT_SERVICE_NAMES) {
        candidates.push({ names, unitPath: path.join(directory, names.unitFile) });
      }
    }
  }

  const runTolerated = (command: string, args: ReadonlyArray<string>, timeout: Duration.Input) =>
    runner.run({ command, args, timeout }).pipe(
      Effect.flatMap((result) =>
        result.code === 0
          ? Effect.void
          : Effect.logWarning(
              `Old service cleanup: \`${command} ${args.join(" ")}\` exited with ${String(result.code)}; continuing.`,
            ),
      ),
      Effect.catch((error) =>
        Effect.logWarning(
          `Old service cleanup: could not run \`${command} ${args.join(" ")}\`; continuing.`,
          error,
        ),
      ),
    );

  const cleanupCandidate = Effect.fn("cloud.boot_service.cleanup_old_unit")(function* (
    candidate: Candidate,
  ) {
    const { names, unitPath } = candidate;
    const info = yield* fs.lstat(unitPath).pipe(
      Effect.asSome,
      Effect.catchIf(
        (error) => error.reason._tag === "NotFound",
        () => Effect.succeedNone,
      ),
    );
    if (Option.isNone(info)) return undefined;
    if (info.value.type === "SymbolicLink") {
      yield* Effect.logWarning(
        `Old service cleanup: left ${unitPath} alone because it is a symbolic link.`,
      );
      return undefined;
    }
    if (info.value.type !== "File") {
      yield* Effect.logWarning(
        `Old service cleanup: left ${unitPath} alone because it is not a regular file.`,
      );
      return undefined;
    }
    const contents = yield* fs.readFileString(unitPath);
    const servedBaseDir = bootServiceBaseDirOf(contents);
    if (
      servedBaseDir === undefined ||
      path.resolve(servedBaseDir) !== path.resolve(input.baseDir)
    ) {
      yield* Effect.logInfo(
        `Old service cleanup: left ${unitPath} alone because it serves ${servedBaseDir ?? "an unknown home"}, not ${input.baseDir}.`,
      );
      return undefined;
    }
    if (!bootServiceRunsLauncher(contents)) {
      yield* Effect.logInfo(
        `Old service cleanup: left ${unitPath} alone because it does not run the service launcher.`,
      );
      return undefined;
    }
    if (
      runningUnits.has(names.unitFile) ||
      runningUnits.has(names.launchdLabel) ||
      runningUnits.has(`${names.launchdLabel}.plist`)
    ) {
      yield* Effect.logInfo(
        `Old service cleanup: left ${unitPath} alone because this process runs inside it.`,
      );
      return undefined;
    }
    if (platform === "darwin") {
      if (uid === undefined) {
        yield* Effect.logWarning(
          `Old service cleanup: left ${unitPath} alone because the user id is unknown.`,
        );
        return undefined;
      }
      yield* runTolerated(
        "launchctl",
        ["bootout", `gui/${uid}/${names.launchdLabel}`],
        STOP_TIMEOUT,
      );
      yield* fs.remove(unitPath, { force: true });
    } else {
      yield* runTolerated(
        "systemctl",
        ["--user", "disable", "--now", names.unitFile],
        STOP_TIMEOUT,
      );
      yield* fs.remove(unitPath, { force: true });
      yield* runTolerated("systemctl", ["--user", "daemon-reload"], COMMAND_TIMEOUT);
      yield* runTolerated("systemctl", ["--user", "reset-failed", names.unitFile], COMMAND_TIMEOUT);
    }
    yield* Effect.logInfo(
      `Old service cleanup: stopped and removed ${unitPath}, which served ${input.baseDir}.`,
    );
    return candidate;
  });

  const removed: RemovedOldServiceUnit[] = [];
  for (const candidate of candidates) {
    const result = yield* cleanupCandidate(candidate).pipe(
      Effect.catch((error) =>
        Effect.logWarning(
          `Old service cleanup: could not clean up ${candidate.unitPath}; continuing.`,
          error,
        ).pipe(Effect.as(undefined)),
      ),
    );
    if (result !== undefined) removed.push(result);
  }
  return removed;
});

const tolerateFailure = <E, R>(
  effect: Effect.Effect<ReadonlyArray<RemovedOldServiceUnit>, E, R>,
): Effect.Effect<ReadonlyArray<RemovedOldServiceUnit>, never, R> =>
  effect.pipe(
    Effect.catchCause((cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.interrupt
        : Effect.logWarning("Old service cleanup failed; continuing.", cause).pipe(
            Effect.as<ReadonlyArray<RemovedOldServiceUnit>>([]),
          ),
    ),
  );

export const makeOldServiceUnitCleanup = Effect.fn("cloud.boot_service.make_old_unit_cleanup")(
  function* (input: OldServiceUnitCleanupInput) {
    const runningUnits = new Set<string>();
    for (const name of RUNNING_UNIT_ENV_NAMES) {
      const value = (yield* readEnv(name)).trim();
      if (value !== "") runningUnits.add(value);
    }
    const host: HostView = {
      input,
      platform: yield* HostProcess.Platform,
      uid: yield* HostProcess.UserId,
      homeDir: input.homeDir ?? ((yield* readEnv("HOME")) || (yield* HostProcess.HomeDirectory)),
      runningUnits,
      runtimeDir: yield* readEnv("XDG_RUNTIME_DIR"),
      sudoUser: yield* readEnv("SUDO_USER"),
      xdgConfigHome: yield* readEnv("XDG_CONFIG_HOME"),
    };
    const cleanup: OldServiceUnitCleanup = (options = {}) =>
      removeOldServiceUnits(host, options).pipe(tolerateFailure);
    return cleanup;
  },
);

export const cleanupOldServiceUnits = (
  input: OldServiceUnitCleanupInput,
  options?: OldServiceUnitCleanupOptions,
): Effect.Effect<
  ReadonlyArray<RemovedOldServiceUnit>,
  never,
  FileSystem.FileSystem | Path.Path | ProcessRunner.ProcessRunner
> =>
  makeOldServiceUnitCleanup(input).pipe(
    Effect.flatMap((cleanup) => cleanup(options)),
    tolerateFailure,
  );
