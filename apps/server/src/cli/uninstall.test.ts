// @effect-diagnostics nodeBuiltinImport:off -- Fakes the detached Windows cleanup process.
import * as NodeChildProcess from "node:child_process";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, expect, it } from "@effect/vitest";
import * as HostProcess from "@ntpo/shared/HostProcess";
import * as NetService from "@ntpo/shared/Net";
import * as Cause from "effect/Cause";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Queue from "effect/Queue";
import * as Terminal from "effect/Terminal";
import { Command } from "effect/cli";
import * as TestConsole from "effect/testing/TestConsole";
import { afterEach, vi } from "vite-plus/test";

import * as BootService from "../cloud/bootService.ts";
import { findOwnedLauncher, spawnWindowsRemoval, uninstallCommand } from "./uninstall.ts";

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return {
    ...actual,
    spawn: vi.fn(() => Object.assign(new actual.ChildProcess(), { stdio: [null, null, null] })),
  };
});

afterEach(() => vi.restoreAllMocks());

const absentService = BootService.BootService.of({
  status: Effect.succeed({
    supported: true,
    installed: false,
    current: false,
    unitPath: "",
    logPath: "",
  }),
  withStopped: (operation) => operation,
  restart: Effect.succeed("skipped" as const),
  install: () => Effect.die("uninstall test must not install"),
  uninstall: Effect.succeed(false),
});

it.layer(NodeServices.layer)("ntpo uninstall launcher", (it) => {
  it.effect("claims only a launcher that points into this home's runtime tree", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-uninstall-" });
      const versionsDir = path.join(root, "runtime/ntpo/versions");
      const exe = path.join(versionsDir, "1.0.0/ntpo");
      const otherExe = path.join(root, "other/runtime/ntpo/versions/1.0.0/ntpo");
      const copy = path.join(root, "copy/ntpo");
      for (const file of [exe, otherExe, copy]) {
        yield* fs.makeDirectory(path.dirname(file), { recursive: true });
        yield* fs.writeFileString(file, "");
      }
      const ours = path.join(root, "bin/ntpo");
      const theirs = path.join(root, "other/bin/ntpo");
      yield* fs.makeDirectory(path.dirname(ours), { recursive: true });
      yield* fs.makeDirectory(path.dirname(theirs), { recursive: true });
      yield* fs.symlink(exe, ours);
      yield* fs.symlink(otherExe, theirs);

      assert.equal(yield* findOwnedLauncher({ launchedAs: ours, versionsDir }), ours);
      assert.isUndefined(yield* findOwnedLauncher({ launchedAs: theirs, versionsDir }));
      assert.isUndefined(yield* findOwnedLauncher({ launchedAs: copy, versionsDir }));
      assert.isUndefined(yield* findOwnedLauncher({ launchedAs: undefined, versionsDir }));
    }).pipe(Effect.scoped, Effect.provideService(HostProcess.Platform, "linux")),
  );
});

