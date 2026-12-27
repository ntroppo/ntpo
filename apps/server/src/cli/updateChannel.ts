import * as HostProcess from "@ntpo/shared/HostProcess";
import {
  GitCommandError,
  DEFAULT_SERVER_SETTINGS,
  VcsProcessExitError,
  VcsProcessSpawnError,
  VcsProcessTimeoutError,
  type VcsError,
} from "@ntpo/contracts";
import * as GitHubCredentials from "@ntpo/source-control-github/server/GitHubCredentials";
import * as SourceControlHost from "@ntpo/source-control-core/server/SourceControlHost";
import {
  cliArchivePlatformKey,
  cliArchiveTarCommand,
  newestCliReleaseVersion,
  parseChecksums,
  type CliReleaseChannel,
} from "@ntpo/shared/cliRelease";
import {
  findReleaseAsset,
  releaseArchiveAssetCandidates,
  RELEASE_CHECKSUMS_ASSET,
} from "@ntpo/shared/releaseAssets";
import { archiveSha256 } from "@ntpo/shared/runtimeManifest";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

import { pinnedRuntimePaths, type PinnedRuntimeProgress } from "../cloud/pinnedRuntime.ts";
import * as ProcessRunner from "../processRunner.ts";
import {
  openReleaseChannel,
  resolveReleaseChannel,
  type ReleaseChannel,
  type ReleaseChannelInput,
} from "../releaseUpdate/ReleaseChannel.ts";
import {
  ReleaseChannelCredentials,
  layerGitHub,
} from "../releaseUpdate/ReleaseChannelCredentials.ts";
import {
  ReleaseAssetMissingError,
  ReleaseAssetOutsideChannelError,
  ReleaseChannelRequestError,
  ReleaseChannelUnauthenticatedError,
  ReleaseChecksumMismatchError,
  ReleaseChecksumMissingError,
  ReleaseFileError,
  ReleaseNotFoundError,
  ReleaseStateInvalidError,
  ReleaseRepositoryNotFoundError,
  ReleaseUnpackError,
  ReleaseUpdateBusyError,
  type ReleaseUpdateError,
  type ReleaseChannelError,
} from "../releaseUpdate/ReleaseUpdateErrors.ts";
import {
  readReleaseUpdateState,
  releaseUpdatePaths,
  withReleaseUpdateLock,
  writeReleaseUpdateState,
} from "../releaseUpdate/ReleaseUpdateStore.ts";

const UNPACK_TIMEOUT = Duration.minutes(10);
const REQUEST_STALL_TIMEOUT = Duration.minutes(1);
const RELEASES_PAGE_SIZE = "100";
const GITHUB_API_VERSION = "2022-11-28";
const GH_CREDENTIAL_TIMEOUT_MS = 15_000;
const GH_CREDENTIAL_MAX_OUTPUT_BYTES = 64 * 1024;
const isReleaseChannelRequestError = Schema.is(ReleaseChannelRequestError);

export interface ReleaseQueryInput {
  readonly channel: CliReleaseChannel;
  readonly baseDir: string;
  readonly repository?: string | undefined;
  readonly repositoryFlag?: string | undefined;
  readonly apiBaseUrl?: string | undefined;
  readonly token?: Redacted.Redacted<string> | undefined;
  readonly userAgent: string;
}

export interface ReleaseAssetRef {
  readonly name: string;
  readonly url: string;
}

export interface ResolvedRelease {
  readonly channel: ReleaseChannel;
  readonly version: string;
  readonly publishedAt: string | undefined;
  readonly archive: ReleaseAssetRef;
  readonly checksums: ReleaseAssetRef;
  readonly runtimeManifest: ReleaseAssetRef | undefined;
}

export interface ReleaseStageInput {
  readonly release: ResolvedRelease;
  readonly baseDir: string;
  readonly currentVersion: string;
  readonly userAgent: string;
  readonly onProgress?: ((progress: PinnedRuntimeProgress) => void) | undefined;
}

export interface ReleaseStageResult {
  readonly version: string;
  readonly downloaded: boolean;
  readonly from: string;
  readonly restart: "pending" | "approved";
}

export interface ReleaseCommitInput {
  readonly version: string;
  readonly baseDir: string;
  readonly currentVersion: string;
}

