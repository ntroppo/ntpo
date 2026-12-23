import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterEach, beforeEach, expect, it } from "@effect/vitest";
import * as HostProcess from "@ntpo/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as DesktopCliCommand from "./DesktopCliCommand.ts";
import * as DesktopCliShim from "./DesktopCliShim.ts";
import * as DesktopEnvironment from "./DesktopEnvironment.ts";

const environmentFor = (
  path: Path.Path,
  input: {
    home: string;
    baseDir: string;
    platform?: NodeJS.Platform;
    isPackaged?: boolean;
    appVersion?: string;
  },
) =>
  DesktopEnvironment.DesktopEnvironment.of({
    path,
    platform: input.platform ?? "linux",
    isPackaged: input.isPackaged ?? true,
    homeDirectory: input.home,
    baseDir: input.baseDir,
    stateDir: path.join(input.baseDir, "userdata"),
    serverRoot: "/opt/NTPO/resources/app.asar",
    appImagePath: Option.none(),
    appVersion: input.appVersion ?? "1.2.3",
    branding: DesktopEnvironment.resolveDesktopAppBranding({ isDevelopment: false }),
  } as unknown as DesktopEnvironment.DesktopEnvironment["Service"]);

const commandIn = (
  input: {
    home: string;
    baseDir?: string;
    platform?: NodeJS.Platform;
    isPackaged?: boolean;
    appVersion?: string;
  },
  spawner?: ChildProcessSpawner.ChildProcessSpawner["Service"],
) =>
  Effect.gen(function* () {
    const path = yield* Path.Path;
    const fs = yield* FileSystem.FileSystem;
    const baseDir = input.baseDir ?? path.join(input.home, ".ntpo");
    yield* fs.makeDirectory(path.join(baseDir, "userdata"), { recursive: true });
    const make = DesktopCliCommand.make.pipe(
      Effect.provideService(
        DesktopEnvironment.DesktopEnvironment,
        environmentFor(path, { ...input, baseDir }),
      ),
    );
    return yield* spawner
      ? make.pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner))
      : make;
  });

const fakePowerShell = (initial: string) => {
  const registry = { path: initial, failReads: false, writes: 0 };
  const spawner = ChildProcessSpawner.make((command) =>
    Effect.sync(() => {
      const { options } = command as unknown as {
        readonly options: { readonly env?: Record<string, string> };
      };
      const env = options.env ?? {};
      let exitCode = 0;
      let stdout = "";
      if (env.NTPO_SET === "1") {
        registry.path = env.NTPO_PATH ?? "";
        registry.writes += 1;
      } else if (registry.failReads) {
        exitCode = 1;
      } else {
        stdout = Buffer.from(registry.path, "utf8").toString("base64");
      }
      return ChildProcessSpawner.makeHandle({
        pid: ChildProcessSpawner.ProcessId(1),
        exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(exitCode)),
        isRunning: Effect.succeed(false),
        kill: () => Effect.void,
        unref: Effect.succeed(Effect.void),
        stdin: Sink.drain,
        stdout: Stream.make(new TextEncoder().encode(stdout)),
        stderr: Stream.empty,
        all: Stream.empty,
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.empty,
      });
    }),
  );
  return { registry, spawner };
};

// The machine's own PATH may already hold an ntpo; each test sets the PATH it means.
const machinePath = process.env.PATH;
beforeEach(() => {
  process.env.PATH = "";
});
afterEach(() => {
  process.env.PATH = machinePath;
});

