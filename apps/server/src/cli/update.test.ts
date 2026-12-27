import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as HostProcess from "@ntpo/shared/HostProcess";
import * as NetService from "@ntpo/shared/Net";
import {
  NTPO_RELEASE_REPOSITORY,
  NTPO_RELEASE_REPOSITORY_ENV,
  RELEASE_CHECKSUMS_ASSET,
  releaseArchiveAssetName,
} from "@ntpo/shared/releaseAssets";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as Runtime from "effect/Runtime";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as Cause from "effect/Cause";
import { runCliWithArgs } from "../binCli.ts";
import { releaseUpdatePaths } from "../releaseUpdate/ReleaseUpdateStore.ts";
import { CliError, CliOutput, Command } from "effect/cli";
import { HttpClient, HttpClientResponse } from "effect/http";
import * as TestConsole from "effect/testing/TestConsole";
import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";
import packageJson from "../../package.json" with { type: "json" };

import * as BootService from "../cloud/bootService.ts";
import { pinnedRuntimePaths, pinnedRuntimeVersionsDir } from "../cloud/pinnedRuntime.ts";
import * as ProcessRunner from "../processRunner.ts";
import { ReleaseChannelCredentials } from "../releaseUpdate/ReleaseChannelCredentials.ts";
import { ReleaseChannelUnauthenticatedError } from "../releaseUpdate/ReleaseUpdateErrors.ts";
import * as UpdateChannel from "./updateChannel.ts";
import {
  backgroundServiceRunningMessage,
  repointLauncher,
  resolveLauncherPath,
  runUpdate,
  updateCommand,
} from "./update.ts";

const current = packageJson.version;
const next = "9.9.9";
const api = "https://api.example.test";
const repository = "ntpo-test/releases";
const archiveName = releaseArchiveAssetName(next, "linux-x64");
const archiveBytes = new TextEncoder().encode("runtime archive bytes");

const sha256Hex = (bytes: Uint8Array) =>
  Effect.promise(() => crypto.subtle.digest("SHA-256", Uint8Array.from(bytes))).pipe(
    Effect.map((digest) =>
      Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(""),
    ),
  );

const signedIn = ReleaseChannelCredentials.of({
  token: () => Effect.succeed(Redacted.make("test-token")),
});

const noService: BootService.BootService["Service"] = {
  install: () => Effect.die("update never installs the service here"),
  restart: Effect.die("update never restarts the service here"),
  withStopped: (operation) => operation,
  uninstall: Effect.die("update never uninstalls the service here"),
  status: Effect.succeed<BootService.BootServiceStatus>({
    supported: true,
    installed: false,
    current: false,
    unitPath: "",
    logPath: "",
  }),
};

interface ChannelReply {
  readonly releasesStatus?: number;
  readonly releases?: unknown;
  readonly checksums?: string;
  readonly archiveBody?: Uint8Array;
  readonly archiveStatus?: number;
  readonly beforeArchive?: Effect.Effect<void>;
}

const releaseList = (assets: ReadonlyArray<string>, version = next) => [
  {
    tag_name: `v${version}`,
    draft: false,
    published_at: "2026-10-01T00:00:00Z",
    assets: assets.map((name, index) => ({
      name,
      url: `${api}/repos/${repository}/releases/assets/${index + 1}`,
    })),
  },
];

const channelClient = (reply: ChannelReply, requests: Array<string>) =>
  HttpClient.make((request) =>
    Effect.gen(function* () {
      requests.push(request.url);
      const send = (response: Response) => HttpClientResponse.fromWeb(request, response);
      if (request.url.includes("/releases?")) {
        return send(
          new Response(
            JSON.stringify(reply.releases ?? releaseList([archiveName, RELEASE_CHECKSUMS_ASSET])),
            { status: reply.releasesStatus ?? 200 },
          ),
        );
      }
      if (new URL(request.url).pathname.endsWith("/assets/2")) {
        return send(new Response(reply.checksums ?? ""));
      }
      if (reply.beforeArchive !== undefined) yield* reply.beforeArchive;
      return send(
        new Response(reply.archiveBody ?? archiveBytes, { status: reply.archiveStatus ?? 200 }),
      );
    }),
  );

const unpackOutput = (code: number): ProcessRunner.ProcessRunOutput => ({
  stdout: "",
  stderr: "",
  code: ChildProcessSpawner.ExitCode(code),
  timedOut: false,
  stdoutTruncated: false,
  stderrTruncated: false,
  stdoutInvalidUtf8: false,
  stderrInvalidUtf8: false,
});