export class UpdateChannelAdapter extends Context.Service<
  UpdateChannelAdapter,
  {
    readonly resolveNewest: (
      input: ReleaseQueryInput,
    ) => Effect.Effect<
      { readonly version: string; readonly publishedAt: string | undefined },
      ReleaseChannelError | ReleaseChecksumMissingError | ReleaseUpdateBusyError
    >;
    readonly resolveRelease: (
      input: ReleaseQueryInput & { readonly version: string },
    ) => Effect.Effect<
      ResolvedRelease,
      ReleaseChannelError | ReleaseChecksumMissingError | ReleaseUpdateBusyError
    >;
    readonly stage: (
      input: ReleaseStageInput,
    ) => Effect.Effect<ReleaseStageResult, ReleaseUpdateError>;
    readonly commit: (
      input: ReleaseCommitInput,
    ) => Effect.Effect<void, ReleaseUpdateBusyError | ReleaseFileError | ReleaseStateInvalidError>;
  }
>()("ntpo/cli/updateChannel/UpdateChannelAdapter") {}

type ChannelRequirements =
  | FileSystem.FileSystem
  | Path.Path
  | HttpClient.HttpClient
  | ProcessRunner.ProcessRunner
  | ReleaseChannelCredentials;

type ChannelSession = {
  readonly channel: ReleaseChannel;
  readonly token: Redacted.Redacted<string>;
  readonly userAgent: string;
};

const unusableGitCommand = () =>
  new GitCommandError({
    operation: "ntpo update",
    command: "git",
    cwd: "",
    detail: "ntpo update runs no git commands",
  });

const unusableVcsCommand = (operation: string, cwd: string) =>
  new VcsProcessSpawnError({
    operation,
    command: "git",
    cwd,
    cause: "ntpo update runs no source control commands",
  });

const ghOnlySourceControlHost = (runner: ProcessRunner.ProcessRunner["Service"]) =>
  SourceControlHost.SourceControlHost.of({
    settings: {
      get: Effect.succeed(DEFAULT_SERVER_SETTINGS),
      getWithSecrets: () => Effect.succeed(DEFAULT_SERVER_SETTINGS),
    },
    process: {
      run: Effect.fn("cli.updateChannel.ghCli")(function* (
        input: Parameters<SourceControlHost.SourceControlHost["Service"]["process"]["run"]>[0],
      ) {
        const result = yield* runner
          .run({
            command: input.command,
            args: input.args,
            cwd: input.cwd,
            env: input.env,
            timeout: Duration.millis(GH_CREDENTIAL_TIMEOUT_MS),
            maxOutputBytes: GH_CREDENTIAL_MAX_OUTPUT_BYTES,
          })
          .pipe(
            Effect.mapError((cause): VcsError =>
              cause._tag === "ProcessTimeoutError"
                ? new VcsProcessTimeoutError({
                    operation: input.operation,
                    command: input.command,
                    cwd: input.cwd,
                    timeoutMs: cause.timeoutMs,
                  })
                : new VcsProcessSpawnError({
                    operation: input.operation,
                    command: input.command,
                    cwd: input.cwd,
                    cause,
                  }),
            ),
          );
        if (result.code !== 0) {
          return yield* new VcsProcessExitError({
            operation: input.operation,
            command: input.command,
            cwd: input.cwd,
            argumentCount: input.args.length,
            exitCode: Number(result.code ?? 0),
            detail: result.stderr,
          });
        }
        return {
          stdout: result.stdout,
          stderr: result.stderr,
          exitCode: result.code,
          stdoutTruncated: result.stdoutTruncated,
          stderrTruncated: result.stderrTruncated,
        };
      }),
    },
    git: {
      execute: () => Effect.fail(unusableGitCommand()),
      resolveCommit: () => Effect.fail(unusableGitCommand()),
      remotes: () => Effect.fail(unusableVcsCommand("ntpo update", "")),
      readConfigValue: () => Effect.fail(unusableGitCommand()),
      resolvePrimaryRemoteName: () => Effect.fail(unusableGitCommand()),
      ensureRemote: () => Effect.fail(unusableGitCommand()),
      listLocalBranchNames: () => Effect.fail(unusableGitCommand()),
      fetchRemoteBranch: () => Effect.fail(unusableGitCommand()),
      fetchRemoteTrackingBranch: () => Effect.fail(unusableGitCommand()),
      setBranchUpstream: () => Effect.fail(unusableGitCommand()),
      createBranch: () => Effect.fail(unusableGitCommand()),
      writeConfigValue: () => Effect.fail(unusableGitCommand()),
      switchRef: () => Effect.fail(unusableGitCommand()),
    },
  });