it.layer(NodeServices.layer)("DesktopCliCommand", (it) => {
  it.effect("keeps upstream t3 and rejects an upstream marker on a ntpo link", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const home = yield* fs.makeTempDirectoryScoped();
      const bin = path.join(home, ".local", "bin");
      const upstream = path.join(bin, "t3");
      const link = path.join(bin, "ntpo");
      yield* fs.makeDirectory(bin, { recursive: true });
      const content = "#!/bin/sh\n# Written by NTPO: runs the desktop app's bundled t3 CLI.\n";
      yield* fs.writeFileString(upstream, content, { mode: 0o755 });
      yield* fs.symlink(upstream, link);
      process.env.PATH = bin;
      const command = yield* commandIn({ home });
      expect((yield* command.state).installedPath).toBeNull();
      expect((yield* Effect.flip(command.install)).message).toContain("Another ntpo command");
      yield* command.uninstall;
      expect(yield* fs.readLink(link)).toBe(upstream);
      yield* fs.remove(link);
      expect((yield* command.install).installedPath).toBe(link);
      yield* command.uninstall;
      expect(yield* fs.exists(link)).toBe(false);
      expect(yield* fs.readFileString(upstream)).toBe(content);
    }).pipe(Effect.scoped),
  );
  it.effect("links the launcher onto PATH and removes only that link", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const home = yield* fs.makeTempDirectoryScoped();
      const command = yield* commandIn({ home });
      const link = path.join(home, ".local", "bin", "ntpo");

      expect(yield* command.state).toEqual({
        supported: true,
        installedPath: null,
        onPath: false,
        launcherPath: null,
      });
      const installed = yield* command.install;
      expect(installed.installedPath).toBe(link);
      expect(installed.launcherPath).toBe(path.join(home, ".ntpo", "bin", "ntpo"));
      expect(yield* fs.readLink(link)).toBe(path.join(home, ".ntpo", "bin", "ntpo"));
      expect((yield* command.install).installedPath).toBe(link);

      expect((yield* command.uninstall).installedPath).toBeNull();
      expect(yield* fs.exists(link)).toBe(false);
      expect(yield* fs.exists(path.join(home, ".ntpo", "bin", "ntpo"))).toBe(true);
    }).pipe(Effect.scoped),
  );

  it.effect("finds and removes a link left by a previous NTPO home", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const home = yield* fs.makeTempDirectoryScoped();
      const before = yield* commandIn({ home, baseDir: path.join(home, "old-home") });
      const link = (yield* before.install).installedPath;

      const after = yield* commandIn({ home, baseDir: path.join(home, "new-home") });
      expect((yield* after.state).installedPath).toBe(link);
      expect((yield* after.install).installedPath).toBe(link);
      expect(yield* fs.readLink(link!)).toBe(path.join(home, "new-home", "bin", "ntpo"));
      yield* after.uninstall;
      expect(yield* fs.exists(path.join(home, ".local", "bin", "ntpo"))).toBe(false);
      expect(yield* fs.exists(path.join(home, "bin", "ntpo"))).toBe(false);
    }).pipe(Effect.scoped),
  );

  it.effect.skipIf(HostProcess.Platform.defaultValue() === "win32")(
    "skips an ntpo directory or a file this user cannot execute",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const home = yield* fs.makeTempDirectoryScoped();
        const folder = path.join(home, "folder");
        const plain = path.join(home, "plain");
        const shadow = path.join(home, "shadow");
        yield* fs.makeDirectory(path.join(folder, "ntpo"), { recursive: true });
        yield* fs.makeDirectory(plain);
        yield* fs.writeFileString(path.join(plain, "ntpo"), "notes\n");
        // Root can execute mode 0o601; other users must honor the owner permissions.
        yield* fs.chmod(path.join(plain, "ntpo"), process.getuid?.() === 0 ? 0o600 : 0o601);
        yield* fs.makeDirectory(shadow);
        yield* fs.writeFileString(path.join(shadow, "ntpo"), "#!/bin/sh\n", { mode: 0o755 });
        process.env.PATH = [folder, plain, shadow, path.join(home, ".local", "bin")].join(":");

        const command = yield* commandIn({ home });
        expect((yield* command.state).shadowedBy).toBe(path.join(shadow, "ntpo"));

        const error = yield* Effect.flip(command.install);
        expect(error.message).toContain(path.join(shadow, "ntpo"));

        yield* fs.remove(shadow, { recursive: true });
        expect(yield* command.install).toMatchObject({
          onPath: true,
          installedPath: path.join(home, ".local", "bin", "ntpo"),
        });
      }).pipe(Effect.scoped),
  );

  it.effect(
    "does not treat its own launcher as another ntpo when its folder is first on PATH",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const home = yield* fs.makeTempDirectoryScoped();
        const launcher = path.join(home, ".ntpo", "bin", "ntpo");
        process.env.PATH = [path.dirname(launcher), path.join(home, ".local", "bin")].join(":");

        const command = yield* commandIn({ home });
        const installed = yield* command.install;

        expect(yield* fs.exists(launcher)).toBe(true);
        expect(installed).toMatchObject({
          onPath: true,
          installedPath: path.join(home, ".local", "bin", "ntpo"),
        });
        expect(installed.shadowedBy).toBeUndefined();
        expect(yield* command.state).toEqual(installed);

        const removed = yield* command.uninstall;
        expect(removed.installedPath).toBeNull();
        expect(removed.onPath).toBe(true);
        expect(yield* command.state).toEqual(removed);
        expect(yield* fs.exists(installed.installedPath!)).toBe(false);
        expect(yield* fs.exists(launcher)).toBe(true);
      }).pipe(Effect.scoped),
  );

  it.effect("leaves the Windows PATH alone when it cannot be read", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const home = yield* fs.makeTempDirectoryScoped();
      const userPath = "C:\\Users\\Me\\npm;%USERPROFILE%\\tools";
      const { registry, spawner } = fakePowerShell(userPath);
      const command = yield* commandIn({ home, platform: "win32" }, spawner);

      registry.failReads = true;
      const error = yield* Effect.flip(command.install);
      expect(error.message).toContain("left unchanged");
      expect(registry).toMatchObject({ path: userPath, writes: 0 });

      registry.failReads = false;
      const launcherDir = DesktopCliShim.launcherPath(
        environmentFor(yield* Path.Path, { home, baseDir: `${home}/.ntpo`, platform: "win32" }),
      ).replace(/[\\/]ntpo\.cmd$/, "");
      yield* command.install;
      expect(registry.path).toBe(`${userPath};${launcherDir}`);
      yield* command.uninstall;
      expect(registry.path).toBe(userPath);
    }).pipe(Effect.scoped),
  );

  it.effect("does not claim or remove a Windows PATH entry the user added", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const home = yield* fs.makeTempDirectoryScoped();
      const launcherDir = path.dirname(
        DesktopCliShim.launcherPath(
          environmentFor(path, { home, baseDir: path.join(home, ".ntpo"), platform: "win32" }),
        ),
      );
      const userPath = `C:\\Tools;${launcherDir}`;
      const { registry, spawner } = fakePowerShell(userPath);
      const command = yield* commandIn({ home, platform: "win32" }, spawner);

      expect((yield* command.state).installedPath).toBeNull();
      yield* command.uninstall;
      expect(registry.path).toBe(userPath);
    }).pipe(Effect.scoped),
  );

  it.effect(
    "puts a preview's folder where stable's was on the Windows PATH, so ntpo runs the preview (#1091)",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const home = yield* fs.makeTempDirectoryScoped();
        const baseDir = path.join(home, ".ntpo", "desktop");
        const folderOf = (appVersion: string) =>
          path.dirname(
            DesktopCliShim.launcherPath(
              environmentFor(path, { home, baseDir, platform: "win32", appVersion }),
            ),
          );
        const stableFolder = folderOf("1.2.3");
        const previewFolder = folderOf("1.2.4-preview.20261024.1");
        const { registry, spawner } = fakePowerShell("C:\\Tools");
        const stable = yield* commandIn({ home, baseDir, platform: "win32" }, spawner);
        yield* stable.install;
        registry.path = `${registry.path};C:\\Later`;

        const preview = yield* commandIn(
          { home, baseDir, platform: "win32", appVersion: "1.2.4-preview.20261024.1" },
          spawner,
        );
        expect((yield* preview.state).installedPath).toBe(path.join(stableFolder, "ntpo.cmd"));
        expect((yield* preview.install).installedPath).toBe(path.join(previewFolder, "ntpo.cmd"));
        expect(registry.path).toBe(`C:\\Tools;${previewFolder};C:\\Later`);

        yield* preview.uninstall;
        expect(registry.path).toBe("C:\\Tools;C:\\Later");
      }).pipe(Effect.scoped),
  );

  it.effect(
    "switching to a preview on Windows leaves a preview folder the user added unclaimed",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const home = yield* fs.makeTempDirectoryScoped();
        const baseDir = path.join(home, ".ntpo", "desktop");
        const appVersion = "1.2.4-preview.20261024.1";
        const previewFolder = path.dirname(
          DesktopCliShim.launcherPath(
            environmentFor(path, { home, baseDir, platform: "win32", appVersion }),
          ),
        );
        const { registry, spawner } = fakePowerShell("C:\\Tools");
        yield* (yield* commandIn({ home, baseDir, platform: "win32" }, spawner)).install;
        registry.path = `${registry.path};${previewFolder}`;

        const preview = yield* commandIn({ home, baseDir, platform: "win32", appVersion }, spawner);
        yield* preview.install;
        expect(registry.path).toBe(`C:\\Tools;${previewFolder}`);
        yield* preview.uninstall;
        expect(registry.path).toBe(`C:\\Tools;${previewFolder}`);
      }).pipe(Effect.scoped),
  );
});