it.layer(Layer.mergeAll(NodeServices.layer, NetService.layer, TestConsole.layer))(
  "ntpo uninstall",
  (it) => {
    const run = (
      baseDir: string,
      options: { readonly yes?: boolean; readonly platform?: NodeJS.Platform } = {},
    ) =>
      Command.runWith(uninstallCommand, { version: "0.0.0" })([
        ...(options.yes === false ? [] : ["--yes"]),
        "--base-dir",
        baseDir,
      ]).pipe(
        Effect.provideService(HostProcess.Environment, {}),
        Effect.provideService(HostProcess.IsExecutable, false),
        Effect.provideService(HostProcess.Platform, options.platform ?? "linux"),
        Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} }))),
      );

    it.effect("points a source checkout at npm uninstall -g ntpo", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-uninstall-" });
        vi.spyOn(BootService, "layer").mockReturnValue(
          Layer.succeed(BootService.BootService, absentService),
        );

        yield* run(baseDir);

        const output = (yield* TestConsole.logLines).join("\n");
        expect(output).toContain(`Nothing for ntpo to remove in ${baseDir}.`);
        expect(output).not.toContain("Nothing to remove");
        expect(output).not.toContain("is not installed");
        expect(output).toContain("  This ntpo runs from a Node script");
        expect(output).toContain("`npm uninstall -g ntpo`");
        expect(output).not.toContain("npm uninstall -g t3");
      }),
    );

    it.effect("names another home's service without uninstalling it", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-uninstall-other-" });
        let removed = false;
        vi.spyOn(BootService, "layer").mockReturnValue(
          Layer.succeed(
            BootService.BootService,
            BootService.BootService.of({
              ...absentService,
              status: Effect.succeed({
                supported: true,
                installed: false,
                current: false,
                installedBaseDir: "/home/me/other home",
                unitPath: "/unit",
                logPath: "/log",
              }),
              uninstall: Effect.sync(() => {
                removed = true;
                return true;
              }),
            }),
          ),
        );
        yield* run(baseDir);
        const output = (yield* TestConsole.logLines).join("\n");
        expect(removed).toBe(false);
        expect(output).toContain("--base-dir '/home/me/other home'");
      }),
    );

    it.effect("removes service state left beside the downloaded runtime", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-uninstall-" });
        const versionDir = path.join(baseDir, "runtime/ntpo/versions/1.0.0");
        yield* fs.makeDirectory(versionDir, { recursive: true });
        yield* fs.writeFileString(path.join(versionDir, "ntpo"), "");
        yield* fs.writeFileString(path.join(baseDir, "runtime/service-state.json"), "{}\n");
        yield* fs.writeFileString(path.join(baseDir, "runtime/.service-stopping"), "");
        yield* fs.writeFileString(path.join(baseDir, "runtime/.restart-pending"), "1.0.0\n");
        yield* fs.makeDirectory(path.join(baseDir, "runtime/archives"), { recursive: true });
        yield* fs.writeFileString(path.join(baseDir, "runtime/archives/keep.txt"), "keep");
        vi.spyOn(BootService, "layer").mockReturnValue(
          Layer.succeed(BootService.BootService, absentService),
        );

        yield* run(baseDir);

        expect(yield* fs.exists(path.join(baseDir, "runtime/ntpo"))).toBe(false);
        expect(yield* fs.exists(path.join(baseDir, "runtime/service-state.json"))).toBe(false);
        expect(yield* fs.exists(path.join(baseDir, "runtime/.service-stopping"))).toBe(false);
        expect(yield* fs.exists(path.join(baseDir, "runtime/.restart-pending"))).toBe(false);
        expect(yield* fs.readFileString(path.join(baseDir, "runtime/archives/keep.txt"))).toBe(
          "keep",
        );
        expect((yield* TestConsole.logLines).join("\n")).toContain(
          "ntpo is uninstalled. Thanks for trying ntpo.",
        );
      }),
    );

    it.effect("describes removing ntpo in its help", () =>
      Effect.gen(function* () {
        yield* Command.runWith(uninstallCommand, { version: "0.0.0" })(["--help"]);
        const output = (yield* TestConsole.logLines).join("\n");
        expect(output).toContain("Remove ntpo from this machine: the background service");
      }),
    );

    it.effect("asks to remove ntpo and keeps everything when declined", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-uninstall-" });
        const versionDir = path.join(baseDir, "runtime/ntpo/versions/1.0.0");
        yield* fs.makeDirectory(versionDir, { recursive: true });
        yield* fs.writeFileString(path.join(versionDir, "ntpo"), "");
        vi.spyOn(BootService, "layer").mockReturnValue(
          Layer.succeed(BootService.BootService, absentService),
        );
        yield* Effect.acquireRelease(
          Effect.sync(() =>
            [process.stdin, process.stdout].map((stream) => {
              const descriptor = Object.getOwnPropertyDescriptor(stream, "isTTY");
              Object.defineProperty(stream, "isTTY", { configurable: true, value: true });
              return { stream, descriptor };
            }),
          ),
          (saved) =>
            Effect.sync(() => {
              for (const { stream, descriptor } of saved) {
                if (descriptor === undefined) Reflect.deleteProperty(stream, "isTTY");
                else Object.defineProperty(stream, "isTTY", descriptor);
              }
            }),
        );
        const input = yield* Queue.unbounded<Terminal.UserInput, Cause.Done>();
        yield* Queue.offer(input, {
          input: Option.none(),
          key: { name: "enter", ctrl: false, meta: false, shift: false },
        });
        const displayed: Array<string> = [];

        yield* run(baseDir, { yes: false }).pipe(
          Effect.provideService(
            Terminal.Terminal,
            Terminal.make({
              columns: Effect.succeed(80),
              rows: Effect.succeed(24),
              size: Effect.die("These tests never read the terminal size."),
              readInput: Effect.succeed(input),
              readLine: Effect.die("unused"),
              display: (text) => Effect.sync(() => void displayed.push(text)),
            }),
          ),
        );

        expect(displayed.join("")).toContain("Remove ntpo from this machine?");
        expect((yield* TestConsole.logLines).join("\n")).toContain("Left as is.");
        expect(yield* fs.exists(path.join(versionDir, "ntpo"))).toBe(true);
      }),
    );

    it.effect("tells Windows users the runtime goes once ntpo exits", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-uninstall-" });
        const runtimeDir = path.join(baseDir, "runtime/ntpo");
        yield* fs.makeDirectory(path.join(runtimeDir, "versions/1.0.0"), { recursive: true });
        vi.spyOn(BootService, "layer").mockReturnValue(
          Layer.succeed(BootService.BootService, absentService),
        );

        yield* run(baseDir, { platform: "win32" });

        expect((yield* TestConsole.logLines).join("\n")).toContain(
          `${runtimeDir} will be removed once ntpo exits.`,
        );
      }),
    );
  },
);

it("passes the Windows removal directory literally with delayed expansion disabled", () => {
  const spawn = vi.mocked(NodeChildProcess.spawn);
  spawn.mockClear();
  const runtimeDir = "C:\\NTPO home %COMSPEC% !COMSPEC! & data\\runtime\\ntpo";
  spawnWindowsRemoval({ ComSpec: "fake-cmd.exe", SystemRoot: "C:\\Windows" }, runtimeDir, () => {});
  expect(spawn).toHaveBeenCalledWith(
    "fake-cmd.exe",
    [
      "/d",
      "/v:off",
      "/s",
      "/c",
      '""%NTPO_UNINSTALL_PING%" -n 3 127.0.0.1 >nul & rmdir /s /q "%NTPO_UNINSTALL_RUNTIME%""',
    ],
    expect.objectContaining({
      cwd: "C:\\Windows\\System32",
      env: expect.objectContaining({
        NTPO_UNINSTALL_PING: "C:\\Windows\\System32\\ping.exe",
        NTPO_UNINSTALL_RUNTIME: runtimeDir,
      }),
      windowsVerbatimArguments: true,
    }),
  );
});