const openSession = Effect.fn("cli.updateChannel.openSession")(function* (
  input: ReleaseChannelInput,
  userAgent: string,
) {
  const channel = yield* resolveReleaseChannel(input, yield* HostProcess.Environment);
  return yield* openReleaseChannel(channel, userAgent);
});

const GitHubReleaseAsset = Schema.Struct({ name: Schema.String, url: Schema.String });
const GitHubRelease = Schema.Struct({
  tag_name: Schema.String,
  draft: Schema.Boolean,
  published_at: Schema.optional(Schema.String),
  assets: Schema.Array(GitHubReleaseAsset),
});
const GitHubReleases = Schema.Array(GitHubRelease);
type GitHubReleaseAsset = typeof GitHubReleaseAsset.Type;
type GitHubRelease = typeof GitHubRelease.Type;

const requestReleases = Effect.fn("cli.updateChannel.requestReleases")(function* <
  S extends Schema.Constraint,
>(session: ChannelSession, suffix: string, schema: S) {
  const client = yield* HttpClient.HttpClient;
  const url = `${session.channel.apiBaseUrl}/repos/${session.channel.repository}/releases${suffix}`;
  const request = HttpClientRequest.get(url).pipe(
    HttpClientRequest.setHeaders({
      accept: "application/vnd.github+json",
      authorization: `Bearer ${Redacted.value(session.token)}`,
      "user-agent": session.userAgent,
      "x-github-api-version": GITHUB_API_VERSION,
    }),
  );
  const response = yield* client.execute(request).pipe(
    Effect.mapError(
      (cause) =>
        new ReleaseChannelRequestError({
          stage: "releases",
          host: session.channel.apiHost,
          cause,
        }),
    ),
    Effect.timeoutOption(REQUEST_STALL_TIMEOUT),
    Effect.flatMap(
      Option.match({
        onNone: () =>
          Effect.fail(
            new ReleaseChannelRequestError({
              stage: "releases",
              host: session.channel.apiHost,
              cause: new Cause.TimeoutError(),
            }),
          ),
        onSome: (response) => Effect.succeed(response),
      }),
    ),
  );
  if (response.status === 401) {
    return yield* new ReleaseChannelUnauthenticatedError({ host: session.channel.credentialHost });
  }
  const rateLimited = response.status === 403 && response.headers["x-ratelimit-remaining"] === "0";
  if (response.status === 404 || (response.status === 403 && !rateLimited)) {
    return yield* new ReleaseRepositoryNotFoundError({
      repository: session.channel.repository,
      status: response.status,
    });
  }
  if (response.status < 200 || response.status >= 300) {
    return yield* new ReleaseChannelRequestError({
      stage: "releases",
      host: session.channel.apiHost,
      status: response.status,
      cause: `HTTP ${response.status}`,
    });
  }
  return yield* HttpClientResponse.schemaBodyJson(schema)(response).pipe(
    Effect.mapError(
      (cause) =>
        new ReleaseChannelRequestError({
          stage: "releases",
          host: session.channel.apiHost,
          status: response.status,
          cause,
        }),
    ),
  );
});

const listReleases = Effect.fn("cli.updateChannel.listReleases")((session: ChannelSession) =>
  requestReleases(session, `?per_page=${RELEASES_PAGE_SIZE}`, GitHubReleases),
);

const getReleaseByTag = Effect.fn("cli.updateChannel.getReleaseByTag")(
  (session: ChannelSession, tag: string) =>
    requestReleases(session, `/tags/${encodeURIComponent(tag)}`, GitHubRelease).pipe(
      Effect.catchTags({
        ReleaseRepositoryNotFoundError: (error) =>
          error.status === 404 ? Effect.void : Effect.fail(error),
      }),
    ),
);

const assetPrefix = (channel: ReleaseChannel) =>
  `${channel.apiBaseUrl}/repos/${channel.repository}/releases/assets/`;

const assetRef = (
  channel: ReleaseChannel,
  asset: GitHubReleaseAsset,
): ReleaseAssetRef | undefined =>
  asset.url.startsWith(assetPrefix(channel)) ? { name: asset.name, url: asset.url } : undefined;

