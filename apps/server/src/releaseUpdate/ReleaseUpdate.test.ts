import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Redacted from "effect/Redacted";
import { HttpClient, HttpClientResponse } from "effect/http";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as HostProcess from "@ntpo/shared/HostProcess";
import {
  NTPO_RELEASE_REPOSITORY,
  NTPO_RELEASE_REPOSITORY_ENV,
  RELEASE_CHECKSUMS_ASSET,
  releaseArchiveAssetName,
} from "@ntpo/shared/releaseAssets";

import { pinnedRuntimePaths, pinnedRuntimeVersionsDir } from "../cloud/pinnedRuntime.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as GitHubCredentials from "@ntpo/source-control-github/server/GitHubCredentials";
import * as ReleaseChannelCredentialsModule from "./ReleaseChannelCredentials.ts";
import { ReleaseChannelCredentials } from "./ReleaseChannelCredentials.ts";
import * as ReleaseUpdate from "./ReleaseUpdate.ts";
import {
  describeReleaseUpdateFailure,
  ReleaseChannelUnauthenticatedError,
} from "./ReleaseUpdateErrors.ts";
import { releaseUpdatePaths } from "./ReleaseUpdateStore.ts";

const api = "https://api.example.test";
const repository = "ntpo-test/releases";
const current = "1.0.0";
const next = "1.1.0";
const archiveName = releaseArchiveAssetName(next, "linux-x64");
const archiveBytes = new TextEncoder().encode("runtime archive bytes");
const sha256Hex = (bytes: Uint8Array) =>
  Effect.promise(() => crypto.subtle.digest("SHA-256", Uint8Array.from(bytes))).pipe(
    Effect.map((digest) =>
      Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(""),
    ),
  );

const releaseList = (repo = repository, assets = [archiveName, RELEASE_CHECKSUMS_ASSET]) => [
  {
    tag_name: `v${next}`,
    draft: false,
    assets: assets.map((name, index) => ({
      name,
      url: `${api}/repos/${repo}/releases/assets/${index + 1}`,
    })),
  },
  { tag_name: `v${current}`, draft: false, assets: [] },
];

interface ChannelOptions {
  readonly releases?: unknown;
  readonly releasesStatus?: number;
  readonly checksums?: string;
  readonly archive?: () => Effect.Effect<Response>;
}

const channelClient = (options: ChannelOptions, requests: string[]) =>
  HttpClient.make((request) =>
    Effect.gen(function* () {
      requests.push(request.url);
      const reply = (response: Response) => HttpClientResponse.fromWeb(request, response);
      if (request.url.includes("/releases?")) {
        return reply(
          new Response(JSON.stringify(options.releases ?? releaseList()), {
            status: options.releasesStatus ?? 200,
          }),
        );
      }
      if (request.url.endsWith("/assets/2")) {
        return reply(new Response(options.checksums ?? ""));
      }
      return reply(
        yield* (options.archive ?? (() => Effect.succeed(new Response(archiveBytes))))(),
      );
    }),
  );

const validChecksums = sha256Hex(archiveBytes).pipe(
  Effect.map((hex) => `${hex}  ${archiveName}\n`),
);

const unpackingRunner = (fs: FileSystem.FileSystem, path: Path.Path) =>
  ProcessRunner.ProcessRunner.of({
    run: (input) =>
      Effect.gen(function* () {
        const destination = input.args[input.args.indexOf("-C") + 1];
        if (destination === undefined) return yield* Effect.die("missing destination");
        const entry = pinnedRuntimePaths(path, "/", next, "linux").entryPath;
        yield* fs
          .writeFileString(path.join(destination, path.basename(entry)), "#!/bin/sh\n")
          .pipe(Effect.orDie);
        return {
          stdout: "",
          stderr: "",
          code: ChildProcessSpawner.ExitCode(0),
          timedOut: false,
          stdoutTruncated: false,
          stderrTruncated: false,
          stdoutInvalidUtf8: false,
          stderrInvalidUtf8: false,
        };
      }),
  });

const signedIn = ReleaseChannelCredentials.of({
  token: () => Effect.succeed(Redacted.make("test-token")),
});