const extractingRunner = (input: {
  readonly fs: FileSystem.FileSystem;
  readonly path: Path.Path;
  readonly code?: number;
  readonly withoutExecutable?: boolean;
}) =>
  ProcessRunner.ProcessRunner.of({
    run: (run) =>
      Effect.gen(function* () {
        const destination = run.args[run.args.indexOf("-C") + 1];
        if (destination === undefined) return yield* Effect.die("missing destination");
        if (input.withoutExecutable !== true) {
          const entry = pinnedRuntimePaths(input.path, "/", next, "linux").entryPath;
          yield* input.fs
            .writeFileString(
              input.path.join(destination, input.path.basename(entry)),
              "#!/bin/sh\n",
            )
            .pipe(Effect.orDie);
        }
        return unpackOutput(input.code ?? 0);
      }),
  });

const environmentWithRepository = {
  [NTPO_RELEASE_REPOSITORY_ENV]: repository,
  GH_TOKEN: "test-token",
};

const unusedRunner = ProcessRunner.ProcessRunner.of({ run: () => Effect.die("unexpected run") });

const updateLayer = (input: {
  readonly client: HttpClient.HttpClient;
  readonly runner?: ProcessRunner.ProcessRunner["Service"];
  readonly environment?: Readonly<Record<string, string | undefined>>;
  readonly status?: BootService.BootService["Service"];
  readonly credentials?: ReleaseChannelCredentials["Service"];
}) => {
  const runner = input.runner ?? unusedRunner;
  return Layer.mergeAll(
    UpdateChannel.testChannelLayer({
      client: input.client,
      runner,
      credentials: input.credentials ?? signedIn,
      apiBaseUrl: api,
      platform: "linux",
      arch: "x64",
      environment: input.environment ?? environmentWithRepository,
    }),
    Layer.succeed(BootService.BootService, input.status ?? noService),
    Layer.succeed(HostProcess.IsExecutable, false),
    Layer.succeed(ProcessRunner.ProcessRunner, runner),
  );
};

const updateInput = (baseDir: string, path: Path.Path) => ({
  baseDir,
  logsDir: baseDir,
  databasePath: path.resolve(baseDir, "userdata", "statev2.sqlite"),
  serverRuntimeStatePath: path.resolve(baseDir, "server-runtime.json"),
});

it("reports the running service version accurately while a restart is pending", () => {
  assert.equal(
    backgroundServiceRunningMessage("2.0.0", true, "2.0.0"),
    "  Background service still running the version before 2.0.0. Run `ntpo service restart` when you are ready to switch it to 2.0.0.",
  );
  assert.include(backgroundServiceRunningMessage("1.0.0", false, "2.0.0"), "still running 1.0.0.");
  assert.include(
    backgroundServiceRunningMessage(undefined, true, "2.0.0"),
    "still running an unknown version.",
  );
});