const selectResolvedRelease = Effect.fn("cli.updateChannel.selectRelease")(function* (input: {
  readonly channel: ReleaseChannel;
  readonly releases: ReadonlyArray<GitHubRelease>;
  readonly version: string;
  readonly track: CliReleaseChannel;
}) {
  const { channel, releases, version } = input;
  const release = releases.find((entry) => !entry.draft && entry.tag_name === `v${version}`);
  if (release === undefined) {
    return yield* new ReleaseNotFoundError({
      repository: channel.repository,
      track: input.track,
      published: releases.filter((entry) => !entry.draft).length,
    });
  }
  const platform = yield* HostProcess.Platform;
  const arch = yield* HostProcess.Architecture;
  const platformKey = cliArchivePlatformKey(platform, arch);
  const archive =
    platformKey === undefined
      ? undefined
      : findReleaseAsset(release.assets, releaseArchiveAssetCandidates(version, platformKey));
  if (platformKey === undefined || archive === undefined) {
    return yield* new ReleaseAssetMissingError({ version, target: `${platform}-${arch}` });
  }
  const checksums = findReleaseAsset(release.assets, [RELEASE_CHECKSUMS_ASSET]);
  if (checksums === undefined) {
    return yield* new ReleaseChecksumMissingError({ version, asset: archive.name });
  }
  const resolvedArchive = assetRef(channel, archive);
  const resolvedChecksums = assetRef(channel, checksums);
  const outside =
    resolvedArchive === undefined
      ? archive
      : resolvedChecksums === undefined
        ? checksums
        : undefined;
  if (outside !== undefined) {
    return yield* new ReleaseAssetOutsideChannelError({
      asset: outside.name,
      host: URL.parse(outside.url)?.host ?? "an unparseable URL",
    });
  }
  return {
    channel,
    version,
    publishedAt: release.published_at,
    archive: { name: archive.name, url: archive.url },
    checksums: { name: checksums.name, url: checksums.url },
    runtimeManifest: undefined,
  } satisfies ResolvedRelease;
});

const resolveNewest = Effect.fn("cli.updateChannel.resolveNewest")(function* (
  input: ReleaseQueryInput,
) {
  const session = yield* openSession(
    {
      repository: input.repository,
      repositoryFlag: input.repositoryFlag,
      apiBaseUrl: input.apiBaseUrl,
      token: input.token,
    },
    input.userAgent,
  );
  const releases = yield* listReleases(session);
  const version = newestCliReleaseVersion(releases, input.channel);
  if (version === undefined) {
    return yield* new ReleaseNotFoundError({
      repository: session.channel.repository,
      track: input.channel,
      published: releases.filter((release) => !release.draft).length,
    });
  }
  return yield* selectResolvedRelease({
    channel: session.channel,
    releases,
    version,
    track: input.channel,
  }).pipe(
    Effect.map((release) => ({ version: release.version, publishedAt: release.publishedAt })),
  );
});

const resolveRelease = Effect.fn("cli.updateChannel.resolveRelease")(function* (
  input: ReleaseQueryInput & { readonly version: string },
) {
  const session = yield* openSession(
    {
      repository: input.repository,
      repositoryFlag: input.repositoryFlag,
      apiBaseUrl: input.apiBaseUrl,
      token: input.token,
    },
    input.userAgent,
  );
  const releases = yield* listReleases(session);
  const tag = `v${input.version}`;
  const tagRelease = releases.some((entry) => !entry.draft && entry.tag_name === tag)
    ? undefined
    : yield* getReleaseByTag(session, tag);
  return yield* selectResolvedRelease({
    channel: session.channel,
    releases: tagRelease && !tagRelease.draft ? [tagRelease] : releases,
    version: input.version,
    track: input.channel,
  });
});

