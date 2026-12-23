import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import {
  RELEASE_CHECKSUMS_ASSET,
  releaseArchiveAssetName,
  releaseRuntimeManifestAssetName,
} from "@ntpo/shared/releaseAssets";
import { ownRuntimeManifest, RUNTIME_MANIFEST_ARCHIVE_ENTRY } from "@ntpo/shared/runtimeManifest";

import { makeGitHubReleasesClient } from "./lib/github-releases.ts";
import type { ReleaseCommandRunner } from "./lib/release-verify.ts";
import {
  assembleNtpoRelease,
  buildNtpoReleaseArchives,
  parseBuildTargets,
} from "./ntpo-release-assets.ts";
import { ntpoPublishCommand, runNtpoReleasePublish } from "./ntpo-release-publish.ts";

const version = "0.2.0";
const archives = {
  "linux-x64": new TextEncoder().encode("linux runtime archive"),
  "darwin-arm64": new TextEncoder().encode("darwin runtime archive"),
} as const;

const sha256Hex = (bytes: Uint8Array) =>
  Effect.promise(() => crypto.subtle.digest("SHA-256", Uint8Array.from(bytes))).pipe(
    Effect.map((digest) =>
      Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(""),
    ),
  );

const archiveRunner =
  (calls: string[][], fs: FileSystem.FileSystem, path: Path.Path): ReleaseCommandRunner =>
  (program, args) =>
    Effect.gen(function* () {
      calls.push([program, ...args]);
      if (program === "node") {
        const outputDir = args[args.indexOf("--output-dir") + 1] ?? "";
        const key = `${args[args.indexOf("--platform") + 1]}-${args[args.indexOf("--arch") + 1]}`;
        const bytes = key === "linux-x64" ? archives["linux-x64"] : archives["darwin-arm64"];
        yield* fs
          .writeFile(
            path.join(
              outputDir,
              releaseArchiveAssetName(version, key === "linux-x64" ? "linux-x64" : "darwin-arm64"),
            ),
            bytes,
          )
          .pipe(Effect.orDie);
        return { exitCode: 0, stdout: "", stderr: "" };
      }
      const archive = args.find((arg) => arg.endsWith(".tar.gz")) ?? "";
      const entry = `${path.basename(archive).replace(/\.tar\.gz$/, "")}/${RUNTIME_MANIFEST_ARCHIVE_ENTRY}`;
      if (args[0] === "-tf") return { exitCode: 0, stdout: `${entry}\n`, stderr: "" };
      return { exitCode: 0, stdout: JSON.stringify(ownRuntimeManifest({ version })), stderr: "" };
    });

const assembledRelease = Effect.fn("test.assembledRelease")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-release-" });
  const archivesDir = path.join(root, "archives");
  const outDir = path.join(root, "release");
  yield* fs.makeDirectory(archivesDir);
  yield* fs.writeFileString(path.join(archivesDir, "unrelated.txt"), "not a release asset\n");
  const calls: string[][] = [];
  const runner = archiveRunner(calls, fs, path);
  yield* buildNtpoReleaseArchives({
    archivesDir,
    version,
    targets: parseBuildTargets("linux-x64,darwin-arm64"),
    runner,
  });
  const assets = yield* assembleNtpoRelease({ archivesDir, outDir, version, runner });
  return { root, outDir, assets, calls };
});

