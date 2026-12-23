// @effect-diagnostics nodeBuiltinImport:off
import * as NodeChildProcess from "node:child_process";
import * as NodePath from "node:path";
import * as HostProcess from "@ntpo/shared/HostProcess";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import { vi } from "vite-plus/test";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import { DEFAULT_SERVER_SETTINGS, ORCHESTRATION_PROTOCOL_VERSION } from "@ntpo/contracts";
import { SSH_RUNTIME_PROTOCOL_VERSION } from "@ntpo/shared/sshRuntimeProtocol";
import * as ServerConfig from "../config.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as RuntimeAdmission from "../runtimeAdmission.ts";
import { SSH_REPLACEMENT_ID_ENV } from "../serverOwnerLock.ts";
import { defaultWindowsGitBash, resolveWindowsGitBash } from "./sshRuntimeGitBash.ts";
import * as SshRuntimeAutoUpdate from "./sshRuntimeAutoUpdate.ts";

vi.mock("node:child_process", { spy: true });

const PID = 4242;
const target = "1.1.0";

const isShellCommand = (command: string) =>
  command === "/bin/sh" || NodePath.win32.basename(command).toLowerCase() === "bash.exe";

const makeHarness = Effect.fn("test.ssh_runtime_auto_update.harness")(function* (
  options: {
    readonly ownVersion?: string;
    readonly homeIsFile?: boolean;
    readonly otherBaseDir?: boolean;
    readonly platform?: NodeJS.Platform;
    /** Windows only. Undefined means Git Bash was not found. */
    readonly gitBash?: string;
  } = {},
) {
  const fs = yield* FileSystem.FileSystem;
  const home = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-ssh-auto-update-" });
  const ntpoHome = NodePath.join(home, ".ntpo");
  const baseConfig = yield* ServerConfig.ServerConfig.pipe(
    Effect.provide(
      ServerConfig.layerTest(
        process.cwd(),
        options.otherBaseDir === true ? NodePath.join(home, "other") : ntpoHome,
      ),
    ),
  );
  // This seam is test-only: production home cannot be a file while the updater activates.
  const config = options.homeIsFile
    ? { ...baseConfig, stateDir: yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-ssh-state-" }) }
    : baseConfig;
  const stateDir = NodePath.join(ntpoHome, "ssh-launch", "runtime");
  const versionDir = (version: string) =>
    NodePath.join(ntpoHome, "runtime", "ntpo", "versions", version);
  const files = new Map<string, string>([
    [NodePath.join(stateDir, "pid"), `${PID}\n`],
    [NodePath.join(stateDir, "managed"), "managed\n"],
    [NodePath.join(stateDir, "run-ntpo.sh"), "#!/bin/sh\n"],
  ]);
  const state = {
    activity: "idle" as "idle" | "busy",
    enabled: true,
    protocol: { ssh: SSH_RUNTIME_PROTOCOL_VERSION, orchestration: ORCHESTRATION_PROTOCOL_VERSION },
    installCode: 0,
    executableSha256: "exe-sha",
    preflight: undefined as Record<string, unknown> | undefined,
    markerAtLaunch: undefined as string | undefined,
    launchOutput: '{"status":"ready","remotePort":3773}\n',
    installs: [] as string[],
    installCommands: [] as string[],
    movedAside: [] as string[],
    preflights: [] as ReadonlyArray<string>[],
    launches: [] as {
      readonly shell: string;
      readonly cwd: string;
      readonly script: string;
      readonly args: ReadonlyArray<string>;
      readonly env: NodeJS.ProcessEnv;
    }[],
  };
  const launchStarted = yield* Deferred.make<void>();
  const launchGate = yield* Deferred.make<void>();
  const installStarted = yield* Deferred.make<void>();
  const installGate = yield* Deferred.make<void>();
  let holdLaunch = false;
  let holdInstall = false;
  const host = SshRuntimeAutoUpdate.SshRuntimeHost.of({
    run: (input) =>
      Effect.gen(function* () {
        if (isShellCommand(input.command)) {
          const version = /NTPO_ARCHIVE_VERSION='([^']+)'/.exec(input.stdin ?? "")?.[1] ?? "";
          state.installCommands.push(input.command);
          state.installs.push(input.stdin ?? "");
          yield* Deferred.succeed(installStarted, undefined);
          if (holdInstall) yield* Deferred.await(installGate);
          if (state.installCode !== 0) return { code: state.installCode, stdout: "", stderr: "" };
          files.set(NodePath.join(versionDir(version), ".install-complete"), `${version}\n`);
          files.set(
            NodePath.join(versionDir(version), ".install-record"),
            `${version} archive-sha exe-sha https\n`,
          );
          return { code: 0, stdout: `ntpo v${version}\n`, stderr: "" };
        }
        const version = NodePath.basename(NodePath.dirname(input.command));
        if (input.args[0] === "__ssh-helper") {
          const { ssh, orchestration } = state.protocol;
          return {
            code: 0,
            stdout: version + " " + ssh + " " + orchestration + " 0 0\n",
            stderr: "",
          };
        }
        state.preflights.push([input.command, ...input.args]);
        const preflight = state.preflight ?? { status: "ready", version, launcherProtocol: 3 };
        return { code: 0, stdout: JSON.stringify(preflight), stderr: "" };
      }),
    runDetached: (input) =>
      Effect.gen(function* () {
        state.markerAtLaunch = yield* fs
          .readFileString(NodePath.join(config.stateDir, "ssh-runtime-auto-update.json"))
          .pipe(Effect.orElseSucceed(() => undefined));
        state.launches.push(input);
        yield* Deferred.succeed(launchStarted, undefined);
        if (holdLaunch) yield* Deferred.await(launchGate);
        return { code: 0, stdout: state.launchOutput, stderr: "" };
      }),
    sha256: (file) =>
      Effect.sync(() =>
        /[/\\]ntpo(?:\.exe)?$/u.test(file)
          ? state.executableSha256
          : files.has(file)
            ? "runner-sha"
            : undefined,
      ),
    readText: (file) => Effect.sync(() => files.get(file)),
    moveAside: (dir) =>
      Effect.sync(() => {
        const aside = dir + ".aside";
        const moved = Array.from(files).filter(([file]) => file.startsWith(dir + "/"));
        for (const [file, text] of moved) {
          files.delete(file);
          files.set(aside + file.slice(dir.length), text);
        }
        state.movedAside.push(dir);
        return aside;
      }),
    remove: (dir) =>
      Effect.sync(() => {
        for (const file of Array.from(files.keys()))
          if (file.startsWith(dir + "/")) files.delete(file);
      }),
  });
  const memory = yield* ProjectionStore.ProjectionStoreV2.pipe(
    Effect.provide(ProjectionStore.layerMemory),
  );
  const admission = yield* RuntimeAdmission.RuntimeAdmission.pipe(
    Effect.provide(RuntimeAdmission.layer),
  );
  const previous = process.env[SSH_REPLACEMENT_ID_ENV];
  process.env[SSH_REPLACEMENT_ID_ENV] = "previous-replacement";
  const runtime = yield* SshRuntimeAutoUpdate.make({
    ownVersion: options.ownVersion ?? "1.0.0",
    homeDir: home,
    pid: PID,
    platform: options.platform ?? "linux",
    ...(options.platform === "win32"
      ? { resolveGitBash: () => Effect.succeed(options.gitBash) }
      : {}),
  }).pipe(
    Effect.ensuring(
      Effect.sync(() => {
        if (previous === undefined) delete process.env[SSH_REPLACEMENT_ID_ENV];
        else process.env[SSH_REPLACEMENT_ID_ENV] = previous;
      }),
    ),
    Effect.provideService(SshRuntimeAutoUpdate.SshRuntimeHost, host),
    Effect.provide(
      Layer.mock(ServerSettings.ServerSettingsService)({
        getSettings: Effect.sync(() => ({
          ...DEFAULT_SERVER_SETTINGS,
          automaticServerUpdates: state.enabled,
        })),
      }),
    ),
    Effect.provideService(ServerConfig.ServerConfig, config),
    Effect.provideService(RuntimeAdmission.RuntimeAdmission, admission),
    Effect.provideService(ProjectionStore.ProjectionStoreV2, {
      ...memory,
      getServerActivity: () => Effect.sync(() => state.activity),
    }),
  );
  if (options.homeIsFile) {
    yield* fs.remove(home, { recursive: true });
    yield* fs.writeFileString(home, "");
    yield* fs.chmod(home, 0o700);
  }
  return {
    runtime,
    state,
    files,
    stateDir,
    configStateDir: config.stateDir,
    home,
    launchStarted,
    launchGate,
    installStarted,
    installGate,
    holdLaunch: () => {
      holdLaunch = true;
    },
    holdInstall: () => {
      holdInstall = true;
    },
  };
});

