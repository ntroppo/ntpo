import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import { HttpClient } from "effect/http";

import * as HostProcess from "@ntpo/shared/HostProcess";
import {
  cliArchiveTarCommand,
  cliReleaseChannelOf,
  parseChecksums,
  type CliReleaseChannel,
} from "@ntpo/shared/cliRelease";
import { archiveSha256 } from "@ntpo/shared/runtimeManifest";

import { pinnedRuntimePaths } from "../cloud/pinnedRuntime.ts";
import { compareExactServiceVersions } from "../cloud/serviceProtocol.ts";
import * as ProcessRunner from "../processRunner.ts";
import {
  downloadArchive,
  downloadChecksums,
  listReleases,
  openReleaseChannel,
  resolveReleaseChannel,
  selectRelease,
  type ReleaseChannelInput,
  type ReleaseSelection,
} from "./ReleaseChannel.ts";
import { ReleaseChannelCredentials } from "./ReleaseChannelCredentials.ts";
import { detectReleaseInstall, type ReleaseInstall } from "./ReleaseInstallKind.ts";
import {
  ReleaseChecksumMismatchError,
  ReleaseChecksumMissingError,
  ReleaseFileError,
  ReleaseRestartError,
  ReleaseRestartNotPendingError,
  ReleaseUnpackError,
  type ReleaseUpdateError,
} from "./ReleaseUpdateErrors.ts";
import {
  readReleaseUpdateState,
  releaseUpdatePaths,
  withReleaseUpdateLock,
  writeReleaseUpdateState,
  type ReleaseUpdatePaths,
} from "./ReleaseUpdateStore.ts";

const UNPACK_TIMEOUT = Duration.minutes(10);

export interface ReleaseUpdateTarget {
  readonly baseDir: string;
  readonly currentVersion: string;
  readonly channel: ReleaseChannelInput;
  readonly userAgent: string;
  readonly track?: CliReleaseChannel | undefined;
}

export interface ReleaseCheck {
  readonly current: string;
  readonly latest: string;
  readonly available: boolean;
}

export type ReleaseApplyResult =
  | { readonly _tag: "UpToDate"; readonly version: string }
  | {
      readonly _tag: "Staged";
      readonly from: string;
      readonly to: string;
      readonly downloaded: boolean;
      readonly restart: "pending" | "approved";
    };

export type ReleaseUpdateStatus =
  | { readonly _tag: "Idle" }
  | { readonly _tag: "RestartPending"; readonly from: string; readonly to: string }
  | { readonly _tag: "RestartApproved"; readonly from: string; readonly to: string };

export interface ReleaseRestartPlan {
  readonly from: string;
  readonly to: string;
  readonly entryPath: string;
  readonly install: ReleaseInstall;
}

export class ReleaseUpdate extends Context.Service<
  ReleaseUpdate,
  {
    readonly check: (
      target: ReleaseUpdateTarget,
    ) => Effect.Effect<ReleaseCheck, ReleaseUpdateError>;
    readonly apply: (
      target: ReleaseUpdateTarget,
    ) => Effect.Effect<ReleaseApplyResult, ReleaseUpdateError>;
    readonly status: (input: {
      readonly baseDir: string;
    }) => Effect.Effect<ReleaseUpdateStatus, ReleaseUpdateError>;
    readonly approveRestart: <E>(input: {
      readonly baseDir: string;
      readonly restart: (plan: ReleaseRestartPlan) => Effect.Effect<void, E>;
    }) => Effect.Effect<ReleaseRestartPlan, ReleaseUpdateError>;
  }
>()("ntpo/releaseUpdate/ReleaseUpdate") {}