const fetchChecksums = Effect.fn("cli.updateChannel.fetchChecksums")(function* (
  session: ChannelSession,
  asset: ReleaseAssetRef,
) {
  const client = yield* HttpClient.HttpClient;
  const request = HttpClientRequest.get(asset.url).pipe(
    HttpClientRequest.setHeaders({
      accept: "application/octet-stream",
      authorization: `Bearer ${Redacted.value(session.token)}`,
      "user-agent": session.userAgent,
      "x-github-api-version": GITHUB_API_VERSION,
    }),
  );
  const response = yield* client.execute(request).pipe(
    Effect.mapError(
      (cause) =>
        new ReleaseChannelRequestError({
          stage: "checksums",
          host: session.channel.apiHost,
          cause,
        }),
    ),
    Effect.timeoutOption(REQUEST_STALL_TIMEOUT),
    Effect.flatMap(
      Option.match({
        onNone: () =>
          Effect.fail(
            new ReleaseChannelRequestError({
              stage: "checksums",
              host: session.channel.apiHost,
              cause: new Cause.TimeoutError(),
            }),
          ),
        onSome: (response) => Effect.succeed(response),
      }),
    ),
  );
  if (response.status === 401) {
    return yield* new ReleaseChannelUnauthenticatedError({ host: session.channel.credentialHost });
  }
  if (response.status < 200 || response.status >= 300) {
    return yield* new ReleaseChannelRequestError({
      stage: "checksums",
      host: session.channel.apiHost,
      status: response.status,
      cause: `HTTP ${response.status}`,
    });
  }
  return yield* response.text.pipe(
    Effect.mapError(
      (cause) =>
        new ReleaseChannelRequestError({
          stage: "checksums",
          host: session.channel.apiHost,
          cause,
        }),
    ),
  );
});

const downloadArchive = Effect.fn("cli.updateChannel.downloadArchive")(function* (
  session: ChannelSession,
  asset: ReleaseAssetRef,
  destination: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const client = yield* HttpClient.HttpClient;
  const request = HttpClientRequest.get(asset.url).pipe(
    HttpClientRequest.setHeaders({
      accept: "application/octet-stream",
      authorization: `Bearer ${Redacted.value(session.token)}`,
      "user-agent": session.userAgent,
      "x-github-api-version": GITHUB_API_VERSION,
    }),
  );
  const response = yield* client.execute(request).pipe(
    Effect.mapError(
      (cause) =>
        new ReleaseChannelRequestError({
          stage: "archive",
          host: session.channel.apiHost,
          cause,
        }),
    ),
  );
  if (response.status < 200 || response.status >= 300) {
    return yield* new ReleaseChannelRequestError({
      stage: "archive",
      host: session.channel.apiHost,
      status: response.status,
      cause: `HTTP ${response.status}`,
    });
  }
  yield* response.stream.pipe(
    Stream.timeoutOrElse({
      duration: REQUEST_STALL_TIMEOUT,
      orElse: () => Stream.fail(new Cause.TimeoutError()),
    }),
    Stream.run(fs.sink(destination)),
    Effect.mapError((cause) =>
      cause._tag === "PlatformError"
        ? new ReleaseFileError({ stage: "stage", path: destination, cause })
        : isReleaseChannelRequestError(cause)
          ? cause
          : new ReleaseChannelRequestError({
              stage: "archive",
              host: session.channel.apiHost,
              cause,
            }),
    ),
  );
});

const installedRuntimeIsVerified = Effect.fn("cli.updateChannel.runtimeIsInstalled")(
  function* (input: { readonly baseDir: string; readonly version: string }) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const paths = pinnedRuntimePaths(
      path,
      input.baseDir,
      input.version,
      yield* HostProcess.Platform,
    );
    const entry = yield* fs.exists(paths.entryPath).pipe(Effect.orElseSucceed(() => false));
    if (!entry) return false;
    const sentinel = yield* fs.readFileString(paths.sentinelPath).pipe(Effect.option);
    return Option.isSome(sentinel) && sentinel.value.trim() === input.version;
  },
);

const unpack = Effect.fn("cli.updateChannel.unpack")(function* (input: {
  readonly version: string;
  readonly archivePath: string;
  readonly destination: string;
}) {
  const runner = yield* ProcessRunner.ProcessRunner;
  const result = yield* runner
    .run({
      command: cliArchiveTarCommand(yield* HostProcess.Platform, yield* HostProcess.Environment),
      args: ["-xf", input.archivePath, "-C", input.destination, "--strip-components=1"],
      timeout: UNPACK_TIMEOUT,
    })
    .pipe(Effect.mapError((cause) => new ReleaseUnpackError({ version: input.version, cause })));
  if (result.code !== 0) {
    return yield* new ReleaseUnpackError({
      version: input.version,
      ...(result.code === null ? {} : { exitCode: Number(result.code) }),
    });
  }
});