it.layer(NodeServices.layer)("SSH runtime auto-update", (it) => {
  it.effect.each([{ platform: "win32" as const }, { otherBaseDir: true }])(
    "is unsupported for %o",
    (options) =>
      Effect.gen(function* () {
        const h = yield* makeHarness(options);
        expect(h.runtime.supported).toBe(false);
        expect(yield* h.runtime.owned).toBe(false);
      }),
  );

  it.effect("refuses an executable that no longer matches its verified install", () =>
    Effect.gen(function* () {
      const h = yield* makeHarness();
      h.state.executableSha256 = "tampered";
      const error = yield* h.runtime.prepare(target).pipe(Effect.flip);
      expect(error.reason).toContain("verified install");
      expect(h.state.preflights).toEqual([]);
    }),
  );

  it.effect("drops automatic refreshes while automatic updates are off", () =>
    Effect.gen(function* () {
      const h = yield* makeHarness();
      h.state.enabled = false;
      expect(yield* h.runtime.admitDrain({ targetVersion: "1.3.0", automatic: true })).toBe(false);
      expect(yield* h.runtime.admitDrain({ targetVersion: "1.3.0" })).toBe(true);
    }),
  );

  it.effect("a dev runtime leaves every client refresh alone", () =>
    Effect.gen(function* () {
      const h = yield* makeHarness({ ownVersion: "1.0.0-dev.20261001.gabc" });
      expect(yield* h.runtime.admitDrain({ targetVersion: "0.1.0", automatic: true })).toBe(true);
    }),
  );
});