it.layer(NodeServices.layer)("ntpo update launcher", (it) => {
  it.effect("repoints a symlink that lives in a runtime versions tree", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-update-" });
      const oldExe = path.join(root, "runtime/ntpo/versions/1.0.0/ntpo");
      const newExe = path.join(root, "runtime/ntpo/versions/2.0.0/ntpo");
      const launcher = path.join(root, "bin/ntpo");
      for (const file of [oldExe, newExe]) {
        yield* fs.makeDirectory(path.dirname(file), { recursive: true });
        yield* fs.writeFileString(file, "");
      }
      yield* fs.makeDirectory(path.dirname(launcher), { recursive: true });
      yield* fs.symlink(oldExe, launcher);

      const repointed = yield* repointLauncher({
        launchedAs: launcher,
        baseDir: root,
        targetEntryPath: newExe,
      });

      assert.deepStrictEqual(Option.getOrUndefined(repointed), launcher);
      assert.equal(yield* fs.readLink(launcher), newExe);
      assert.include(yield* fs.readFileString(path.join(root, "runtime", "launchers")), launcher);
    }).pipe(Effect.scoped, Effect.provideService(HostProcess.Platform, "linux")),
  );

  it.effect("does not repoint a launcher when its record cannot be written", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-update-" });
      const oldExe = path.join(root, "runtime/ntpo/versions/1/ntpo");
      const newExe = path.join(root, "runtime/ntpo/versions/2/ntpo");
      const launcher = path.join(root, "bin/ntpo");
      yield* fs.makeDirectory(path.dirname(oldExe), { recursive: true });
      yield* fs.makeDirectory(path.dirname(launcher), { recursive: true });
      yield* fs.makeDirectory(path.join(root, "runtime/launchers"));
      yield* fs.symlink(oldExe, launcher);
      const error = yield* repointLauncher({
        launchedAs: launcher,
        baseDir: root,
        targetEntryPath: newExe,
      }).pipe(Effect.flip);
      assert.equal(error.reason, `Could not record the ntpo launcher at ${launcher}.`);
      assert.equal(yield* fs.readLink(launcher), oldExe);
    }).pipe(Effect.scoped, Effect.provideService(HostProcess.Platform, "linux")),
  );

  it.effect("leaves a plain copy or a foreign symlink alone", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-update-" });
      const newExe = path.join(root, "runtime/ntpo/versions/2.0.0/ntpo");
      const copy = path.join(root, "copy/ntpo");
      const foreign = path.join(root, "foreign/ntpo");
      const elsewhere = path.join(root, "elsewhere/ntpo");
      const otherHome = path.join(root, "other/runtime/ntpo/versions/1.0.0/ntpo");
      const otherLauncher = path.join(root, "other/bin/ntpo");
      for (const file of [newExe, copy, elsewhere, otherHome]) {
        yield* fs.makeDirectory(path.dirname(file), { recursive: true });
        yield* fs.writeFileString(file, "");
      }
      yield* fs.makeDirectory(path.dirname(foreign), { recursive: true });
      yield* fs.symlink(elsewhere, foreign);
      yield* fs.makeDirectory(path.dirname(otherLauncher), { recursive: true });
      yield* fs.symlink(otherHome, otherLauncher);

      for (const launchedAs of [copy, foreign, otherLauncher, undefined]) {
        const repointed = yield* repointLauncher({
          launchedAs,
          baseDir: root,
          targetEntryPath: newExe,
        });
        assert.equal(repointed._tag, "None", launchedAs ?? "undefined");
      }
      assert.equal(yield* fs.readLink(foreign), elsewhere);
      assert.equal(yield* fs.readLink(otherLauncher), otherHome);
    }).pipe(Effect.scoped, Effect.provideService(HostProcess.Platform, "linux")),
  );

  it.effect("finds the launcher a bare command name resolved to on PATH", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const delimiter = (yield* HostProcess.Platform) === "win32" ? ";" : ":";
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-update-" });
      const launcher = path.join(root, "bin/ntpo");
      yield* fs.makeDirectory(path.dirname(launcher), { recursive: true });
      yield* fs.writeFileString(launcher, "", { mode: 0o755 });

      const bare = yield* resolveLauncherPath.pipe(
        Effect.provideService(HostProcess.InvokedAs, "ntpo"),
        Effect.provideService(HostProcess.Environment, {
          PATH: [path.join(root, "missing"), path.join(root, "bin")].join(delimiter),
        }),
        Effect.provideService(HostProcess.WorkingDirectory, root),
      );
      const relative = yield* resolveLauncherPath.pipe(
        Effect.provideService(HostProcess.InvokedAs, "./bin/ntpo"),
        Effect.provideService(HostProcess.Environment, { PATH: "" }),
        Effect.provideService(HostProcess.WorkingDirectory, root),
      );
      const absent = yield* resolveLauncherPath.pipe(
        Effect.provideService(HostProcess.InvokedAs, "ntpo"),
        Effect.provideService(HostProcess.Environment, { PATH: path.join(root, "missing") }),
        Effect.provideService(HostProcess.WorkingDirectory, root),
      );

      assert.equal(bare, launcher);
      assert.equal(relative, launcher);
      assert.equal(absent, undefined);
    }).pipe(Effect.scoped),
  );

  it.effect("resolves an empty POSIX PATH entry from the working directory", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped();
      const launcher = path.join(root, "ntpo");
      yield* fs.writeFileString(launcher, "", { mode: 0o755 });
      const lookup = (value: string, platform: NodeJS.Platform) =>
        resolveLauncherPath.pipe(
          Effect.provideService(HostProcess.InvokedAs, "ntpo"),
          Effect.provideService(HostProcess.Environment, { PATH: value }),
          Effect.provideService(HostProcess.WorkingDirectory, root),
          Effect.provideService(HostProcess.Platform, platform),
        );
      assert.equal(yield* lookup(":/missing", "linux"), launcher);
      assert.equal(yield* lookup("/missing:", "linux"), launcher);
      assert.isUndefined(yield* lookup("", "linux"));
      assert.isUndefined(yield* lookup(";/missing", "win32"));
    }).pipe(Effect.scoped),
  );
});

it.layer(NodeServices.layer)("ntpo manual update with background updates disabled", (it) => {
  it.effect("reaches the channel adapter while background release updates are disabled", () =>
    Effect.gen(function* () {
      assert.isFalse(isNtpoFeatureEnabled("releaseUpdates"));
      const fs = yield* FileSystem.FileSystem;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-update-" });
      const requests: Array<string> = [];
      const result = yield* runUpdate({
        ...updateInput(baseDir, yield* Path.Path),
        channel: undefined,
        requestedVersion: next,
        allowDowngrade: false,
        assumeYes: true,
      }).pipe(
        Effect.result,
        Effect.provide(updateLayer({ client: channelClient({ releasesStatus: 404 }, requests) })),
      );
      assert.isTrue(Result.isFailure(result));
      if (Result.isFailure(result))
        assert.equal(
          result.failure.message,
          `The release repository ${repository} does not exist or this account has no access to it. The installed version is unchanged.`,
        );
      assert.equal(requests.length, 1);
    }).pipe(Effect.scoped),
  );
});