const stageRuntime = Effect.fn("cli.updateChannel.stageRuntime")(function* (
  input: ReleaseStageInput,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const platform = yield* HostProcess.Platform;
  const release = input.release;
  const version = release.version;
  const updatePaths = releaseUpdatePaths(path, input.baseDir);
  const final = pinnedRuntimePaths(path, input.baseDir, version, platform);
  const stageError = (cause: unknown) =>
    new ReleaseFileError({ stage: "stage", path: updatePaths.staging, cause });
  const publishError = (cause: unknown) =>
    new ReleaseFileError({ stage: "publish", path: final.versionDir, cause });

  return yield* withReleaseUpdateLock(
    updatePaths,
    Effect.gen(function* () {
      const state = yield* readReleaseUpdateState(updatePaths);
      const recorded =
        Option.isSome(state) && state.value.selected === version ? state.value : undefined;
      if (
        recorded !== undefined &&
        (yield* installedRuntimeIsVerified({ baseDir: input.baseDir, version }))
      ) {
        input.onProgress?.({ stage: "cached" });
        return {
          version,
          downloaded: false,
          from: recorded.previous,
          restart: recorded.restart,
        } satisfies ReleaseStageResult;
      }
      const session = yield* openReleaseChannel(release.channel, input.userAgent);
      const expected = parseChecksums(yield* fetchChecksums(session, release.checksums)).get(
        release.archive.name,
      );
      if (expected === undefined) {
        return yield* new ReleaseChecksumMissingError({
          version,
          asset: release.archive.name,
        });
      }
      if (
        recorded !== undefined &&
        recorded.archiveSha256 === expected &&
        (yield* installedRuntimeIsVerified({ baseDir: input.baseDir, version }))
      ) {
        input.onProgress?.({ stage: "cached" });
        return {
          version,
          downloaded: false,
          from: recorded.previous,
          restart: recorded.restart,
        } satisfies ReleaseStageResult;
      }
      yield* fs
        .remove(updatePaths.staging, { recursive: true, force: true })
        .pipe(Effect.mapError(stageError));
      yield* fs
        .makeDirectory(updatePaths.staging, { recursive: true })
        .pipe(Effect.mapError(stageError));
      const stagingDir = yield* fs
        .makeTempDirectory({ directory: updatePaths.staging, prefix: `${version}-` })
        .pipe(Effect.mapError(stageError));
      return yield* Effect.gen(function* () {
        const archivePath = path.join(stagingDir, release.archive.name);
        input.onProgress?.({ stage: "download", received: 0, total: undefined });
        yield* downloadArchive(session, release.archive, archivePath);
        input.onProgress?.({ stage: "verify" });
        const actual = yield* archiveSha256(archivePath).pipe(Effect.mapError(stageError));
        if (actual !== expected) {
          return yield* new ReleaseChecksumMismatchError({
            version,
            asset: release.archive.name,
          });
        }
        const runtimeDir = path.join(stagingDir, "runtime");
        yield* fs.makeDirectory(runtimeDir).pipe(Effect.mapError(stageError));
        input.onProgress?.({ stage: "extract" });
        yield* unpack({ version, archivePath, destination: runtimeDir });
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
        input.onProgress?.({ stage: "validate" });
        yield* fs
          .makeDirectory(path.dirname(final.versionDir), { recursive: true })
          .pipe(Effect.mapError(publishError));
        yield* fs
          .remove(final.versionDir, { recursive: true, force: true })
          .pipe(Effect.mapError(publishError));
        yield* fs.rename(runtimeDir, final.versionDir).pipe(Effect.mapError(publishError));
        yield* writeReleaseUpdateState(updatePaths, {
          selected: version,
          previous: input.currentVersion,
          archiveSha256: expected,
          restart: "pending",
          committedAt: DateTime.formatIso(yield* DateTime.now),
        });
        return {
          version,
          downloaded: true,
          from: input.currentVersion,
          restart: "pending" as const,
        } satisfies ReleaseStageResult;
      }).pipe(
        Effect.ensuring(
          fs.remove(stagingDir, { recursive: true, force: true }).pipe(Effect.ignore),
        ),
      );
    }),
  );
});