it.live("the detached launcher returns the script's output through files", () =>
  Effect.gen(function* () {
    const host = yield* SshRuntimeAutoUpdate.SshRuntimeHost;
    const shell =
      (yield* HostProcess.Platform) === "win32" ? yield* defaultWindowsGitBash() : "/bin/sh";
    if (shell === undefined) throw new Error("Git Bash is required for the Windows launcher test");
    const result = yield* host.runDetached({
      shell,
      script: ['printf "%s\\n" "$1"', 'printf "%s\\n" "$NTPO_TEST_MARKER" >&2', "exit 3"].join(
        "\n",
      ),
      args: ["runtime"],
      env: { ...process.env, NTPO_TEST_MARKER: "marker" },
      cwd: process.cwd(),
    });
    expect(result).toEqual({ code: 3, stdout: "runtime\n", stderr: "marker\n" });
  }).pipe(Effect.provide(SshRuntimeAutoUpdate.layerHost)),
);

// quarantine: #612 Windows Job cleanup is exercised by the native socket cases in sshRuntimeWindowsJob.test.ts.
describe.skipIf(HostProcess.Platform.defaultValue() === "win32")(
  "POSIX process-group cleanup",
  () => {
    it.live("a missing command settles a spawn failure", () =>
      Effect.gen(function* () {
        const host = yield* SshRuntimeAutoUpdate.SshRuntimeHost;
        const result = yield* host.run({
          command: "/ntpo-nonexistent-command-for-spawn-regression",
          args: [],
          env: {},
          timeoutMs: 1000,
        });
        expect(result).toEqual({ code: null, stdout: "", stderr: "" });
      }).pipe(Effect.provide(SshRuntimeAutoUpdate.layerHost)),
    );
    it.live("an output pipe that breaks on a live command stops it before the run settles", () =>
      Effect.gen(function* () {
        const create = NodeChildProcess.spawn;
        const spawned = Promise.withResolvers<NodeChildProcess.ChildProcess>();
        using _spawn = vi.spyOn(NodeChildProcess, "spawn").mockImplementationOnce((...args) => {
          const child = Reflect.apply(
            create,
            NodeChildProcess,
            args,
          ) as NodeChildProcess.ChildProcess;
          spawned.resolve(child);
          return child;
        });
        const host = yield* SshRuntimeAutoUpdate.SshRuntimeHost;
        const running = yield* host
          .run({
            command: "/bin/sh",
            args: ["-c", 'printf "ready\\n"; sleep 600'],
            env: { PATH: process.env.PATH },
            timeoutMs: 600_000,
          })
          .pipe(Effect.forkChild);
        const child = yield* Effect.promise(() => spawned.promise);
        yield* Effect.promise(() => new Promise((resolve) => child.stdout?.once("data", resolve)));
        child.stdout?.destroy(new Error("output pipe broke"));
        const result = yield* Fiber.join(running);
        expect(result.code).toBeNull();
        expect(child.signalCode).toBe("SIGKILL");
      }).pipe(Effect.provide(SshRuntimeAutoUpdate.layerHost)),
    );
    it.live("an output pipe that breaks after a clean leader exit still fails the run", () =>
      Effect.gen(function* () {
        const create = NodeChildProcess.spawn;
        const spawned = Promise.withResolvers<NodeChildProcess.ChildProcess>();
        using _spawn = vi.spyOn(NodeChildProcess, "spawn").mockImplementationOnce((...args) => {
          const child = Reflect.apply(
            create,
            NodeChildProcess,
            args,
          ) as NodeChildProcess.ChildProcess;
          spawned.resolve(child);
          return child;
        });
        const host = yield* SshRuntimeAutoUpdate.SshRuntimeHost;
        // The background sleep keeps the output pipe open after the shell exits 0.
        const running = yield* host
          .run({
            command: "/bin/sh",
            args: ["-c", 'sleep 600 & printf "ready\\n"; exit 0'],
            env: { PATH: process.env.PATH },
            timeoutMs: 600_000,
          })
          .pipe(Effect.forkChild);
        const child = yield* Effect.promise(() => spawned.promise);
        yield* Effect.promise(() => new Promise((resolve) => child.once("exit", resolve)));
        expect(child.exitCode).toBe(0);
        child.stdout?.destroy(new Error("output pipe broke"));
        const result = yield* Fiber.join(running);
        expect(result.code).toBeNull();
      }).pipe(Effect.provide(SshRuntimeAutoUpdate.layerHost)),
    );
    it.live("a timed-out host command also stops the processes it started", () =>
      Effect.gen(function* () {
        const host = yield* SshRuntimeAutoUpdate.SshRuntimeHost;
        // The shell waits on a long download-like child; the timeout is the behavior under test.
        const result = yield* host.run({
          command: "/bin/sh",
          args: [
            "-c",
            'trap \'wait "$descendant"; exit 0\' TERM; sleep 600 & descendant=$!; printf "%s\\n" "$descendant"; wait "$descendant"',
          ],
          env: { PATH: process.env.PATH },
          timeoutMs: 200,
        });
        const descendant = Number(result.stdout.trim());
        expect(descendant).toBeGreaterThan(0);
        // The shell reaps its child before closing output, so a zombie cannot still answer signal 0.
        expect(() => process.kill(descendant, 0)).toThrow();
      }).pipe(Effect.provide(SshRuntimeAutoUpdate.layerHost)),
    );

    it.live("a host command whose shell exits first still stops what it left running", () =>
      Effect.gen(function* () {
        const host = yield* SshRuntimeAutoUpdate.SshRuntimeHost;
        const result = yield* host.run({
          command: "/bin/sh",
          args: [
            "-c",
            `/bin/sh -c 'trap "wait; exit 0" TERM; sleep 600 & printf "%s\\n" "$!"; wait' & exit 0`,
          ],
          env: { PATH: process.env.PATH },
          timeoutMs: 200,
        });
        const descendant = Number(result.stdout.trim());
        expect(descendant).toBeGreaterThan(0);
        expect(() => process.kill(descendant, 0)).toThrow();
      }).pipe(Effect.provide(SshRuntimeAutoUpdate.layerHost)),
    );
  },
);

