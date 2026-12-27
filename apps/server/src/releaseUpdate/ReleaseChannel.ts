import * as Cause from "effect/Cause";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

import {
  cliArchivePlatformKey,
  newestCliReleaseVersion,
  type CliReleaseChannel,
} from "@ntpo/shared/cliRelease";
import {
  findReleaseAsset,
  NTPO_RELEASE_REPOSITORY_ENV,
  RELEASE_CHECKSUMS_ASSET,
  releaseArchiveAssetCandidates,
  resolveReleaseRepository,
} from "@ntpo/shared/releaseAssets";

import { ReleaseChannelCredentials } from "./ReleaseChannelCredentials.ts";
import {
  ReleaseAssetMissingError,
  ReleaseAssetOutsideChannelError,
  ReleaseChannelInvalidError,
  ReleaseChannelNotConfiguredError,
  ReleaseChannelRequestError,
  ReleaseChannelUnauthenticatedError,
  ReleaseChecksumMissingError,
  ReleaseFileError,
  ReleaseNotFoundError,
  ReleaseRepositoryNotFoundError,
} from "./ReleaseUpdateErrors.ts";

const GITHUB_API_BASE_URL = "https://api.github.com";
const GITHUB_API_VERSION = "2022-11-28";
const REQUEST_STALL_TIMEOUT = Duration.minutes(1);
const RELEASES_PAGE_SIZE = "100";
const REPOSITORY_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/(?!\.\.?$)[A-Za-z0-9._-]{1,100}$/;

export interface ReleaseChannelInput {
  readonly repository?: string | undefined;
  readonly repositoryFlag?: string | undefined;
  readonly apiBaseUrl?: string | undefined;
  readonly token?: Redacted.Redacted<string> | undefined;
}

export interface ReleaseChannel {
  readonly repository: string;
  readonly apiBaseUrl: string;
  readonly apiHost: string;
  readonly credentialHost: string;
  readonly configuredToken: Redacted.Redacted<string> | undefined;
}

interface ReleaseChannelSession {
  readonly channel: ReleaseChannel;
  readonly token: Redacted.Redacted<string>;
  readonly userAgent: string;
}

const GitHubReleaseAsset = Schema.Struct({ name: Schema.String, url: Schema.String });
const GitHubRelease = Schema.Struct({
  tag_name: Schema.String,
  draft: Schema.Boolean,
  assets: Schema.Array(GitHubReleaseAsset),
});
const GitHubReleases = Schema.Array(GitHubRelease);
type GitHubReleaseAsset = typeof GitHubReleaseAsset.Type;
type GitHubRelease = typeof GitHubRelease.Type;

export interface ReleaseSelection {
  readonly version: string;
  readonly archive: GitHubReleaseAsset;
  readonly checksums: GitHubReleaseAsset;
}

export function resolveReleaseChannel(
  input: ReleaseChannelInput,
  environment: Readonly<Record<string, string | undefined>>,
): Effect.Effect<ReleaseChannel, ReleaseChannelNotConfiguredError | ReleaseChannelInvalidError> {
  const choice = resolveReleaseRepository({ explicit: input.repository, environment });
  const repository = choice.repository;
  const setting =
    choice.source === "explicit"
      ? (input.repositoryFlag ?? "the release repository parameter")
      : choice.source === "environment"
        ? NTPO_RELEASE_REPOSITORY_ENV
        : "the default release repository";
  if (repository === "") {
    return Effect.fail(new ReleaseChannelNotConfiguredError({ setting }));
  }
  const apiBaseUrl = (input.apiBaseUrl ?? GITHUB_API_BASE_URL).trim().replace(/\/+$/, "");
  const api = URL.parse(apiBaseUrl);
  if (!REPOSITORY_PATTERN.test(repository) || api?.protocol !== "https:") {
    return Effect.fail(new ReleaseChannelInvalidError({ setting }));
  }
  return Effect.succeed({
    repository,
    apiBaseUrl,
    apiHost: api.host,
    credentialHost: api.hostname === "api.github.com" ? "github.com" : api.hostname,
    configuredToken: input.token,
  });
}

export const openReleaseChannel = Effect.fn("ReleaseChannel.open")(function* (
  channel: ReleaseChannel,
  userAgent: string,
) {
  const token =
    channel.configuredToken ??
    (yield* (yield* ReleaseChannelCredentials).token(channel.credentialHost));
  return { channel, token, userAgent } satisfies ReleaseChannelSession;
});

const assetPrefix = (channel: ReleaseChannel) =>
  `${channel.apiBaseUrl}/repos/${channel.repository}/releases/assets/`;