const commitSwitch = Effect.fn("cli.updateChannel.commitSwitch")(function* (
  input: ReleaseCommitInput,
) {
  const path = yield* Path.Path;
  const updatePaths = releaseUpdatePaths(path, input.baseDir);
  yield* withReleaseUpdateLock(
    updatePaths,
    Effect.gen(function* () {
      const state = yield* readReleaseUpdateState(updatePaths);
      if (Option.isNone(state) || state.value.selected !== input.version) return;
      yield* writeReleaseUpdateState(updatePaths, {
        ...state.value,
        previous: input.currentVersion,
        restart: "approved",
      });
    }),
  );
});

const makeAdapter = Effect.fn("cli.updateChannel.make")(function* (apiBaseUrl?: string) {
  const context = yield* Effect.context<ChannelRequirements>();
  return UpdateChannelAdapter.of({
    resolveNewest: Effect.fn("UpdateChannelAdapter.resolveNewest")((input) =>
      resolveNewest({ ...input, apiBaseUrl: input.apiBaseUrl ?? apiBaseUrl }).pipe(
        Effect.provideContext(context),
      ),
    ),
    resolveRelease: Effect.fn("UpdateChannelAdapter.resolveRelease")((input) =>
      resolveRelease({ ...input, apiBaseUrl: input.apiBaseUrl ?? apiBaseUrl }).pipe(
        Effect.provideContext(context),
      ),
    ),
    stage: Effect.fn("UpdateChannelAdapter.stage")((input) =>
      stageRuntime(input).pipe(Effect.provideContext(context)),
    ),
    commit: Effect.fn("UpdateChannelAdapter.commit")((input) =>
      commitSwitch(input).pipe(Effect.provideContext(context)),
    ),
  });
});

export const ghCredentialSourceControlHostLayer: Layer.Layer<
  SourceControlHost.SourceControlHost,
  never,
  ProcessRunner.ProcessRunner
> = Layer.effect(
  SourceControlHost.SourceControlHost,
  Effect.map(ProcessRunner.ProcessRunner, ghOnlySourceControlHost),
);

export type ChannelLayer = Layer.Layer<
  UpdateChannelAdapter,
  never,
  Exclude<ChannelRequirements, ReleaseChannelCredentials>
>;

export const layer: ChannelLayer = Layer.effect(UpdateChannelAdapter, makeAdapter()).pipe(
  Layer.provide(layerGitHub),
  Layer.provide(GitHubCredentials.layer),
  Layer.provide(ghCredentialSourceControlHostLayer),
  Layer.provide(Layer.fresh(NodeCrypto.layer)),
  Layer.provide(Layer.succeed(HostProcess.WorkingDirectory, process.cwd())),
);

export const TestCommandChannelLayer = Context.Reference<ChannelLayer | undefined>(
  "ntpo/cli/updateChannel/TestCommandChannelLayer",
  { defaultValue: () => undefined },
);

export const testChannelLayer = (channel: {
  readonly client: HttpClient.HttpClient;
  readonly runner: ProcessRunner.ProcessRunner["Service"];
  readonly credentials?: ReleaseChannelCredentials["Service"] | undefined;
  readonly platform: NodeJS.Platform;
  readonly arch: NodeJS.Architecture;
  readonly environment: Readonly<Record<string, string | undefined>>;
  readonly workingDirectory?: string | undefined;
  readonly apiBaseUrl?: string | undefined;
}) =>
  Layer.effect(UpdateChannelAdapter, makeAdapter(channel.apiBaseUrl)).pipe(
    Layer.provide(
      Layer.succeed(
        ReleaseChannelCredentials,
        channel.credentials ??
          ReleaseChannelCredentials.of({
            token: Effect.fn("ReleaseChannelCredentials.token")((host) =>
              Effect.fail(new ReleaseChannelUnauthenticatedError({ host })),
            ),
          }),
      ),
    ),
    Layer.provide(Layer.succeed(HttpClient.HttpClient, channel.client)),
    Layer.provide(Layer.succeed(ProcessRunner.ProcessRunner, channel.runner)),
    Layer.provide(Layer.succeed(HostProcess.Platform, channel.platform)),
    Layer.provide(Layer.succeed(HostProcess.Architecture, channel.arch)),
    Layer.provide(Layer.succeed(HostProcess.Environment, channel.environment)),
    Layer.provide(Layer.succeed(HostProcess.WorkingDirectory, channel.workingDirectory ?? "/")),
  );
