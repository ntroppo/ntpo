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

import {
  CLI_ARCHIVE_PLATFORM_KEYS,
  isPublishableCliReleaseVersion,
  type CliArchivePlatformKey,
} from "@ntpo/shared/cliRelease";
import {
  RELEASE_CHECKSUMS_ASSET,
  releaseArchiveAssetName,
  releaseRuntimeManifestAssetName,
} from "@ntpo/shared/releaseAssets";

import {
  readReleaseAsset,
  renderSha256Sums,
  requireReleaseCommand,
  runReleaseCommand,
  type ReleaseCommandRunner,
} from "./lib/release-verify.ts";
import { writeReleaseRuntimeManifest } from "./release-runtime-manifest.ts";

export class NtpoReleaseAssetsError extends Schema.TaggedError<NtpoReleaseAssetsError>()(
  "NtpoReleaseAssetsError",
  { message: Schema.String },
) {}

export function parseBuildTargets(text: string): ReadonlyArray<CliArchivePlatformKey> {
  const targets: CliArchivePlatformKey[] = [];
  for (const entry of text
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)) {
    const key = CLI_ARCHIVE_PLATFORM_KEYS.find((candidate) => candidate === entry);
    if (key === undefined || targets.includes(key)) {
      throw new Error(
        `Unknown or repeated target ${entry}; use ${CLI_ARCHIVE_PLATFORM_KEYS.join(", ")}.`,
      );
    }
    targets.push(key);
  }
  return targets;
}

export const buildNtpoReleaseArchives = Effect.fn("buildNtpoReleaseArchives")(function* (input: {
  readonly archivesDir: string;
  readonly version: string;
  readonly targets: ReadonlyArray<CliArchivePlatformKey>;
  readonly runner?: ReleaseCommandRunner;
}) {
  const path = yield* Path.Path;
  const runner = input.runner ?? runReleaseCommand;
  for (const target of input.targets) {
    const [platform, arch] = target.split("-");
    if (platform === undefined || arch === undefined) continue;
    yield* requireReleaseCommand(runner, "node", [
      path.join("scripts", "build-cli-archive.ts"),
      "--platform",
      platform,
      "--arch",
      arch,
      "--version",
      input.version,
      "--output-dir",
      input.archivesDir,
    ]);
  }
});

export const assembleNtpoRelease = Effect.fn("assembleNtpoRelease")(function* (input: {
  readonly archivesDir: string;
  readonly outDir: string;
  readonly version: string;
  readonly runner?: ReleaseCommandRunner;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { version } = input;
  if (!isPublishableCliReleaseVersion(version)) {
    return yield* new NtpoReleaseAssetsError({
      message: `${version} is not a publishable release version.`,
    });
  }
  const available = new Set(yield* fs.readDirectory(input.archivesDir));
  const archives = CLI_ARCHIVE_PLATFORM_KEYS.map((key) =>
    releaseArchiveAssetName(version, key),
  ).filter((name) => available.has(name));
  if (archives.length === 0) {
    return yield* new NtpoReleaseAssetsError({
      message: `No runtime archive for ${version} in ${input.archivesDir}.`,
    });
  }
  yield* fs.makeDirectory(input.outDir, { recursive: true });
  if ((yield* fs.readDirectory(input.outDir)).length > 0) {
    return yield* new NtpoReleaseAssetsError({
      message: `${input.outDir} is not empty; assemble into an empty directory.`,
    });
  }
  for (const name of archives) {
    yield* fs.copyFile(path.join(input.archivesDir, name), path.join(input.outDir, name));
  }
  yield* writeReleaseRuntimeManifest(input.outDir, version, input.runner ?? runReleaseCommand);
  const assets = [];
  for (const name of [...archives, releaseRuntimeManifestAssetName(version)]) {
    assets.push(yield* readReleaseAsset(input.outDir, name));
  }
  const sums = renderSha256Sums(assets);
  const sumsPath = path.join(input.outDir, RELEASE_CHECKSUMS_ASSET);
  yield* fs.writeFileString(sumsPath, sums);
  if ((yield* fs.readFileString(sumsPath)) !== sums) {
    return yield* new NtpoReleaseAssetsError({ message: "SHA256SUMS read-back mismatch." });
  }
  return assets.map(({ name, size, sha256 }) => ({ name, size, sha256 }));
});

const command = Command.make(
  "ntpo-release-assets",
  {
    archivesDir: Flag.String("archives-dir"),
    outDir: Flag.String("out-dir"),
    version: Flag.String("version"),
    build: Flag.String("build").pipe(
      Flag.withDescription("Comma-separated platform keys to build with build-cli-archive first."),
      Flag.optional,
    ),
  },
  (input) =>
    Effect.gen(function* () {
      const build = Option.getOrUndefined(input.build);
      const targets =
        build !== undefined
          ? yield* Effect.try({
              try: () => parseBuildTargets(build),
              catch: (cause) =>
                new NtpoReleaseAssetsError({
                  message: cause instanceof Error ? cause.message : String(cause),
                }),
            })
          : [];
      if (targets.length > 0) {
        yield* buildNtpoReleaseArchives({
          archivesDir: input.archivesDir,
          version: input.version,
          targets,
        });
      }
      const assets = yield* assembleNtpoRelease(input);
      for (const asset of assets) {
        yield* Console.log(`${asset.sha256}  ${asset.size}  ${asset.name}`);
      }
    }),
);

if (import.meta.main) {
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