it.effect("help describes manual staging and leaves running servers alone", () =>
  Effect.gen(function* () {
    const help = yield* Command.runWith(updateCommand, { version: "0.0.0" })(["--help"]).pipe(
      Effect.andThen(TestConsole.logLines),
      Effect.map((lines) => lines.join("\n")),
    );
    assert.include(help, "stage it without restarting running servers");
    assert.include(help, "Running servers are not restarted");
    assert.include(help, "Skip confirmation for preview builds.");
    assert.notInclude(help, "Not available in ntpo");
  }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NetService.layer, TestConsole.layer))),
);

it.layer(NodeServices.layer)("ntpo update with release updates enabled", (it) => {
  const update = Effect.fn("test.update")(function* (input: {
    readonly baseDir: string;
    readonly requestedVersion: string | undefined;
    readonly layer: ReturnType<typeof updateLayer>;
    readonly allowDowngrade?: boolean;
  }) {
    return yield* runUpdate({
      ...updateInput(input.baseDir, yield* Path.Path),
      channel: "stable",
      requestedVersion: input.requestedVersion,
      allowDowngrade: input.allowDowngrade ?? false,
      assumeYes: true,
    }).pipe(
      Effect.result,
      Effect.provide(input.layer),
      Effect.flatMap((result) =>
        Effect.gen(function* () {
          if (Result.isFailure(result)) {
            assert.equal(result.failure._tag, "CliUpdateError");
            assert.deepEqual(yield* TestConsole.logLines, []);
            assert.deepEqual(yield* TestConsole.errorLines, []);
            assert.notMatch(result.failure.message, /\n|^\s+at |file:\/\/|\.ts:\d+:\d+/m);
          }
          return { result };
        }),
      ),
      Effect.provide(Layer.fresh(TestConsole.layer)),
    );
  });

  const runningRuntime = Effect.fn("test.fixture")(function* (baseDir: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const running = pinnedRuntimePaths(path, baseDir, current, "linux");
    yield* fs.makeDirectory(running.versionDir, { recursive: true });
    yield* fs.writeFileString(running.entryPath, "running runtime\n");
    yield* fs.writeFileString(running.sentinelPath, `${current}\n`);
    return running;
  });

  const validChecksums = Effect.fn("test.fixture")(() =>
    sha256Hex(archiveBytes).pipe(Effect.map((hex) => `${hex}  ${archiveName}\n`)),
  );

  const stagingLeftEmpty = Effect.fn("test.fixture")(function* (baseDir: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const staging = releaseUpdatePaths(path, baseDir).staging;
    return yield* fs.readDirectory(staging).pipe(Effect.orElseSucceed(() => [] as const));
  });

  it.effect.each([false, true])("non-TTY preview staging follows --yes=%s", (assumeYes) =>
    Effect.gen(function* () {
      const tty = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
      using _tty = {
        [Symbol.dispose]() {
          if (tty) Object.defineProperty(process.stdin, "isTTY", tty);
          else Reflect.deleteProperty(process.stdin, "isTTY");
        },
      };
      Object.defineProperty(process.stdin, "isTTY", { configurable: true, value: false });
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const baseDir = yield* fs.makeTempDirectoryScoped();
      const preview = `${next}-preview.20261001.1`;
      const archive = releaseArchiveAssetName(preview, "linux-x64");
      const requests: Array<string> = [];
      const result = yield* runUpdate({
        ...updateInput(baseDir, path),
        channel: "preview",
        requestedVersion: preview,
        allowDowngrade: true,
        assumeYes,
      }).pipe(
        Effect.result,
        Effect.tap(() =>
          Effect.map(TestConsole.errorLines, (lines) =>
            assert.match(lines.join("\n"), /is a preview build\.[\s\S]*--allow-downgrade/),
          ),
        ),
        Effect.provide(
          Layer.mergeAll(
            updateLayer({
              client: channelClient(
                {
                  releases: releaseList([archive, RELEASE_CHECKSUMS_ASSET], preview),
                  checksums: `${yield* sha256Hex(archiveBytes)}  ${archive}\n`,
                },
                requests,
              ),
              runner: extractingRunner({ fs, path }),
            }),
            Layer.fresh(TestConsole.layer),
          ),
        ),
      );
      assert.equal(Result.isSuccess(result), assumeYes);
      if (Result.isFailure(result))
        assert.equal(
          result.failure.message,
          "Refusing to install a preview build without confirmation. Run this from a terminal to confirm, or pass --channel preview from an interactive shell.",
        );
      const runtime = pinnedRuntimePaths(path, baseDir, preview, "linux");
      assert.equal(yield* fs.exists(runtime.entryPath), assumeYes);
      assert.equal(requests.length, assumeYes ? 3 : 1);
    }).pipe(Effect.scoped),
  );

  it.effect("rejects an inexact version as not an exact ntpo version", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-update-" });
      const requests: Array<string> = [];
      const { result } = yield* update({
        baseDir,
        requestedVersion: "latest",
        layer: updateLayer({ client: channelClient({}, requests) }),
      });
      assert.isTrue(Result.isFailure(result));
      if (Result.isFailure(result))
        assert.equal(result.failure.message, "'latest' is not an exact ntpo version.");
      assert.deepEqual(requests, []);
    }).pipe(Effect.scoped),
  );

  it.effect("reports ntpo as already on the running version", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-update-" });
      const requests: Array<string> = [];
      const { result } = yield* update({
        baseDir,
        requestedVersion: current,
        layer: updateLayer({
          client: channelClient(
            {
              releases: releaseList(
                [releaseArchiveAssetName(current, "linux-x64"), RELEASE_CHECKSUMS_ASSET],
                current,
              ),
            },
            requests,
          ),
        }),
      });
      assert.isTrue(Result.isSuccess(result));
      assert.equal(requests.length, 1);
    }).pipe(Effect.scoped),
  );

  it.effect.each([
    {
      name: "names the release repository when no release is published",
      reply: { releases: [{ ...releaseList([])[0], tag_name: "v9.9.9-preview.20261001.1" }] },
      requestedVersion: undefined,
      allowDowngrade: false,
      expected: `The release repository ${repository} has no stable release. The installed version is unchanged.`,
    },
    {
      name: "says the repository is missing when the release list answers 404",
      reply: { releasesStatus: 404 },
      requestedVersion: next,
      allowDowngrade: true,
      expected: `The release repository ${repository} does not exist or this account has no access to it. The installed version is unchanged.`,
    },
    {
      name: "names the ntpo build whose release archive was never published",
      reply: { releases: releaseList([RELEASE_CHECKSUMS_ASSET]) },
      requestedVersion: next,
      allowDowngrade: true,
      expected: `Release ${next} has no runtime archive for linux-x64. The installed version is unchanged.`,
    },
  ])("$name", ({ reply, requestedVersion, allowDowngrade, expected }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-update-" });
      const requests: Array<string> = [];
      const { result } = yield* update({
        baseDir,
        requestedVersion,
        allowDowngrade,
        layer: updateLayer({ client: channelClient(reply, requests) }),
      });
      assert.isTrue(Result.isFailure(result));
      if (Result.isFailure(result)) assert.equal(result.failure.message, expected);
      assert.equal(requests.length, 1);
      assert.isFalse(yield* fs.exists(pinnedRuntimePaths(path, baseDir, next, "linux").versionDir));
    }).pipe(Effect.scoped),
  );

  it.effect("refuses an empty release repository before any request", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-update-" });
      const requests: Array<string> = [];
      const { result } = yield* update({
        baseDir,
        requestedVersion: next,
        layer: updateLayer({
          client: channelClient({}, requests),
          environment: { [NTPO_RELEASE_REPOSITORY_ENV]: " " },
        }),
      });
      assert.isTrue(Result.isFailure(result));
      if (Result.isFailure(result))
        assert.equal(
          result.failure.message,
          `No update channel is configured: ${NTPO_RELEASE_REPOSITORY_ENV} is empty. Unset it to use the default release repository, or set it to owner/name. The installed version is unchanged.`,
        );
      assert.deepEqual(requests, []);
    }).pipe(Effect.scoped),
  );

  it.effect("says the account is not signed in when no credential is available", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-update-" });
      const requests: Array<string> = [];
      const { result } = yield* update({
        baseDir,
        requestedVersion: next,
        layer: updateLayer({
          client: channelClient({}, requests),
          environment: { [NTPO_RELEASE_REPOSITORY_ENV]: repository },
          credentials: ReleaseChannelCredentials.of({
            token: (host) => Effect.fail(new ReleaseChannelUnauthenticatedError({ host })),
          }),
        }),
      });
      assert.isTrue(Result.isFailure(result));
      if (Result.isFailure(result))
        assert.equal(
          result.failure.message,
          "Not signed in to api.example.test for the update channel. Set GH_TOKEN or run `gh auth login`, then retry. The installed version is unchanged.",
        );
      assert.deepEqual(requests, []);
    }).pipe(Effect.scoped),
  );

  it.effect("says an archive is missing when no SHA256SUMS entry covers it", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-update-" });
      const requests: Array<string> = [];
      const { result } = yield* update({
        baseDir,
        requestedVersion: next,
        allowDowngrade: true,
        layer: updateLayer({
          client: channelClient({ checksums: `${"0".repeat(64)}  other-archive\n` }, requests),
          runner: extractingRunner({ fs, path }),
        }),
      });
      assert.isTrue(Result.isFailure(result));
      if (Result.isFailure(result))
        assert.equal(
          result.failure.message,
          `Release ${next} has no SHA256SUMS entry for ${archiveName}, so it was not installed. The installed version is unchanged.`,
        );
      assert.isFalse(yield* fs.exists(pinnedRuntimePaths(path, baseDir, next, "linux").versionDir));
      assert.deepEqual(yield* stagingLeftEmpty(baseDir), []);
    }).pipe(Effect.scoped),
  );

  const expectCliFailure = Effect.fn("test.runCli")(
    function* (args: ReadonlyArray<string>, sentence: string) {
      const exit = yield* runCliWithArgs(args).pipe(Effect.scoped, Effect.exit);
      const exitCodes: Array<number> = [];
      Runtime.defaultTeardown(exit, (code) => exitCodes.push(code));
      assert.deepEqual(exitCodes, [1]);
      assert.deepEqual(yield* TestConsole.logLines, []);
      assert.deepEqual(yield* TestConsole.errorLines, []);
      const cause = exit._tag === "Failure" ? Cause.squash(exit.cause) : undefined;
      const stderr = (yield* CliOutput.Formatter).formatError(new CliError.UserError({ cause }));
      assert.equal(stderr, `\nERROR\n  ${sentence}`);
    },
    Effect.provide(Layer.fresh(TestConsole.layer)),
  );

  it.effect("real CLI dispatch rejects a mismatched archive only through the test channel", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-update-" });
      const running = yield* runningRuntime(baseDir);
      const requests: Array<string> = [];
      const channel = updateLayer({
        client: channelClient({ checksums: `${"0".repeat(64)}  ${archiveName}\n` }, requests),
      });
      const args = ["update", next, "--base-dir", baseDir, "--yes"];
      assert.isUndefined(yield* UpdateChannel.TestCommandChannelLayer);
      yield* expectCliFailure(
        args,
        `No update channel is configured: ${NTPO_RELEASE_REPOSITORY_ENV} is empty. Unset it to use the default release repository, or set it to owner/name. The installed version is unchanged.`,
      );
      yield* expectCliFailure(
        args,
        `The downloaded ${archiveName} does not match its SHA256SUMS entry, so release ${next} was rejected. The installed version is unchanged.`,
      ).pipe(Effect.provideService(UpdateChannel.TestCommandChannelLayer, channel));
      assert.equal(yield* fs.readFileString(running.entryPath), "running runtime\n");
      assert.equal(yield* fs.readFileString(running.sentinelPath), `${current}\n`);
      assert.deepEqual(yield* fs.readDirectory(pinnedRuntimeVersionsDir(path, baseDir)), [current]);
      const paths = releaseUpdatePaths(path, baseDir);
      assert.deepEqual(yield* fs.readDirectory(paths.root), ["staging"]);
      assert.deepEqual(yield* stagingLeftEmpty(baseDir), []);
      assert.equal(requests.length, 3);
    }).pipe(
      Effect.scoped,
      Effect.provide(Layer.mergeAll(NetService.layer, NodeCrypto.layer)),
      Effect.provideService(HostProcess.Environment, { [NTPO_RELEASE_REPOSITORY_ENV]: " " }),
    ),
  );

  it.effect.each([
    { name: "archive cannot be unpacked", options: { code: 1 } },
    { name: "archive holds no executable", options: { withoutExecutable: true } },
  ])("keeps the old runtime when the $name", ({ options }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-update-" });
      const running = yield* runningRuntime(baseDir);
      const requests: Array<string> = [];
      const { result } = yield* update({
        baseDir,
        requestedVersion: next,
        allowDowngrade: true,
        layer: updateLayer({
          client: channelClient({ checksums: yield* validChecksums() }, requests),
          runner: extractingRunner({ fs, path, ...options }),
        }),
      });
      assert.isTrue(Result.isFailure(result));
      if (Result.isFailure(result))
        assert.equal(
          result.failure.message,
          `Could not unpack release ${next}. The installed version is unchanged.`,
        );
      assert.equal(yield* fs.readFileString(running.entryPath), "running runtime\n");
      assert.isFalse(yield* fs.exists(pinnedRuntimePaths(path, baseDir, next, "linux").versionDir));
      assert.deepEqual(yield* stagingLeftEmpty(baseDir), []);
    }).pipe(Effect.scoped),
  );

  it.effect("keeps the old runtime when the archive download fails", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-update-" });
      const running = yield* runningRuntime(baseDir);
      const requests: Array<string> = [];
      const { result } = yield* update({
        baseDir,
        requestedVersion: next,
        allowDowngrade: true,
        layer: updateLayer({
          client: channelClient(
            { checksums: yield* validChecksums(), archiveStatus: 500 },
            requests,
          ),
          runner: extractingRunner({ fs, path }),
        }),
      });
      assert.isTrue(Result.isFailure(result));
      if (Result.isFailure(result))
        assert.match(
          result.failure.message,
          new RegExp(`Could not download the release archive from ${new URL(api).host}`),
        );
      assert.equal(yield* fs.readFileString(running.entryPath), "running runtime\n");
      assert.isFalse(yield* fs.exists(pinnedRuntimePaths(path, baseDir, next, "linux").versionDir));
      assert.deepEqual(yield* stagingLeftEmpty(baseDir), []);
    }).pipe(Effect.scoped),
  );

  it.effect("refuses a release asset that points outside the channel before downloading", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-update-" });
      const requests: Array<string> = [];
      const { result } = yield* update({
        baseDir,
        requestedVersion: next,
        allowDowngrade: true,
        layer: updateLayer({
          client: channelClient(
            {
              releases: [
                {
                  tag_name: `v${next}`,
                  draft: false,
                  assets: [
                    { name: archiveName, url: `https://mirror.example.test/${archiveName}` },
                    {
                      name: RELEASE_CHECKSUMS_ASSET,
                      url: `${api}/repos/${repository}/releases/assets/2`,
                    },
                  ],
                },
              ],
            },
            requests,
          ),
        }),
      });
      assert.isTrue(Result.isFailure(result));
      if (Result.isFailure(result))
        assert.equal(
          result.failure.message,
          `Release asset ${archiveName} points outside the update channel (mirror.example.test), so it was not downloaded. The installed version is unchanged.`,
        );
      assert.deepEqual(requests, [`${api}/repos/${repository}/releases?per_page=100`]);
    }).pipe(Effect.scoped),
  );

  it.effect("installs a checksum-verified archive once and reuses it", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-update-" });
      const requests: Array<string> = [];
      const layer = updateLayer({
        client: channelClient({ checksums: yield* validChecksums() }, requests),
        runner: extractingRunner({ fs, path }),
      });
      const first = yield* update({ baseDir, requestedVersion: next, layer });
      assert.isTrue(Result.isSuccess(first.result), String(first.result));
      const installed = pinnedRuntimePaths(path, baseDir, next, "linux");
      assert.isTrue(yield* fs.exists(installed.entryPath));
      assert.equal(yield* fs.readFileString(installed.sentinelPath), `${next}\n`);
      const afterFirst = requests.filter((url) => url.includes("/assets/")).length;
      const second = yield* update({ baseDir, requestedVersion: next, layer });
      assert.isTrue(Result.isSuccess(second.result));
      assert.equal(
        requests.filter((url) => url.includes("/assets/")).length,
        afterFirst,
        "the verified runtime is not downloaded twice",
      );
      assert.deepEqual(yield* stagingLeftEmpty(baseDir), []);
    }).pipe(Effect.scoped),
  );

  it.effect("rejects a parallel update while the first holds the install lock", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-update-" });
      const archiveStarted = yield* Deferred.make<void>();
      const releaseArchive = yield* Deferred.make<void>();
      const requests: Array<string> = [];
      const client = channelClient(
        {
          checksums: yield* validChecksums(),
          beforeArchive: Deferred.succeed(archiveStarted, undefined).pipe(
            Effect.andThen(Deferred.await(releaseArchive)),
          ),
        },
        requests,
      );
      const layer = updateLayer({ client, runner: extractingRunner({ fs, path }) });
      const first = yield* Effect.forkScoped(update({ baseDir, requestedVersion: next, layer }));
      yield* Deferred.await(archiveStarted);
      const second = yield* update({ baseDir, requestedVersion: next, layer });
      assert.isTrue(Result.isFailure(second.result));
      if (Result.isFailure(second.result))
        assert.include(second.result.failure.message, "Another update is already running");
      yield* Deferred.succeed(releaseArchive, undefined);
      assert.isTrue(Result.isSuccess((yield* Fiber.join(first)).result));
      assert.equal(requests.filter((url) => url.endsWith("/assets/1")).length, 1);
    }).pipe(Effect.scoped),
  );

  it.effect("falls back to the default release repository when the environment sets none", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-update-" });
      const requests: Array<string> = [];
      const { result } = yield* update({
        baseDir,
        requestedVersion: next,
        allowDowngrade: true,
        layer: updateLayer({
          client: channelClient({ releasesStatus: 404 }, requests),
          environment: { GH_TOKEN: "test-token" },
        }),
      });
      assert.isTrue(Result.isFailure(result));
      if (Result.isFailure(result)) assert.include(result.failure.message, NTPO_RELEASE_REPOSITORY);
      assert.equal(requests.length, 1);
    }).pipe(Effect.scoped),
  );
});