const GIT_BASH_ENV = {
  SystemRoot: "C:\\Windows",
  ProgramFiles: "C:\\Program Files",
  ProgramW6432: "D:\\W6432",
  "ProgramFiles(x86)": "C:\\Program Files (x86)",
  LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local",
} satisfies NodeJS.ProcessEnv;

const PROGRAM_FILES_BASH = "C:\\Program Files\\Git\\bin\\bash.exe";
const W6432_BASH = "D:\\W6432\\Git\\bin\\bash.exe";
const X86_BASH = "C:\\Program Files (x86)\\Git\\bin\\bash.exe";
const LOCAL_BASH = "C:\\Users\\me\\AppData\\Local\\Programs\\Git\\bin\\bash.exe";

const defaultShellOutput = (value: string) =>
  ["", "HKEY_LOCAL_MACHINE\\SOFTWARE\\OpenSSH", `    DefaultShell    REG_SZ    ${value}`, ""].join(
    "\r\n",
  );

const findGitBash = (options: {
  readonly registry?: string;
  readonly existing?: ReadonlyArray<string>;
  readonly env?: NodeJS.ProcessEnv;
}) =>
  resolveWindowsGitBash({
    readOpenSshDefaultShell: () => Effect.succeed(options.registry),
    exists: (path) => Effect.succeed(options.existing?.includes(path) ?? false),
    env: options.env ?? GIT_BASH_ENV,
  });