const make = Effect.gen(function* () {
  const context = yield* Effect.context<
    | FileSystem.FileSystem
    | Path.Path
    | HttpClient.HttpClient
    | ReleaseChannelCredentials
    | ProcessRunner.ProcessRunner
  >();
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const runner = yield* ProcessRunner.ProcessRunner;

  const runtimePaths = Effect.fn("ReleaseUpdate.runtimePaths")(function* (
    baseDir: string,
    version: string,
  ) {
    return pinnedRuntimePaths(path, baseDir, version, yield* HostProcess.Platform);
  });

  const isInstalled = Effect.fn("ReleaseUpdate.isInstalled")(function* (
    baseDir: string,
    version: string,
  ) {
    const paths = yield* runtimePaths(baseDir, version);
    const entry = yield* fs.exists(paths.entryPath).pipe(Effect.orElseSucceed(() => false));
    const sentinel = yield* fs.readFileString(paths.sentinelPath).pipe(Effect.option);
    return entry && Option.isSome(sentinel) && sentinel.value.trim() === version;
  });

  const resolveSelection = Effect.fn("ReleaseUpdate.resolveSelection")(function* (
    target: ReleaseUpdateTarget,
  ) {
    yield* detectReleaseInstall(target.baseDir);
    const channel = yield* resolveReleaseChannel(target.channel, yield* HostProcess.Environment);
    const session = yield* openReleaseChannel(channel, target.userAgent);
    const releases = yield* listReleases(session);
    const selection = yield* selectRelease({
      channel,
      releases,
      track: target.track ?? cliReleaseChannelOf(target.currentVersion),
      platform: yield* HostProcess.Platform,
      arch: yield* HostProcess.Architecture,
    });
    return { session, selection };
  });

  const unpack = Effect.fn("ReleaseUpdate.unpack")(function* (
    version: string,
    archivePath: string,
    destination: string,
  ) {
    const result = yield* runner
      .run({
        command: cliArchiveTarCommand(yield* HostProcess.Platform, yield* HostProcess.Environment),
        args: ["-xf", archivePath, "-C", destination, "--strip-components=1"],
        timeout: UNPACK_TIMEOUT,
      })
      .pipe(Effect.mapError((cause) => new ReleaseUnpackError({ version, cause })));
    if (result.code !== 0) {
      return yield* new ReleaseUnpackError({ version, exitCode: Number(result.code) });
    }
  });

  const stageAndPublish = Effect.fn("ReleaseUpdate.stageAndPublish")(function* (input: {
    readonly baseDir: string;
    readonly updatePaths: ReleaseUpdatePaths;
    readonly session: Effect.Success<ReturnType<typeof openReleaseChannel>>;
    readonly selection: ReleaseSelection;
    readonly expectedSha256: string;
  }) {
    const { selection, updatePaths } = input;
    const version = selection.version;
    const final = yield* runtimePaths(input.baseDir, version);
    const stageError = (cause: unknown) =>
      new ReleaseFileError({ stage: "stage", path: updatePaths.staging, cause });
    yield* fs
      .makeDirectory(updatePaths.staging, { recursive: true })
      .pipe(Effect.mapError(stageError));
    const stagingDir = yield* fs
      .makeTempDirectory({ directory: updatePaths.staging, prefix: `${version}-` })
      .pipe(Effect.mapError(stageError));
    return yield* Effect.gen(function* () {
      const archivePath = path.join(stagingDir, selection.archive.name);
      yield* downloadArchive(input.session, selection.archive, archivePath);
      const actual = yield* archiveSha256(archivePath).pipe(Effect.mapError(stageError));
      if (actual !== input.expectedSha256) {
        return yield* new ReleaseChecksumMismatchError({ version, asset: selection.archive.name });
      }
      const runtimeDir = path.join(stagingDir, "runtime");
      yield* fs.makeDirectory(runtimeDir).pipe(Effect.mapError(stageError));
      yield* unpack(version, archivePath, runtimeDir);
      const stagedEntry = path.join(runtimeDir, path.relative(final.versionDir, final.entryPath));
      if (!(yield* fs.exists(stagedEntry).pipe(Effect.mapError(stageError)))) {
        return yield* new ReleaseUnpackError({ version });
      }
      yield* fs
        .writeFileString(
          path.join(runtimeDir, path.relative(final.versionDir, final.sentinelPath)),
          `${version}\n`,
        )
        .pipe(Effect.mapError(stageError));
      const publishError = (cause: unknown) =>
        new ReleaseFileError({ stage: "publish", path: final.versionDir, cause });
      yield* fs
        .makeDirectory(path.dirname(final.versionDir), { recursive: true })
        .pipe(Effect.mapError(publishError));
      yield* fs
        .remove(final.versionDir, { recursive: true, force: true })
        .pipe(Effect.mapError(publishError));
      yield* fs.rename(runtimeDir, final.versionDir).pipe(Effect.mapError(publishError));
    }).pipe(
      Effect.ensuring(fs.remove(stagingDir, { recursive: true, force: true }).pipe(Effect.ignore)),
    );
  });

  const check = Effect.fn("ReleaseUpdate.check")(function* (target: ReleaseUpdateTarget) {
    const { selection } = yield* resolveSelection(target);
    return {
      current: target.currentVersion,
      latest: selection.version,
      available: compareExactServiceVersions(selection.version, target.currentVersion) > 0,
    } satisfies ReleaseCheck;
  });

  const apply = Effect.fn("ReleaseUpdate.apply")(function* (target: ReleaseUpdateTarget) {
    yield* detectReleaseInstall(target.baseDir);
    yield* resolveReleaseChannel(target.channel, yield* HostProcess.Environment);
    const updatePaths = releaseUpdatePaths(path, target.baseDir);
    return yield* withReleaseUpdateLock(
      updatePaths,
      Effect.gen(function* () {
        yield* fs
          .remove(updatePaths.staging, { recursive: true, force: true })
          .pipe(
            Effect.mapError(
              (cause) => new ReleaseFileError({ stage: "stage", path: updatePaths.staging, cause }),
            ),
          );
        const state = yield* readReleaseUpdateState(updatePaths);
        const { session, selection } = yield* resolveSelection(target);
        const version = selection.version;
        if (compareExactServiceVersions(version, target.currentVersion) <= 0) {
          return { _tag: "UpToDate", version: target.currentVersion } satisfies ReleaseApplyResult;
        }
        const expectedSha256 = parseChecksums(
          yield* downloadChecksums(session, selection.checksums),
        ).get(selection.archive.name);
        if (expectedSha256 === undefined) {
          return yield* new ReleaseChecksumMissingError({ version, asset: selection.archive.name });
        }
        const installed = yield* isInstalled(target.baseDir, version);
        if (
          installed &&
          Option.isSome(state) &&
          state.value.selected === version &&
          state.value.archiveSha256 === expectedSha256
        ) {
          return {
            _tag: "Staged",
            from: state.value.previous,
            to: version,
            downloaded: false,
            restart: state.value.restart,
          } satisfies ReleaseApplyResult;
        }
        if (!installed) {
          yield* stageAndPublish({
            baseDir: target.baseDir,
            updatePaths,
            session,
            selection,
            expectedSha256,
          });
        }
        yield* writeReleaseUpdateState(updatePaths, {
          selected: version,
          previous: target.currentVersion,
          archiveSha256: expectedSha256,
          restart: "pending",
          committedAt: DateTime.formatIso(yield* DateTime.now),
        });
        return {
          _tag: "Staged",
          from: target.currentVersion,
          to: version,
          downloaded: !installed,
          restart: "pending",
        } satisfies ReleaseApplyResult;
      }),
    );
  });

  const status = Effect.fn("ReleaseUpdate.status")(function* (input: { readonly baseDir: string }) {
    const state = yield* readReleaseUpdateState(releaseUpdatePaths(path, input.baseDir));
    if (Option.isNone(state)) return { _tag: "Idle" } satisfies ReleaseUpdateStatus;
    const { previous: from, selected: to } = state.value;
    return state.value.restart === "pending"
      ? ({ _tag: "RestartPending", from, to } satisfies ReleaseUpdateStatus)
      : ({ _tag: "RestartApproved", from, to } satisfies ReleaseUpdateStatus);
  });

  const approveRestart = <E>(input: {
    readonly baseDir: string;
    readonly restart: (plan: ReleaseRestartPlan) => Effect.Effect<void, E>;
  }) => {
    const updatePaths = releaseUpdatePaths(path, input.baseDir);
    return withReleaseUpdateLock(
      updatePaths,
      Effect.gen(function* () {
        const state = yield* readReleaseUpdateState(updatePaths);
        if (Option.isNone(state) || state.value.restart !== "pending") {
          return yield* new ReleaseRestartNotPendingError();
        }
        const pending = state.value;
        const plan: ReleaseRestartPlan = {
          from: pending.previous,
          to: pending.selected,
          entryPath: (yield* runtimePaths(input.baseDir, pending.selected)).entryPath,
          install: yield* detectReleaseInstall(input.baseDir),
        };
        yield* writeReleaseUpdateState(updatePaths, { ...pending, restart: "approved" });
        yield* input
          .restart(plan)
          .pipe(
            Effect.catch((cause) =>
              writeReleaseUpdateState(updatePaths, pending).pipe(
                Effect.andThen(
                  Effect.fail(new ReleaseRestartError({ version: pending.selected, cause })),
                ),
              ),
            ),
          );
        return plan;
      }),
    ).pipe(Effect.withSpan("ReleaseUpdate.approveRestart"), Effect.provideContext(context));
  };

  const provided =
    <Args extends ReadonlyArray<unknown>, A, E>(
      method: (
        ...args: Args
      ) => Effect.Effect<
        A,
        E,
        | FileSystem.FileSystem
        | Path.Path
        | HttpClient.HttpClient
        | ReleaseChannelCredentials
        | ProcessRunner.ProcessRunner
      >,
    ) =>
    (...args: Args) =>
      method(...args).pipe(Effect.provideContext(context));

  return ReleaseUpdate.of({
    check: provided(check),
    apply: provided(apply),
    status: provided(status),
    approveRestart,
  });
});

export const layer = Layer.effect(ReleaseUpdate, make);
