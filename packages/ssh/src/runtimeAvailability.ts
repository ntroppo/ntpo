import type { SshPreflightStep } from "@ntpo/contracts";
import {
  CLI_RELEASE_CHECKSUMS_FILE,
  cliArchiveFileName,
  cliReleaseDownloadBaseUrl,
  type CliArchivePlatformKey,
} from "@ntpo/shared/cliRelease";
import { HttpClient } from "effect/http";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type { RemoteNtpoRunnerOptions } from "./remoteRuntime.ts";
import { MAX_RUNTIME_ARCHIVE_BYTES } from "./runtimeArchive.ts";

type Availability = "present" | "absent" | "unknown";
export const RuntimeReleaseHead = Context.Reference<
  (url: string) => Effect.Effect<Availability, never, HttpClient.HttpClient>
>("ssh/preflight/RuntimeReleaseHead", {
  defaultValue: () => (url) =>
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const response = yield* client.head(url);
      return response.status >= 200 && response.status < 300
        ? ("present" as const)
        : response.status === 404 || response.status === 410
          ? ("absent" as const)
          : ("unknown" as const);
    }).pipe(
      Effect.timeout("15 seconds"),
      Effect.orElseSucceed(() => "unknown" as const),
    ),
});
export const checkRuntimeAvailability = Effect.fn("ssh/preflight.runtime")(function* (input: {
  readonly runner: RemoteNtpoRunnerOptions;
  readonly platformKey: CliArchivePlatformKey;
  readonly installedCandidates: ReadonlyArray<{
    readonly version: string;
    readonly held?: "pending" | "rejected";
  }>;
  readonly ownerLabel: string;
  readonly hostHasData: boolean;
  readonly host?: string;
}) {
  const { runner, ownerLabel, platformKey, installedCandidates } = input;
  // Held fallbacks can run only through provisioning's published path and fresh-data gate.
  const installedVersions = installedCandidates
    .filter((candidate) => candidate.held === undefined)
    .map((candidate) => candidate.version);
  // Reusable candidates may avoid a transfer even when the requested archive exists.
  const result = (step: Omit<SshPreflightStep, "id">, needsTransfer = false) => ({
    step: { id: "runtime" as const, ...step },
    needsTransfer: needsTransfer && installedVersions.length === 0,
  });
  if (runner.nodeScriptPath?.trim())
    return result({
      state: "warning",
      summary: `Runs NTPO from ${runner.nodeScriptPath}; needs Node ${runner.nodeEngineRange ?? "supported by this build"}.`,
    });
  const version = runner.archiveVersion?.trim() ?? "";
  if (version && installedVersions.includes(version))
    return result({ state: "passed", summary: `NTPO ${version} is already installed.` });
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  let inconclusive = false;
  const fileName = cliArchiveFileName(version, platformKey);
  for (const [directory, requireSidecar] of [
    [runner.bundledArchiveDirectory, true],
    [runner.archiveDirectory, false],
  ] as const) {
    if (!directory?.trim()) continue;
    const available = yield* Effect.gen(function* () {
      const archivePath = path.join(directory, fileName);
      if (!(yield* fs.exists(archivePath))) return false;
      const stat = yield* fs.stat(archivePath);
      if (stat.type !== "File" || stat.size > BigInt(MAX_RUNTIME_ARCHIVE_BYTES)) return false;
      for (const file of requireSidecar ? [`${fileName}.sha256`] : []) {
        const filePath = path.join(directory, file);
        if (!(yield* fs.exists(filePath))) return false;
        if ((yield* fs.stat(filePath)).type !== "File") return false;
      }
      return true;
    }).pipe(
      Effect.orElseSucceed(() => {
        inconclusive = true;
        return false;
      }),
    );
    if (available)
      return result(
        { state: "passed", summary: `Uploads NTPO ${version} from ${ownerLabel}.` },
        true,
      );
  }
  const mirrorBaseUrl = cliReleaseDownloadBaseUrl(version, runner.releaseBaseUrl ?? undefined);
  if (mirrorBaseUrl !== undefined) {
    const head = yield* RuntimeReleaseHead;
    const checks = yield* Effect.all(
      [
        head(`${mirrorBaseUrl}/${fileName}`),
        head(`${mirrorBaseUrl}/${CLI_RELEASE_CHECKSUMS_FILE}`),
      ],
      { concurrency: "unbounded" },
    );
    if (checks.every((value) => value === "present"))
      return result(
        { state: "passed", summary: `Downloads the runtime ${version} from the release mirror.` },
        true,
      );
    if (!checks.includes("absent")) inconclusive = true;
  }
  if (installedVersions.length)
    return result({
      state: "warning",
      summary: `NTPO ${installedVersions[0]} is installed; connect checks whether it is compatible with NTPO ${version}.`,
    });
  if (inconclusive)
    return result({
      state: "warning",
      summary: `Could not confirm an NTPO ${version} runtime for ${platformKey}.`,
      detail: "Check the network and the release mirror, then check again.",
    });
  return result({
    state: "failed",
    summary: input.hostHasData
      ? `${input.host || "The host"} has data but no runtime this app can start, and no ${version} runtime for ${platformKey} is bundled or cached.`
      : `No ${version} runtime for ${platformKey} is bundled with this build or cached on ${ownerLabel}.`,
    fix: {
      actor: "human",
      instruction:
        "NTPO does not download runtimes. Install the NTPO runtime on the host manually.",
    },
  });
});
