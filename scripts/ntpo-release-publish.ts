#!/usr/bin/env node
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { Command, Flag } from "effect/cli";

import { CLI_ARCHIVE_PLATFORM_KEYS } from "@ntpo/shared/cliRelease";
import {
  findReleaseAsset,
  NTPO_RELEASE_REPOSITORY,
  NTPO_RELEASE_REPOSITORY_ENV,
  RELEASE_CHECKSUMS_ASSET,
  releaseArchiveAssetCandidates,
  releaseRuntimeManifestAssetCandidates,
  resolveReleaseRepository,
} from "@ntpo/shared/releaseAssets";
import * as HostProcess from "@ntpo/shared/HostProcess";

import { makeGitHubReleasesClient, type GitHubReleasesClient } from "./lib/github-releases.ts";
import { publishRelease, readLocalReleaseAssets } from "./publish-release.ts";

export class NtpoReleasePublishError extends Schema.TaggedError<NtpoReleasePublishError>()(
  "NtpoReleasePublishError",
  { message: Schema.String },
) {}

export interface NtpoPublishInput {
  readonly dir: string;
  readonly version: string;
  readonly name: string;
  readonly repository: string;
  readonly target: string | undefined;
}

export interface NtpoPublishAsset {
  readonly name: string;
  readonly size: number;
  readonly sha256: string;
}

const shellQuote = (value: string) =>
  /^[\w./:@=+-]+$/.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;

export function ntpoPublishCommand(input: NtpoPublishInput, mode: "dry-run" | "publish"): string {
  return [
    "node",
    "scripts/ntpo-release-publish.ts",
    "--dir",
    input.dir,
    "--version",
    input.version,
    "--name",
    input.name,
    "--repo",
    input.repository,
    ...(input.target === undefined ? [] : ["--target", input.target]),
    ...(mode === "publish" ? ["--publish"] : []),
  ]
    .map(shellQuote)
    .join(" ");
}

function renderNtpoPublishPlan(
  input: NtpoPublishInput,
  assets: ReadonlyArray<NtpoPublishAsset>,
): string {
  const rows = assets.map((asset) => `| ${asset.name} | ${asset.size} | ${asset.sha256} |`);
  return [
    `# Release plan: ${input.repository} v${input.version}`,
    "",
    `Release name: ${input.name}`,
    `Tag: v${input.version}${input.target === undefined ? " (on the default branch)" : ` at ${input.target}`}`,
    `Source directory: ${input.dir}`,
    `Assets: ${assets.length}`,
    "",
    "| file | bytes | sha256 |",
    "| --- | ---: | --- |",
    ...rows,
    "",
    "Reproduce this plan (read-only):",
    "",
    `    ${ntpoPublishCommand(input, "dry-run")}`,
    "",
    "Publish exactly these files (creates the release; needs NTPO_RELEASES_TOKEN with write access):",
    "",
    `    ${ntpoPublishCommand(input, "publish")}`,
    "",
  ].join("\n");
}

const planNtpoRelease = Effect.fn("planNtpoRelease")(function* (input: NtpoPublishInput) {
  const local = yield* readLocalReleaseAssets(input.dir, input.version, false).pipe(
    Effect.catchTags({
      ReleasePublishError: (error) =>
        Effect.fail(new NtpoReleasePublishError({ message: error.message })),
      PlatformError: (error) =>
        Effect.fail(
          new NtpoReleasePublishError({ message: `Cannot read ${input.dir}: ${error.message}` }),
        ),
    }),
  );
  if (findReleaseAsset(local, releaseRuntimeManifestAssetCandidates(input.version)) === undefined) {
    return yield* new NtpoReleasePublishError({
      message: `${input.dir} has no runtime manifest for ${input.version}.`,
    });
  }
  const archives = CLI_ARCHIVE_PLATFORM_KEYS.filter(
    (key) =>
      findReleaseAsset(local, releaseArchiveAssetCandidates(input.version, key)) !== undefined,
  );
  if (archives.length === 0) {
    return yield* new NtpoReleasePublishError({
      message: `${input.dir} has no runtime archive for ${input.version}.`,
    });
  }
  return local
    .map(({ name, size, sha256 }) => ({ name, size, sha256 }))
    .toSorted((a, b) =>
      a.name === RELEASE_CHECKSUMS_ASSET
        ? 1
        : b.name === RELEASE_CHECKSUMS_ASSET
          ? -1
          : a.name < b.name
            ? -1
            : 1,
    );
});

export const runNtpoReleasePublish = Effect.fn("runNtpoReleasePublish")(function* (
  input: NtpoPublishInput & {
    readonly client: GitHubReleasesClient | undefined;
    readonly publish: boolean;
    readonly planOut: string | undefined;
  },
) {
  const assets = yield* planNtpoRelease(input);
  const plan = renderNtpoPublishPlan(input, assets);
  yield* Console.log(plan);
  if (input.planOut !== undefined) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fs.makeDirectory(path.dirname(input.planOut), { recursive: true });
    yield* fs.writeFileString(input.planOut, plan);
  }
  if (input.client === undefined) return "planned" as const;
  const outcome = yield* publishRelease({
    client: input.client,
    dir: input.dir,
    version: input.version,
    name: input.name,
    assetsOnly: true,
    dryRun: !input.publish,
    target: input.target,
  });
  return outcome ?? ("dry-run" as const);
});

const command = Command.make(
  "ntpo-release-publish",
  {
    dir: Flag.String("dir"),
    version: Flag.String("version"),
    name: Flag.String("name"),
    repo: Flag.String("repo").pipe(Flag.optional),
    target: Flag.String("target").pipe(Flag.optional),
    planOut: Flag.String("plan-out").pipe(Flag.optional),
    offline: Flag.Boolean("offline").pipe(
      Flag.withDescription("Only verify the directory and print the plan; no GitHub request."),
      Flag.withDefault(false),
    ),
    publish: Flag.Boolean("publish").pipe(
      Flag.withDescription(
        "Create and publish the release. Without it, nothing is written to GitHub.",
      ),
      Flag.withDefault(false),
    ),
  },
  (flags) =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      if (flags.offline && flags.publish) {
        return yield* new NtpoReleasePublishError({
          message: "--offline cannot be combined with --publish.",
        });
      }
      const choice = resolveReleaseRepository({
        explicit: Option.getOrUndefined(flags.repo),
        environment: yield* HostProcess.Environment,
      });
      if (choice.repository === "") {
        return yield* new NtpoReleasePublishError({
          message: `${choice.source === "explicit" ? "--repo" : NTPO_RELEASE_REPOSITORY_ENV} is empty; unset it to use ${NTPO_RELEASE_REPOSITORY} or set owner/name.`,
        });
      }
      const input = {
        dir: path.resolve(flags.dir),
        version: flags.version,
        name: flags.name,
        repository: choice.repository,
        target: Option.getOrUndefined(flags.target),
      };
      const client = flags.offline ? undefined : yield* makeGitHubReleasesClient(choice.repository);
      const outcome = yield* runNtpoReleasePublish({
        ...input,
        client,
        publish: flags.publish,
        planOut: Option.getOrUndefined(Option.map(flags.planOut, (file) => path.resolve(file))),
      });
      yield* Console.log(`outcome=${outcome}`);
    }),
);

if (import.meta.main) {
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