it.layer(NodeServices.layer)("ntpo update production credentials", (it) => {
  it.effect.each(["production-test-token", undefined])(
    "production layer uses GH_TOKEN or reports missing gh: %s",
    (token) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const baseDir = yield* fs.makeTempDirectoryScoped();
        const authorizations: Array<string | undefined> = [];
        const commands: Array<string> = [];
        const client = HttpClient.make((request) =>
          Effect.sync(() => {
            authorizations.push(request.headers.authorization);
            return HttpClientResponse.fromWeb(request, new Response("[]"));
          }),
        );
        const runner = ProcessRunner.ProcessRunner.of({
          run: (input) => {
            commands.push(input.command);
            return Effect.fail(
              new ProcessRunner.ProcessSpawnError({
                command: input.command,
                argumentCount: input.args.length,
                cause: new Error("ENOENT: gh is absent from PATH"),
              }),
            );
          },
        });
        const layer = UpdateChannel.layer.pipe(
          Layer.provide(
            Layer.mergeAll(
              Layer.succeed(HttpClient.HttpClient, client),
              Layer.succeed(ProcessRunner.ProcessRunner, runner),
              Layer.succeed(
                HostProcess.Environment,
                token === undefined ? { PATH: "" } : { GH_TOKEN: token },
              ),
            ),
          ),
        );
        const result = yield* runUpdate({
          ...updateInput(baseDir, yield* Path.Path),
          channel: "stable",
          requestedVersion: next,
          allowDowngrade: false,
          assumeYes: true,
        }).pipe(
          Effect.result,
          Effect.provide(
            Layer.mergeAll(
              layer,
              Layer.succeed(BootService.BootService, noService),
              Layer.succeed(ProcessRunner.ProcessRunner, runner),
              Layer.fresh(TestConsole.layer),
            ),
          ),
        );
        assert.isTrue(Result.isFailure(result));
        if (Result.isFailure(result))
          assert.equal(
            result.failure.message,
            token === undefined
              ? "Not signed in to github.com for the update channel. Set GH_TOKEN or run `gh auth login`, then retry. The installed version is unchanged."
              : `The release repository ${NTPO_RELEASE_REPOSITORY} has no releases yet. The installed version is unchanged.`,
          );
        assert.deepEqual(authorizations, token === undefined ? [] : [`Bearer ${token}`]);
        assert.deepEqual(commands, token === undefined ? ["gh"] : []);
      }).pipe(Effect.scoped),
  );
});