const updateLayerWith = (
  client: HttpClient.HttpClient,
  fs: FileSystem.FileSystem,
  path: Path.Path,
  credentials: Layer.Layer<ReleaseChannelCredentials>,
) =>
  ReleaseUpdate.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        Layer.succeed(HttpClient.HttpClient, client),
        Layer.succeed(ProcessRunner.ProcessRunner, unpackingRunner(fs, path)),
        credentials,
        NodeServices.layer,
      ),
    ),
  );

const updateLayer = (
  client: HttpClient.HttpClient,
  fs: FileSystem.FileSystem,
  path: Path.Path,
  credentials = signedIn,
) => updateLayerWith(client, fs, path, Layer.succeed(ReleaseChannelCredentials, credentials));

const gitHubCredentialsLayer = (get: GitHubCredentials.GitHubCredentials["Service"]["get"]) =>
  ReleaseChannelCredentialsModule.layerGitHub.pipe(
    Layer.provide(
      Layer.succeed(
        GitHubCredentials.GitHubCredentials,
        GitHubCredentials.GitHubCredentials.of({ get, invalidate: () => Effect.void }),
      ),
    ),
  );

const target = (
  baseDir: string,
  channel: { readonly repository: string | undefined } = { repository },
) => ({
  baseDir,
  currentVersion: current,
  channel: { repository: channel.repository, repositoryFlag: "--repo", apiBaseUrl: api },
  userAgent: "release-update-test",
});

const installedHome = Effect.fn("test.installedHome")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "release-update-" });
  const running = pinnedRuntimePaths(path, baseDir, current, "linux");
  yield* fs.makeDirectory(running.versionDir, { recursive: true });
  yield* fs.writeFileString(running.entryPath, "running runtime\n");
  yield* fs.writeFileString(running.sentinelPath, `${current}\n`);
  return { baseDir, running };
});

const asInstalledRuntime =
  (
    executable: string,
    invokedAs = executable,
    environment: Readonly<Record<string, string | undefined>> = {},
  ) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      Effect.provideService(HostProcess.Environment, environment),
      Effect.provideService(HostProcess.IsExecutable, true),
      Effect.provideService(HostProcess.ExecutablePath, executable),
      Effect.provideService(HostProcess.InvokedAs, invokedAs),
      Effect.provideService(HostProcess.Platform, "linux"),
      Effect.provideService(HostProcess.Architecture, "x64"),
    );

const runUpdate = <A, E>(
  layer: ReturnType<typeof updateLayerWith>,
  body: (updates: ReleaseUpdate.ReleaseUpdate["Service"]) => Effect.Effect<A, E>,
) =>
  Effect.gen(function* () {
    return yield* body(yield* ReleaseUpdate.ReleaseUpdate);
  }).pipe(Effect.provide(layer));

const stagingEntries = Effect.fn("test.stagingEntries")(function* (baseDir: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* fs
    .readDirectory(releaseUpdatePaths(path, baseDir).staging)
    .pipe(Effect.orElseSucceed(() => [] as ReadonlyArray<string>));
});