it.layer(NodeServices.layer)("ntpo release scripts", (it) => {
  it.effect(
    "assembles built archives, their runtime manifest and SHA256SUMS in the existing format",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { outDir, calls } = yield* assembledRelease();
        assert.deepStrictEqual(
          calls.filter((call) => call[0] === "node").map((call) => call.slice(1, 6)),
          [
            ["scripts/build-cli-archive.ts", "--platform", "linux", "--arch", "x64"],
            ["scripts/build-cli-archive.ts", "--platform", "darwin", "--arch", "arm64"],
          ],
        );
        const linux = releaseArchiveAssetName(version, "linux-x64");
        const darwin = releaseArchiveAssetName(version, "darwin-arm64");
        const manifestName = releaseRuntimeManifestAssetName(version);
        assert.deepStrictEqual(
          (yield* fs.readDirectory(outDir)).toSorted(),
          [RELEASE_CHECKSUMS_ASSET, darwin, manifestName, linux].toSorted(),
        );
        const sums = yield* fs.readFileString(path.join(outDir, RELEASE_CHECKSUMS_ASSET));
        assert.include(sums, `${yield* sha256Hex(archives["linux-x64"])}  ${linux}\n`);
        assert.include(sums, `${yield* sha256Hex(archives["darwin-arm64"])}  ${darwin}\n`);
        const manifestBytes = yield* fs.readFile(path.join(outDir, manifestName));
        assert.include(sums, `${yield* sha256Hex(manifestBytes)}  ${manifestName}\n`);
        const manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
        assert.deepStrictEqual(Object.keys(manifest.platforms).toSorted(), [
          "darwin-arm64",
          "linux-x64",
        ]);
        assert.strictEqual(manifest.platforms["linux-x64"].asset, linux);
      }),
  );

  it.effect("refuses to assemble into a directory that already holds files", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { root, outDir } = yield* assembledRelease();
      const failure = yield* assembleNtpoRelease({
        archivesDir: path.join(root, "archives"),
        outDir,
        version,
        runner: archiveRunner([], fs, path),
      }).pipe(Effect.flip);
      assert.include(failure.message, "not empty");
    }),
  );

  it.effect("saves a plan listing every file, its bytes and sha256 without contacting GitHub", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { root, outDir } = yield* assembledRelease();
      const planOut = path.join(root, "plan", "publish-plan.md");
      const input = {
        dir: outDir,
        version,
        name: "ntpo 0.2.0",
        repository: "ntroppo/ntpo",
        target: undefined,
      };
      const outcome = yield* runNtpoReleasePublish({
        ...input,
        client: undefined,
        publish: false,
        planOut,
      });
      assert.strictEqual(outcome, "planned");
      const plan = yield* fs.readFileString(planOut);
      for (const name of yield* fs.readDirectory(outDir)) {
        const bytes = yield* fs.readFile(path.join(outDir, name));
        assert.include(plan, `| ${name} | ${bytes.byteLength} | ${yield* sha256Hex(bytes)} |`);
      }
      assert.include(plan, ntpoPublishCommand(input, "dry-run"));
      assert.include(plan, `${ntpoPublishCommand(input, "dry-run")} --publish`);
    }),
  );

  it.effect("a dry run only reads from GitHub and never creates a release, tag or upload", () =>
    Effect.gen(function* () {
      const { outDir } = yield* assembledRelease();
      const requests: string[] = [];
      const fetch: typeof globalThis.fetch = async (url, init = {}) => {
        const method = init.method ?? "GET";
        requests.push(`${method} ${new URL(String(url)).pathname}`);
        if (method === "GET" && String(url).includes("/releases")) {
          return new Response("[]", { status: 200 });
        }
        return new Response("unexpected", { status: 500 });
      };
      const client = yield* makeGitHubReleasesClient("ntroppo/ntpo", { fetch }).pipe(
        Effect.provide(
          ConfigProvider.layer(
            ConfigProvider.fromEnv({ env: { NTPO_RELEASES_TOKEN: "fake-token" } }),
          ),
        ),
      );
      const outcome = yield* runNtpoReleasePublish({
        dir: outDir,
        version,
        name: "ntpo 0.2.0",
        repository: "ntroppo/ntpo",
        target: undefined,
        client,
        publish: false,
        planOut: undefined,
      });
      assert.strictEqual(outcome, "dry-run");
      assert.isAbove(requests.length, 0);
      assert.deepStrictEqual(
        requests.filter((request) => !request.startsWith("GET ")),
        [],
      );
    }),
  );

  it.effect("refuses to plan a directory whose files differ from SHA256SUMS", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { outDir } = yield* assembledRelease();
      yield* fs.writeFileString(
        path.join(outDir, releaseArchiveAssetName(version, "linux-x64")),
        "tampered",
      );
      const failure = yield* runNtpoReleasePublish({
        dir: outDir,
        version,
        name: "ntpo 0.2.0",
        repository: "ntroppo/ntpo",
        target: undefined,
        client: undefined,
        publish: false,
        planOut: undefined,
      }).pipe(Effect.flip);
      assert.include(failure.message, "Local checksum differs");
    }),
  );
});
