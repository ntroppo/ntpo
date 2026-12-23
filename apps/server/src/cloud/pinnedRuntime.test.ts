import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as HostProcess from "@ntpo/shared/HostProcess";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { HttpClient, HttpClientResponse } from "effect/http";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as TestClock from "effect/testing/TestClock";
import * as ProcessRunner from "../processRunner.ts";
import {
  ensurePinnedRuntimeInstalled,
  listPinnedRuntimes,
  pinnedRuntimeCommand,
  PinnedRuntimeInstallError,
  pinnedRuntimePaths,
  prunePinnedRuntimes,
  removeUnusedPinnedRuntime,
} from "./pinnedRuntime.ts";
import { SERVICE_LAUNCHER_PROTOCOL } from "./serviceProtocol.ts";

const version = "1.2.3";
const archiveName = `ntpo-${version}-linux-x64.tar.gz`;
const archiveBytes = new TextEncoder().encode("not really a tarball");
const archiveHex = (bytes: Uint8Array) =>
  Effect.promise(() => crypto.subtle.digest("SHA-256", bytes)).pipe(
    Effect.map((digest) =>
      Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(""),
    ),
  );
const validChecksums = archiveHex(archiveBytes).pipe(
  Effect.map((hex) => `${hex}  ${archiveName}\n`),
);
const releaseHttpClient = (checksums: string, requests: string[] = []) =>
  HttpClient.make((request) => {
    requests.push(request.url);
    const body = request.url.endsWith("/SHA256SUMS") ? checksums : archiveBytes;
    return Effect.succeed(HttpClientResponse.fromWeb(request, new Response(body)));
  });
const extractingRunner = (fs: FileSystem.FileSystem, path: Path.Path, commands: string[] = []) =>
  ProcessRunner.ProcessRunner.of({
    run: (input) =>
      Effect.gen(function* () {
        commands.push(input.command);
        const targetIndex = input.args.indexOf("-C");
        const stagingDir = input.args[targetIndex + 1];
        if (input.command !== "tar" || stagingDir === undefined) {
          return yield* Effect.die(`unexpected command ${input.command}`);
        }
        yield* fs.writeFileString(path.join(stagingDir, "ntpo"), "#!/bin/sh\n").pipe(Effect.orDie);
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

it.layer(NodeServices.layer)("ensurePinnedRuntimeInstalled", (it) => {
  it.effect("installs the verified release archive as the runtime executable", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-pinned-archive-" });
      const requests: string[] = [];
      const commands: string[] = [];
      const upstream = path.join(baseDir, "runtime", "versions", version);
      yield* fs.makeDirectory(upstream, { recursive: true });
      yield* fs.writeFileString(path.join(upstream, "t3"), "upstream runtime\n");
      yield* fs.writeFileString(path.join(upstream, ".install-complete"), version);
      const paths = yield* ensurePinnedRuntimeInstalled({
        baseDir,
        version,
        fs,
        path,
        platform: "linux",
        arch: "x64",
        httpClient: releaseHttpClient(yield* validChecksums, requests),
        releaseBaseUrl: "https://releases.example/download",
        runner: extractingRunner(fs, path, commands),
        validate: (staging) =>
          fs.exists(staging.entryPath).pipe(
            Effect.flatMap((exists) => (exists ? Effect.void : Effect.die("missing runtime"))),
            Effect.orDie,
          ),
      });
      assert.equal(paths.entryPath, path.join(paths.versionDir, "ntpo"));
      assert.deepEqual(pinnedRuntimeCommand(paths), { command: paths.entryPath, args: [] });
      assert.deepEqual(requests, [
        `https://releases.example/download/v${version}/SHA256SUMS`,
        `https://releases.example/download/v${version}/${archiveName}`,
      ]);
      assert.deepEqual(commands, ["tar"]);
      assert.equal(paths.versionDir, path.join(baseDir, "runtime", "ntpo", "versions", version));
      assert.equal(yield* fs.readFileString(path.join(upstream, "t3")), "upstream runtime\n");
      assert.equal(yield* fs.readFileString(path.join(upstream, ".install-complete")), version);
      assert.equal(yield* fs.readFileString(paths.sentinelPath), `${version}\n`);
      assert.isFalse(yield* fs.exists(path.join(paths.versionDir, "ntpo-runtime-archive")));
    }),
  );

  it.effect("removes staging and leaves no final runtime when validation fails", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-pinned-runtime-test-" });
      const finalPaths = pinnedRuntimePaths(path, baseDir, version, "linux");

      yield* ensurePinnedRuntimeInstalled({
        baseDir,
        version,
        fs,
        path,
        platform: "linux",
        arch: "x64",
        httpClient: releaseHttpClient(yield* validChecksums),
        runner: extractingRunner(fs, path),
        validate: () =>
          Effect.fail(new PinnedRuntimeInstallError({ step: "validating the staged runtime" })),
      }).pipe(Effect.flip);

      assert.isFalse(yield* fs.exists(finalPaths.versionDir));
      assert.deepEqual(
        (yield* fs.readDirectory(path.dirname(finalPaths.versionDir))).filter((entry) =>
          entry.startsWith(".staging-"),
        ),
        [],
      );
    }),
  );

  it.effect("preserves a completed runtime when validation fails", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-pinned-runtime-repair-" });
      const finalPaths = pinnedRuntimePaths(path, baseDir, version, "linux");
      yield* fs.makeDirectory(path.dirname(finalPaths.entryPath), { recursive: true });
      yield* fs.writeFileString(finalPaths.entryPath, "broken\n");
      yield* fs.writeFileString(finalPaths.sentinelPath, `${version}\n`);

      let validations = 0;
      const requests: string[] = [];
      yield* ensurePinnedRuntimeInstalled({
        baseDir,
        version,
        fs,
        path,
        platform: "linux",
        arch: "x64",
        httpClient: releaseHttpClient(yield* validChecksums, requests),
        runner: extractingRunner(fs, path),
        validate: (paths) =>
          Effect.gen(function* () {
            validations += 1;
            const source = yield* fs.readFileString(paths.entryPath).pipe(Effect.orDie);
            if (source === "broken\n") {
              return yield* new PinnedRuntimeInstallError({ step: "validating the runtime" });
            }
          }),
      }).pipe(Effect.flip);

      assert.equal(validations, 1);
      assert.deepEqual(requests, []);
      assert.equal(yield* fs.readFileString(finalPaths.entryPath), "broken\n");
    }),
  );
});