it.layer(NodeServices.layer)("ReleaseUpdate", (it) => {
  it.effect("rejects an archive whose digest does not match SHA256SUMS and keeps nothing", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { baseDir, running } = yield* installedHome();
      const requests: string[] = [];
      const client = channelClient({ checksums: `${"0".repeat(64)}  ${archiveName}\n` }, requests);
      const failure = yield* runUpdate(updateLayer(client, fs, path), (updates) =>
        updates.apply(target(baseDir)).pipe(Effect.flip),
      ).pipe(asInstalledRuntime(running.entryPath));
      assert.strictEqual(failure._tag, "ReleaseChecksumMismatchError");
      assert.isFalse(yield* fs.exists(pinnedRuntimePaths(path, baseDir, next, "linux").versionDir));
      assert.deepStrictEqual(yield* stagingEntries(baseDir), []);
      const status = yield* runUpdate(updateLayer(client, fs, path), (updates) =>
        updates.status({ baseDir }),
      );
      assert.deepStrictEqual(status, { _tag: "Idle" });
    }),
  );

  it.effect("keeps the previous version when the archive download breaks off midway", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { baseDir, running } = yield* installedHome();
      const checksums = yield* validChecksums;
      const broken = channelClient(
        {
          checksums,
          archive: () =>
            Effect.succeed(
              new Response(
                new ReadableStream<Uint8Array>({
                  start(controller) {
                    controller.enqueue(archiveBytes.slice(0, 4));
                    controller.error(new Error("connection reset"));
                  },
                }),
              ),
            ),
        },
        [],
      );
      const failure = yield* runUpdate(updateLayer(broken, fs, path), (updates) =>
        updates.apply(target(baseDir)).pipe(Effect.flip),
      ).pipe(asInstalledRuntime(running.entryPath));
      assert.strictEqual(failure._tag, "ReleaseChannelRequestError");
      assert.strictEqual(yield* fs.readFileString(running.entryPath), "running runtime\n");
      assert.isFalse(yield* fs.exists(pinnedRuntimePaths(path, baseDir, next, "linux").versionDir));
      assert.isFalse(yield* fs.exists(releaseUpdatePaths(path, baseDir).lock));
      assert.deepStrictEqual(yield* stagingEntries(baseDir), []);

      const healthy = channelClient({ checksums }, []);
      const retried = yield* runUpdate(updateLayer(healthy, fs, path), (updates) =>
        updates.apply(target(baseDir)),
      ).pipe(asInstalledRuntime(running.entryPath));
      assert.deepStrictEqual(retried, {
        _tag: "Staged",
        from: current,
        to: next,
        downloaded: true,
        restart: "pending",
      });
    }),
  );

  it.effect("refuses a second update while the first one holds the lock", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { baseDir, running } = yield* installedHome();
      const started = yield* Deferred.make<void>();
      const release = yield* Deferred.make<void>();
      const client = channelClient(
        {
          checksums: yield* validChecksums,
          archive: () =>
            Deferred.succeed(started, undefined).pipe(
              Effect.andThen(Deferred.await(release)),
              Effect.as(new Response(archiveBytes)),
            ),
        },
        [],
      );
      const layer = updateLayer(client, fs, path);
      const first = yield* runUpdate(layer, (updates) => updates.apply(target(baseDir))).pipe(
        asInstalledRuntime(running.entryPath),
        Effect.forkChild,
      );
      yield* Deferred.await(started);
      const second = yield* runUpdate(layer, (updates) =>
        updates.apply(target(baseDir)).pipe(Effect.flip),
      ).pipe(asInstalledRuntime(running.entryPath));
      assert.strictEqual(second._tag, "ReleaseUpdateBusyError");
      assert.include(describeReleaseUpdateFailure(second).line, "already running");
      yield* Deferred.succeed(release, undefined);
      const result = yield* Fiber.join(first);
      assert.strictEqual(result._tag, "Staged");
    }),
  );

  it.effect("takes over a lock left behind by a process that no longer exists", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { baseDir, running } = yield* installedHome();
      const paths = releaseUpdatePaths(path, baseDir);
      yield* fs.makeDirectory(paths.root, { recursive: true });
      yield* fs.writeFileString(paths.lock, `{"pid":2147483646}\n`);
      const client = channelClient({ checksums: yield* validChecksums }, []);
      const result = yield* runUpdate(updateLayer(client, fs, path), (updates) =>
        updates.apply(target(baseDir)),
      ).pipe(asInstalledRuntime(running.entryPath));
      assert.strictEqual(result._tag, "Staged");
      assert.isFalse(yield* fs.exists(paths.lock));
    }),
  );

  it.effect(
    "re-running the same version downloads nothing and leaves the selection as it was",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { baseDir, running } = yield* installedHome();
        const requests: string[] = [];
        const client = channelClient({ checksums: yield* validChecksums }, requests);
        const layer = updateLayer(client, fs, path);
        const first = yield* runUpdate(layer, (updates) => updates.apply(target(baseDir))).pipe(
          asInstalledRuntime(running.entryPath),
        );
        const stateAfterFirst = yield* fs.readFileString(releaseUpdatePaths(path, baseDir).state);
        const second = yield* runUpdate(layer, (updates) => updates.apply(target(baseDir))).pipe(
          asInstalledRuntime(running.entryPath),
        );
        assert.strictEqual(first._tag === "Staged" && first.downloaded, true);
        assert.deepStrictEqual(second, {
          _tag: "Staged",
          from: current,
          to: next,
          downloaded: false,
          restart: "pending",
        });
        assert.strictEqual(requests.filter((url) => url.endsWith("/assets/1")).length, 1);
        assert.strictEqual(
          yield* fs.readFileString(releaseUpdatePaths(path, baseDir).state),
          stateAfterFirst,
        );
      }),
  );

  it.effect.each([
    {
      name: "an empty NTPO_RELEASE_REPOSITORY",
      repository: undefined,
      environment: { [NTPO_RELEASE_REPOSITORY_ENV]: "" },
      setting: NTPO_RELEASE_REPOSITORY_ENV,
    },
    {
      name: "an empty repository flag, even with NTPO_RELEASE_REPOSITORY set",
      repository: "  ",
      environment: { [NTPO_RELEASE_REPOSITORY_ENV]: "env-owner/env-releases" },
      setting: "--repo",
    },
  ])(
    "fails with one human line and no request for $name",
    ({ repository: flag, environment, setting }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { baseDir, running } = yield* installedHome();
        const requests: string[] = [];
        const failure = yield* runUpdate(
          updateLayer(channelClient({}, requests), fs, path),
          (updates) => updates.apply(target(baseDir, { repository: flag })).pipe(Effect.flip),
        ).pipe(asInstalledRuntime(running.entryPath, running.entryPath, environment));
        assert.strictEqual(failure._tag, "ReleaseChannelNotConfiguredError");
        const report = describeReleaseUpdateFailure(failure);
        assert.strictEqual(report.exitCode, 1);
        assert.notInclude(report.line, "\n");
        assert.notMatch(report.line, /\bat .+:\d+:\d+/);
        assert.include(report.line, `${setting} is empty`);
        assert.deepStrictEqual(requests, []);
      }),
  );

  it.effect.each([
    {
      name: "NTPO_RELEASE_REPOSITORY overrides the default",
      repository: undefined,
      environment: { [NTPO_RELEASE_REPOSITORY_ENV]: " env-owner/env-releases " },
      expected: "env-owner/env-releases",
    },
    {
      name: "an unset NTPO_RELEASE_REPOSITORY falls back to the default",
      repository: undefined,
      environment: {},
      expected: NTPO_RELEASE_REPOSITORY,
    },
    {
      name: "the repository flag beats NTPO_RELEASE_REPOSITORY",
      repository,
      environment: { [NTPO_RELEASE_REPOSITORY_ENV]: "env-owner/env-releases" },
      expected: repository,
    },
    {
      name: "the repository flag beats the default",
      repository,
      environment: {},
      expected: repository,
    },
  ])(
    "queries the release repository chosen when $name",
    ({ repository: flag, environment, expected }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { baseDir, running } = yield* installedHome();
        const requests: string[] = [];
        const client = channelClient({ releases: releaseList(expected) }, requests);
        const result = yield* runUpdate(updateLayer(client, fs, path), (updates) =>
          updates.check(target(baseDir, { repository: flag })),
        ).pipe(asInstalledRuntime(running.entryPath, running.entryPath, environment));
        assert.deepStrictEqual(result, { current, latest: next, available: true });
        assert.deepStrictEqual(requests, [`${api}/repos/${expected}/releases?per_page=100`]);
      }),
  );

  it.effect.each([
    {
      name: "no credential",
      credentials: ReleaseChannelCredentials.of({
        token: (host) => Effect.fail(new ReleaseChannelUnauthenticatedError({ host })),
      }),
      options: {},
      expected: "ReleaseChannelUnauthenticatedError",
    },
    {
      name: "a rejected token",
      credentials: signedIn,
      options: { releasesStatus: 401, releases: { message: "Bad credentials" } },
      expected: "ReleaseChannelUnauthenticatedError",
    },
    {
      name: "a missing or private repository",
      credentials: signedIn,
      options: { releasesStatus: 404, releases: { message: "Not Found" } },
      expected: "ReleaseRepositoryNotFoundError",
    },
    {
      name: "a repository without releases",
      credentials: signedIn,
      options: { releases: [] },
      expected: "ReleaseNotFoundError",
    },
    {
      name: "a release without this platform's archive",
      credentials: signedIn,
      options: { releases: releaseList(repository, [RELEASE_CHECKSUMS_ASSET]) },
      expected: "ReleaseAssetMissingError",
    },
  ])("reports $name as its own one-line failure", ({ credentials, options, expected }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { baseDir, running } = yield* installedHome();
      const failure = yield* runUpdate(
        updateLayer(channelClient(options, []), fs, path, credentials),
        (updates) => updates.check(target(baseDir)).pipe(Effect.flip),
      ).pipe(asInstalledRuntime(running.entryPath));
      assert.strictEqual(failure._tag, expected);
      const report = describeReleaseUpdateFailure(failure);
      assert.notInclude(report.line, "\n");
      assert.notInclude(report.line, "test-token");
      assert.strictEqual(report.exitCode, 1);
    }),
  );

  it.effect("refuses a source checkout before touching the channel or the home", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { baseDir } = yield* installedHome();
      const checkout = yield* fs.makeTempDirectoryScoped({ prefix: "release-checkout-" });
      yield* fs.makeDirectory(path.join(checkout, ".git"));
      yield* fs.makeDirectory(path.join(checkout, "apps", "server", "src"), { recursive: true });
      const requests: string[] = [];
      const failure = yield* runUpdate(
        updateLayer(channelClient({}, requests), fs, path),
        (updates) => updates.apply(target(baseDir)).pipe(Effect.flip),
      ).pipe(
        Effect.provideService(HostProcess.IsExecutable, false),
        Effect.provideService(HostProcess.Arguments, [
          "node",
          path.join(checkout, "apps", "server", "src", "bin.ts"),
        ]),
      );
      assert.strictEqual(failure._tag, "ReleaseSourceCheckoutRefusedError");
      assert.include(failure.message, "source checkout");
      assert.deepStrictEqual(requests, []);
      assert.isFalse(yield* fs.exists(releaseUpdatePaths(path, baseDir).root));
    }),
  );

  it.effect("keeps the restart pending until it is approved, and only then runs it once", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { baseDir, running } = yield* installedHome();
      const layer = updateLayer(channelClient({ checksums: yield* validChecksums }, []), fs, path);
      const restarts: ReleaseUpdate.ReleaseRestartPlan[] = [];
      yield* runUpdate(layer, (updates) => updates.apply(target(baseDir))).pipe(
        asInstalledRuntime(running.entryPath),
      );
      yield* runUpdate(layer, (updates) => updates.apply(target(baseDir))).pipe(
        asInstalledRuntime(running.entryPath),
      );
      const pending = yield* runUpdate(layer, (updates) => updates.status({ baseDir }));
      assert.deepStrictEqual(pending, { _tag: "RestartPending", from: current, to: next });
      assert.deepStrictEqual(restarts, []);

      const refused = yield* runUpdate(layer, (updates) =>
        updates
          .approveRestart({ baseDir, restart: () => Effect.fail("service manager unavailable") })
          .pipe(Effect.flip),
      ).pipe(asInstalledRuntime(running.entryPath));
      assert.strictEqual(refused._tag, "ReleaseRestartError");
      assert.deepStrictEqual(
        yield* runUpdate(layer, (updates) => updates.status({ baseDir })),
        pending,
      );

      const plan = yield* runUpdate(layer, (updates) =>
        updates.approveRestart({
          baseDir,
          restart: (planned) => Effect.sync(() => restarts.push(planned)),
        }),
      ).pipe(asInstalledRuntime(running.entryPath));
      assert.strictEqual(restarts.length, 1);
      assert.strictEqual(plan.to, next);
      assert.strictEqual(
        plan.entryPath,
        pinnedRuntimePaths(path, baseDir, next, "linux").entryPath,
      );
      assert.strictEqual(plan.install.kind, "runtime");
      assert.deepStrictEqual(yield* runUpdate(layer, (updates) => updates.status({ baseDir })), {
        _tag: "RestartApproved",
        from: current,
        to: next,
      });
      const again = yield* runUpdate(layer, (updates) =>
        updates
          .approveRestart({
            baseDir,
            restart: (planned) => Effect.sync(() => restarts.push(planned)),
          })
          .pipe(Effect.flip),
      ).pipe(asInstalledRuntime(running.entryPath));
      assert.strictEqual(again._tag, "ReleaseRestartNotPendingError");
      assert.strictEqual(restarts.length, 1);
    }),
  );

  it.effect("supports a launcher install and hands the launcher to the restart plan", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { baseDir, running } = yield* installedHome();
      const bin = yield* fs.makeTempDirectoryScoped({ prefix: "release-bin-" });
      const launcher = path.join(bin, "launcher");
      yield* fs.writeFileString(launcher, `#!/bin/sh\nexec '${running.entryPath}' "$@"\n`, {
        mode: 0o755,
      });
      yield* fs.chmod(launcher, 0o755);
      const layer = updateLayer(channelClient({ checksums: yield* validChecksums }, []), fs, path);
      yield* runUpdate(layer, (updates) => updates.apply(target(baseDir))).pipe(
        asInstalledRuntime(running.entryPath, launcher),
      );
      const plan = yield* runUpdate(layer, (updates) =>
        updates.approveRestart({ baseDir, restart: () => Effect.void }),
      ).pipe(asInstalledRuntime(running.entryPath, launcher));
      assert.deepStrictEqual(plan.install, {
        kind: "launcher",
        executable: running.entryPath,
        launcher,
      });
      assert.isTrue(yield* fs.exists(path.join(pinnedRuntimeVersionsDir(path, baseDir), next)));
    }),
  );
  it.effect("sends the token from the GitHub credential lookup to the private repository", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { baseDir, running } = yield* installedHome();
      const hosts: string[] = [];
      const authorizations: Array<string | undefined> = [];
      const client = HttpClient.make((request) =>
        Effect.sync(() => {
          authorizations.push(request.headers["authorization"]);
          return HttpClientResponse.fromWeb(request, new Response(JSON.stringify(releaseList())));
        }),
      );
      const credentials = gitHubCredentialsLayer((host) =>
        Effect.sync(() => {
          hosts.push(host);
          return {
            host,
            token: Redacted.make("gh-login-token"),
            source: "gh" as const,
            fingerprint: `${host}:fingerprint`,
          };
        }),
      );
      const result = yield* runUpdate(updateLayerWith(client, fs, path, credentials), (updates) =>
        updates.check(target(baseDir)),
      ).pipe(asInstalledRuntime(running.entryPath));
      assert.deepStrictEqual(result, { current, latest: next, available: true });
      assert.deepStrictEqual(hosts, ["api.example.test"]);
      assert.deepStrictEqual(authorizations, ["Bearer gh-login-token"]);
    }),
  );

  it.effect("reports a missing GitHub login as not signed in, before any request", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { baseDir, running } = yield* installedHome();
      const requests: string[] = [];
      const credentials = gitHubCredentialsLayer((host) =>
        Effect.fail(new GitHubCredentials.GitHubNotSignedInError({ host })),
      );
      const failure = yield* runUpdate(
        updateLayerWith(channelClient({}, requests), fs, path, credentials),
        (updates) => updates.apply(target(baseDir)).pipe(Effect.flip),
      ).pipe(asInstalledRuntime(running.entryPath));
      assert.strictEqual(failure._tag, "ReleaseChannelUnauthenticatedError");
      assert.notInclude(describeReleaseUpdateFailure(failure).line, "\n");
      assert.deepStrictEqual(requests, []);
    }),
  );
});