it.layer(NodeServices.layer)("ntpo update repository flags", (it) => {
  it.effect.each([
    {
      args: ["--repository", ""],
      environment: {},
      expected:
        "No update channel is configured: --repository is empty. Unset it to use the default release repository, or set it to owner/name. The installed version is unchanged.",
    },
    {
      args: ["--repository", "not a repo"],
      environment: {},
      expected:
        "--repository must name a GitHub repository as owner/name. The installed version is unchanged.",
    },
    {
      args: [],
      environment: { [NTPO_RELEASE_REPOSITORY_ENV]: "not a repo" },
      expected: `${NTPO_RELEASE_REPOSITORY_ENV} must name a GitHub repository as owner/name. The installed version is unchanged.`,
    },
  ])(
    "returns CliUpdateError for shared stderr reporting: $expected",
    ({ args, environment, expected }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const baseDir = yield* fs.makeTempDirectoryScoped();
        const run = Command.runWith(updateCommand, { version: "0.0.0" });
        const result = yield* run(["--base-dir", baseDir, "--yes", ...args]).pipe(Effect.result);
        assert.isTrue(Result.isFailure(result));
        if (Result.isFailure(result)) {
          assert.equal(result.failure._tag, "CliUpdateError");
          assert.equal(result.failure.message, expected);
        }
        assert.deepEqual(yield* TestConsole.logLines, []);
        assert.deepEqual(yield* TestConsole.errorLines, []);
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            NetService.layer,
            Layer.fresh(TestConsole.layer),
            Layer.succeed(HostProcess.Environment, environment),
          ),
        ),
      ),
  );
});