const send = Effect.fn("ReleaseChannel.send")(function* (
  session: ReleaseChannelSession,
  url: string,
  accept: string,
  stage: ReleaseChannelRequestError["stage"],
) {
  const client = yield* HttpClient.HttpClient;
  const { channel } = session;
  const request = HttpClientRequest.get(url).pipe(
    HttpClientRequest.setHeaders({
      accept,
      authorization: `Bearer ${Redacted.value(session.token)}`,
      "user-agent": session.userAgent,
      "x-github-api-version": GITHUB_API_VERSION,
    }),
  );
  const response = yield* client.execute(request).pipe(
    Effect.timeout(REQUEST_STALL_TIMEOUT),
    Effect.mapError(
      (cause) => new ReleaseChannelRequestError({ stage, host: channel.apiHost, cause }),
    ),
  );
  const status = response.status;
  if (status === 401) {
    return yield* new ReleaseChannelUnauthenticatedError({ host: channel.credentialHost });
  }
  const rateLimited = status === 403 && response.headers["x-ratelimit-remaining"] === "0";
  if (stage === "releases" && (status === 404 || (status === 403 && !rateLimited))) {
    return yield* new ReleaseRepositoryNotFoundError({ repository: channel.repository, status });
  }
  if (status < 200 || status >= 300) {
    return yield* new ReleaseChannelRequestError({
      stage,
      host: channel.apiHost,
      status,
      cause: `HTTP ${status}`,
    });
  }
  return response;
});

export const listReleases = Effect.fn("ReleaseChannel.listReleases")(function* (
  session: ReleaseChannelSession,
) {
  const { channel } = session;
  const url = `${channel.apiBaseUrl}/repos/${channel.repository}/releases?per_page=${RELEASES_PAGE_SIZE}`;
  const response = yield* send(session, url, "application/vnd.github+json", "releases");
  return yield* HttpClientResponse.schemaBodyJson(GitHubReleases)(response).pipe(
    Effect.mapError(
      (cause) =>
        new ReleaseChannelRequestError({
          stage: "releases",
          host: channel.apiHost,
          status: response.status,
          cause,
        }),
    ),
  );
});

export function selectRelease(input: {
  readonly channel: ReleaseChannel;
  readonly releases: ReadonlyArray<GitHubRelease>;
  readonly track: CliReleaseChannel;
  readonly platform: NodeJS.Platform;
  readonly arch: string;
}): Effect.Effect<
  ReleaseSelection,
  | ReleaseNotFoundError
  | ReleaseAssetMissingError
  | ReleaseChecksumMissingError
  | ReleaseAssetOutsideChannelError
> {
  const { channel, releases, track } = input;
  const version = newestCliReleaseVersion(releases, track);
  const release =
    version === undefined
      ? undefined
      : releases.find((entry) => !entry.draft && entry.tag_name === `v${version}`);
  if (version === undefined || release === undefined) {
    return Effect.fail(
      new ReleaseNotFoundError({
        repository: channel.repository,
        track,
        published: releases.filter((entry) => !entry.draft).length,
      }),
    );
  }
  const platformKey = cliArchivePlatformKey(input.platform, input.arch);
  const archive =
    platformKey === undefined
      ? undefined
      : findReleaseAsset(release.assets, releaseArchiveAssetCandidates(version, platformKey));
  if (platformKey === undefined || archive === undefined) {
    return Effect.fail(
      new ReleaseAssetMissingError({ version, target: `${input.platform}-${input.arch}` }),
    );
  }
  const checksums = findReleaseAsset(release.assets, [RELEASE_CHECKSUMS_ASSET]);
  if (checksums === undefined) {
    return Effect.fail(new ReleaseChecksumMissingError({ version, asset: archive.name }));
  }
  const outside = [archive, checksums].find((asset) => !asset.url.startsWith(assetPrefix(channel)));
  if (outside !== undefined) {
    return Effect.fail(
      new ReleaseAssetOutsideChannelError({
        asset: outside.name,
        host: URL.parse(outside.url)?.host ?? "an unparseable URL",
      }),
    );
  }
  return Effect.succeed({ version, archive, checksums });
}

export const downloadChecksums = Effect.fn("ReleaseChannel.downloadChecksums")(function* (
  session: ReleaseChannelSession,
  asset: GitHubReleaseAsset,
) {
  const response = yield* send(session, asset.url, "application/octet-stream", "checksums");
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

export const downloadArchive = Effect.fn("ReleaseChannel.downloadArchive")(function* (
  session: ReleaseChannelSession,
  asset: GitHubReleaseAsset,
  destination: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const response = yield* send(session, asset.url, "application/octet-stream", "archive");
  yield* response.stream.pipe(
    Stream.timeoutOrElse({
      duration: REQUEST_STALL_TIMEOUT,
      orElse: () => Stream.fail(new Cause.TimeoutError()),
    }),
    Stream.run(fs.sink(destination)),
    Effect.mapError((cause) =>
      cause._tag === "PlatformError"
        ? new ReleaseFileError({ stage: "stage", path: destination, cause })
        : new ReleaseChannelRequestError({
            stage: "archive",
            host: session.channel.apiHost,
            cause,
          }),
    ),
  );
});