it.effect("prefers the OpenSSH DefaultShell when it is Git Bash", () =>
  Effect.gen(function* () {
    const preferred = "E:\\Tools\\Git\\bin\\bash.exe";
    const found = yield* findGitBash({
      registry: defaultShellOutput(preferred),
      existing: [preferred, PROGRAM_FILES_BASH],
    });
    expect(found).toBe(preferred);
  }),
);

it.effect("rejects System32 and bare bash, then uses a standard Git install", () =>
  Effect.gen(function* () {
    const system32 = yield* findGitBash({
      registry: defaultShellOutput("C:\\Windows\\System32\\bash.exe"),
      existing: ["C:\\Windows\\System32\\bash.exe", PROGRAM_FILES_BASH, LOCAL_BASH],
    });
    expect(system32).toBe(PROGRAM_FILES_BASH);
    const mixedCase = yield* findGitBash({
      registry: defaultShellOutput("C:/WINDOWS/system32/bash.exe"),
      existing: ["C:/WINDOWS/system32/bash.exe", W6432_BASH],
    });
    expect(mixedCase).toBe(W6432_BASH);
    const bare = yield* findGitBash({
      registry: defaultShellOutput("bash"),
      existing: [X86_BASH, LOCAL_BASH],
    });
    expect(bare).toBe(X86_BASH);
    const otherShell = yield* findGitBash({
      registry: defaultShellOutput(
        "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
      ),
      existing: [LOCAL_BASH],
    });
    expect(otherShell).toBe(LOCAL_BASH);
  }),
);

it.effect("returns undefined when no Git Bash exists", () =>
  Effect.gen(function* () {
    expect(yield* findGitBash({ existing: [] })).toBeUndefined();
    expect(
      yield* findGitBash({
        registry: defaultShellOutput("C:\\Windows\\System32\\bash.exe"),
        existing: ["C:\\Windows\\System32\\bash.exe"],
      }),
    ).toBeUndefined();
    expect(yield* findGitBash({ registry: "not a registry query" })).toBeUndefined();
  }),
);