it.layer(NodeServices.layer)("prunePinnedRuntimes", (it) => {
  const lsofRunner = (stdout: string) =>
    ProcessRunner.ProcessRunner.of({
      run: () =>
        Effect.succeed({
          stdout,
          stderr: "",
          code: ChildProcessSpawner.ExitCode(0),
          timedOut: false,
          stdoutTruncated: false,
          stderrTruncated: false,
          stdoutInvalidUtf8: false,
          stderrInvalidUtf8: false,
        }),
    });

  const setup = Effect.fn(function* (versions: ReadonlyArray<string>) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-pinned-prune-" });
    const versionsDir = path.join(baseDir, "runtime", "ntpo", "versions");
    const now = Duration.toMillis(Duration.days(1));
    yield* TestClock.setTime(now);
    const install = Effect.fn(function* (
      version: string,
      completed: "long ago" | "just now" | "never" = "long ago",
    ) {
      const directory = path.join(versionsDir, version);
      yield* fs.makeDirectory(directory, { recursive: true });
      yield* fs.writeFileString(path.join(directory, "ntpo"), "");
      if (completed === "never") return;
      const sentinel = path.join(directory, ".install-complete");
      yield* fs.writeFileString(sentinel, `${version}\n`);
      const at = completed === "just now" ? now : 0;
      yield* fs.utimes(sentinel, at, at);
    });
    for (const version of versions) yield* install(version);
    return { baseDir, versionsDir, install };
  });

  it.effect("retains a runtime referenced by an absolute script launcher", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { baseDir, versionsDir } = yield* setup(["1.0.0", "2.0.0", "3.0.0", "4.0.0"]);
      const bin = path.join(baseDir, "bin");
      yield* fs.makeDirectory(bin);
      yield* fs.writeFileString(
        path.join(bin, "ntpo"),
        `#!/bin/sh\nexec '${path.join(versionsDir, "1.0.0/ntpo")}' "$@"\n`,
        { mode: 0o755 },
      );
      const removed = yield* prunePinnedRuntimes({ baseDir, keep: ["4.0.0"] }).pipe(
        Effect.provideService(
          ProcessRunner.ProcessRunner,
          lsofRunner("p1\nftxt\nn/sbin/launchd\n"),
        ),
        Effect.provideService(HostProcess.Platform, "darwin"),
        Effect.provideService(HostProcess.Environment, { NTPO_INSTALL_BIN_DIR: bin }),
      );
      assert.notInclude(removed, "1.0.0");
      assert.include(removed, "2.0.0");
      assert.isTrue(yield* fs.exists(path.join(versionsDir, "1.0.0/ntpo")));
    }),
  );

  it.effect("does not prune when a recorded launcher cannot be inspected", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { baseDir, versionsDir } = yield* setup(["1.0.0", "2.0.0", "3.0.0"]);
      const bin = path.join(baseDir, "bin");
      yield* fs.makeDirectory(bin);
      const launcher = path.join(bin, "ntpo");
      yield* fs.writeFileString(
        launcher,
        `#!/bin/sh\nexec '${path.join(versionsDir, "1.0.0/ntpo")}' "$@"\n`,
      );
      yield* fs.chmod(launcher, 0);
      yield* fs.writeFileString(path.join(baseDir, "runtime/launchers"), `${launcher}\n`);
      const removed = yield* prunePinnedRuntimes({ baseDir, keep: ["3.0.0"] }).pipe(
        Effect.provideService(
          ProcessRunner.ProcessRunner,
          lsofRunner("p1\nftxt\nn/sbin/launchd\n"),
        ),
        Effect.provideService(HostProcess.Platform, "darwin"),
        Effect.provideService(HostProcess.Environment, { NTPO_INSTALL_BIN_DIR: bin }),
      );
      assert.deepEqual(removed, []);
      assert.isTrue(yield* fs.exists(path.join(versionsDir, "1.0.0/ntpo")));
      yield* fs.chmod(launcher, 0o600);
    }),
  );

  it.effect("removes only completed runtimes nothing references", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { baseDir, versionsDir, install } = yield* setup([
        "1.0.0",
        "1.1.0",
        "1.2.0",
        "1.2.5",
        "1.3.0",
        "1.3.5",
        "1.4.0",
        "1.5.0",
        "2.0.0",
        "2.1.0",
      ]);
      // A downgrade another process installed but has not pointed anything at yet.
      yield* install("0.5.0", "just now");
      yield* install("1.0.1", "never");
      yield* install(".staging-abc", "never");
      yield* install(".pruned-0.8.0");
      yield* install("other", "never");
      yield* fs.symlink(path.join(versionsDir, "other"), path.join(versionsDir, "0.9.0"));
      const binDir = path.join(baseDir, "bin");
      const customBinDir = path.join(baseDir, "custom-bin");
      yield* fs.makeDirectory(binDir);
      yield* fs.makeDirectory(customBinDir);
      // Chained: the launcher reaches its runtime through a second link.
      yield* fs.symlink(path.join(versionsDir, "1.2.0", "ntpo"), path.join(baseDir, "alias-ntpo"));
      yield* fs.symlink(path.join(baseDir, "alias-ntpo"), path.join(binDir, "ntpo"));
      yield* fs.symlink(path.join(versionsDir, "1.2.5", "ntpo"), path.join(customBinDir, "ntpo"));
      yield* fs.writeFileString(
        path.join(baseDir, "runtime", "launchers"),
        `${path.join(customBinDir, "ntpo")}\n`,
      );
      yield* fs.writeFileString(
        path.join(baseDir, "runtime", "service-state.json"),
        JSON.stringify({
          protocol: SERVICE_LAUNCHER_PROTOCOL,
          activeVersion: "1.4.0",
          update: { id: "u", fromVersion: "1.4.0", targetVersion: "1.5.0", status: "rolled-back" },
        }),
      );

      const removed = yield* prunePinnedRuntimes({
        baseDir,
        keep: ["2.0.0"],
        references: [`ExecStart=${path.join(versionsDir, "1.3.5", "ntpo")} __service-launcher`],
      }).pipe(
        Effect.provideService(
          ProcessRunner.ProcessRunner,
          lsofRunner(`p42\nftxt\nn${path.join(versionsDir, "1.3.0", "ntpo")}\n`),
        ),
        Effect.provideService(HostProcess.Platform, "darwin"),
        Effect.provideService(HostProcess.Environment, { NTPO_INSTALL_BIN_DIR: binDir }),
      );

      // 1.2.0 is the default launcher, 1.2.5 a recorded one, 1.3.0 running, 1.3.5 in the unit,
      // 1.4.0 active, 1.5.0 the rolled-back target, 2.0.0 the caller's, 0.5.0 just installed.
      // Being newer than the caller's version does not keep 2.1.0.
      assert.deepEqual(removed.toSorted(), ["0.8.0", "1.0.0", "1.1.0", "2.1.0"]);
      // The launcher found on PATH is remembered for a service that cannot see it.
      assert.equal(
        yield* fs.readFileString(path.join(baseDir, "runtime", "launchers")),
        `${path.join(customBinDir, "ntpo")}\n\n${path.join(binDir, "ntpo")}\n`,
      );
      assert.deepEqual((yield* fs.readDirectory(versionsDir)).toSorted(), [
        ".staging-abc",
        "0.5.0",
        "0.9.0",
        "1.0.1",
        "1.2.0",
        "1.2.5",
        "1.3.0",
        "1.3.5",
        "1.4.0",
        "1.5.0",
        "2.0.0",
        "other",
      ]);
    }),
  );

  it.effect("removes the runtime a committed update replaced", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { baseDir } = yield* setup(["1.0.0", "1.1.0"]);
      yield* fs.writeFileString(
        path.join(baseDir, "runtime", "service-state.json"),
        JSON.stringify({
          protocol: SERVICE_LAUNCHER_PROTOCOL,
          activeVersion: "1.1.0",
          update: { id: "u", fromVersion: "1.0.0", targetVersion: "1.1.0", status: "committed" },
        }),
      );

      const removed = yield* prunePinnedRuntimes({ baseDir, keep: ["1.1.0"] }).pipe(
        Effect.provideService(ProcessRunner.ProcessRunner, lsofRunner("p1\nftxt\nn/bin/sh\n")),
        Effect.provideService(HostProcess.Platform, "darwin"),
        Effect.provideService(HostProcess.Environment, {}),
      );
      assert.deepEqual(removed, ["1.0.0"]);
    }),
  );

  it.effect("removes a staging directory an interrupted install abandoned long ago", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { baseDir, versionsDir, install } = yield* setup(["1.0.0"]);
      yield* install(".staging-abc", "never");
      yield* fs.utimes(path.join(versionsDir, ".staging-abc"), 0, 0);

      yield* prunePinnedRuntimes({ baseDir, keep: ["1.0.0"] }).pipe(
        Effect.provideService(ProcessRunner.ProcessRunner, lsofRunner("p1\nftxt\nn/bin/sh\n")),
        Effect.provideService(HostProcess.Platform, "darwin"),
        Effect.provideService(HostProcess.Environment, {}),
      );
      assert.deepEqual(yield* fs.readDirectory(versionsDir), ["1.0.0"]);
    }),
  );

  it.effect.each([
    { name: "its directory is on PATH", onPath: true, recorded: false, linkedHome: false },
    {
      name: "an earlier prune recorded its entry as a launcher",
      onPath: false,
      recorded: true,
      linkedHome: false,
    },
    {
      name: "its real directory in a symlinked home is on PATH",
      onPath: true,
      recorded: false,
      linkedHome: true,
    },
  ])("removes a runtime only its own entry names when $name", ({ onPath, recorded, linkedHome }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { baseDir, versionsDir } = yield* setup(["1.0.0", "1.1.0"]);
      const binDir = path.join(baseDir, "bin");
      yield* fs.makeDirectory(binDir);
      yield* fs.symlink(path.join(versionsDir, "1.1.0", "ntpo"), path.join(binDir, "ntpo"));
      const ownDir = path.join(versionsDir, "1.0.0");
      if (recorded) {
        yield* fs.writeFileString(
          path.join(baseDir, "runtime", "launchers"),
          `${path.join(ownDir, "ntpo")}\n`,
        );
      }

      const home = linkedHome
        ? path.join(yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-pinned-link-" }), "home")
        : baseDir;
      if (linkedHome) yield* fs.symlink(baseDir, home);

      // The launch agent puts the running runtime's own directory on PATH.
      const removed = yield* prunePinnedRuntimes({ baseDir: home, keep: ["2.0.0"] }).pipe(
        Effect.provideService(
          ProcessRunner.ProcessRunner,
          lsofRunner("p1\nftxt\nn/sbin/launchd\n"),
        ),
        Effect.provideService(HostProcess.Platform, "darwin"),
        Effect.provideService(HostProcess.Environment, {
          NTPO_INSTALL_BIN_DIR: binDir,
          PATH: onPath ? `${ownDir}:/usr/bin:/bin` : "/usr/bin:/bin",
        }),
      );
      assert.deepEqual(removed, ["1.0.0"]);
    }),
  );

  it.effect.each([
    { name: "a launcher inside the versions directory", via: "bin" as const },
    { name: "a PATH directory linked to its version directory", via: "linked dir" as const },
    {
      name: "a PATH directory in the versions directory linked to its version directory",
      via: "linked versions dir" as const,
    },
  ])("keeps a runtime $name names", ({ via }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { baseDir, versionsDir } = yield* setup(["1.0.0", "1.1.0"]);
      let pathDirs = "/usr/bin:/bin";
      if (via === "bin") {
        // The installer accepts any bin directory, including one under the versions directory.
        const binDir = path.join(versionsDir, "bin");
        yield* fs.makeDirectory(binDir);
        yield* fs.symlink(path.join(versionsDir, "1.0.0", "ntpo"), path.join(binDir, "ntpo"));
        yield* fs.writeFileString(
          path.join(baseDir, "runtime", "launchers"),
          `${path.join(binDir, "ntpo")}\n`,
        );
      } else {
        const linkedDir = path.join(via === "linked dir" ? baseDir : versionsDir, "current");
        yield* fs.symlink(path.join(versionsDir, "1.0.0"), linkedDir);
        pathDirs = `${linkedDir}:${pathDirs}`;
      }

      const removed = yield* prunePinnedRuntimes({ baseDir, keep: ["2.0.0"] }).pipe(
        Effect.provideService(
          ProcessRunner.ProcessRunner,
          lsofRunner("p1\nftxt\nn/sbin/launchd\n"),
        ),
        Effect.provideService(HostProcess.Platform, "darwin"),
        Effect.provideService(HostProcess.Environment, { PATH: pathDirs }),
      );
      assert.deepEqual(removed, ["1.1.0"]);
    }),
  );

  it.effect("matches a Windows shim whatever its casing", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { baseDir, versionsDir } = yield* setup(["1.0.0", "1.1.0"]);
      const shim = path.join(baseDir, "ntpo.cmd");
      yield* fs.writeFileString(
        shim,
        `@echo off\r\n"${path.join(versionsDir, "1.0.0", "ntpo.exe").toUpperCase()}" %*`,
      );
      yield* fs.writeFileString(path.join(baseDir, "runtime", "launchers"), `${shim}\n`);

      const removed = yield* prunePinnedRuntimes({ baseDir, keep: ["2.0.0"] }).pipe(
        Effect.provideService(
          ProcessRunner.ProcessRunner,
          lsofRunner("C:\\Windows\\explorer.exe\n"),
        ),
        Effect.provideService(HostProcess.Platform, "win32"),
        Effect.provideService(HostProcess.Environment, {}),
      );
      assert.deepEqual(removed, ["1.1.0"]);
    }),
  );

  it.effect.each([
    { name: "the process list is unavailable", state: undefined, lsof: "" },
    { name: "the service state is unparseable", state: "{", lsof: "p1\nftxt\nn/sbin/launchd\n" },
    {
      name: "the service state cannot be read",
      state: null,
      lsof: "p1\nftxt\nn/sbin/launchd\n",
    },
  ])("keeps everything when $name", ({ state, lsof }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { baseDir, versionsDir } = yield* setup(["1.0.0"]);
      const statePath = path.join(baseDir, "runtime", "service-state.json");
      if (state === null) yield* fs.makeDirectory(statePath);
      else if (state !== undefined) yield* fs.writeFileString(statePath, state);

      const removed = yield* prunePinnedRuntimes({ baseDir, keep: ["2.0.0"] }).pipe(
        Effect.provideService(ProcessRunner.ProcessRunner, lsofRunner(lsof)),
        Effect.provideService(HostProcess.Platform, "darwin"),
        Effect.provideService(HostProcess.Environment, { NTPO_INSTALL_BIN_DIR: baseDir }),
      );
      assert.deepEqual(removed, []);
      assert.deepEqual(yield* fs.readDirectory(versionsDir), ["1.0.0"]);
    }),
  );

  it.effect.skipIf(HostProcess.Platform.defaultValue() !== "linux")(
    "keeps a runtime a process runs through a symlink",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { baseDir, versionsDir } = yield* setup(["1.0.0", "1.1.0"]);
        const entry = path.join(versionsDir, "1.0.0", "ntpo");
        // Bash runs under any name. Ubuntu 26.04's sleep is a uutils multicall binary that picks
        // the utility by its own name, so a copy named ntpo exits at once and nothing runs 1.0.0.
        // The trailing `:` keeps bash from exec-ing sleep in its place.
        yield* fs.copyFile("/bin/bash", entry);
        yield* fs.chmod(entry, 0o755);
        const link = path.join(baseDir, "ntpo");
        yield* fs.symlink(entry, link);
        // Its argv names only the link, as with `t3 serve` run from PATH. Removing the link after
        // spawning leaves the process's executable as the only reference.
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
        yield* spawner.spawn(ChildProcess.make(link, ["-c", "sleep 30; :"]));
        yield* fs.remove(link);

        const removed = yield* prunePinnedRuntimes({ baseDir, keep: ["2.0.0"] }).pipe(
          Effect.provideService(HostProcess.Platform, "linux"),
          Effect.provideService(HostProcess.Environment, { NTPO_INSTALL_BIN_DIR: baseDir }),
          Effect.provide(ProcessRunner.layer),
        );
        assert.deepEqual(removed, ["1.1.0"]);
      }),
  );

  // regression: #3277 storage cleanup deleted the runtime a stopped service starts
  it.effect.each([
    { name: "keeps the runtime a service unit names", unit: "names it", kept: "it is in use now" },
    { name: "offers a runtime when no service unit exists", unit: "absent", kept: null },
    {
      name: "decides nothing when the service unit cannot be read",
      unit: "unreadable",
      kept: "whether it is in use could not be checked",
    },
  ] as const)("storage cleanup $name", ({ unit, kept }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { baseDir, versionsDir } = yield* setup(["1.0.0"]);
      const userHome = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-pinned-user-" });
      const agentsDir = path.join(userHome, "Library", "LaunchAgents");
      yield* fs.makeDirectory(agentsDir, { recursive: true });
      const plist = path.join(agentsDir, "org.ntroppo.ntpo.service.plist");
      const program = path.join(versionsDir, "1.0.0", "ntpo");
      if (unit === "names it") {
        yield* fs.writeFileString(
          plist,
          `<plist><dict>\n<key>ProgramArguments</key>\n<array>\n<string>${program}</string>\n<string>__service-launcher</string>\n</array>\n</dict></plist>\n`,
        );
      }
      // A folder where the plist belongs cannot be read as one.
      if (unit === "unreadable") yield* fs.makeDirectory(plist);
      const onHost = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
        effect.pipe(
          Effect.provideService(
            ProcessRunner.ProcessRunner,
            lsofRunner("p1\nftxt\nn/sbin/launchd\n"),
          ),
          Effect.provideService(HostProcess.Platform, "darwin"),
          Effect.provideService(HostProcess.HomeDirectory, userHome),
          Effect.provideService(HostProcess.Environment, { NTPO_INSTALL_BIN_DIR: baseDir }),
        );

      const listed = yield* onHost(listPinnedRuntimes({ baseDir, keep: ["2.0.0"] }));
      assert.equal(listed.decided, unit !== "unreadable");
      assert.deepEqual(
        listed.runtimes.map((runtime) => [runtime.version, runtime.unused]),
        [["1.0.0", unit === "absent"]],
      );
      const removal = yield* onHost(
        removeUnusedPinnedRuntime({ baseDir, keep: ["2.0.0"], version: "1.0.0" }),
      );
      assert.equal(removal, kept);
      assert.equal(yield* fs.exists(path.join(versionsDir, "1.0.0")), kept !== null);
    }),
  );
});
