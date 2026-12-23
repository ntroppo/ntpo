import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as HostProcess from "@ntpo/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import {
  hostShellWord,
  resolveCliCommand,
  resolveHostCliCommand,
  resolveRootCliCommand,
  resolveServerInstallation,
} from "./invocation.ts";

const joinWindowsPath = (...segments: ReadonlyArray<string>) =>
  segments
    .join("\\")
    .split(/[\\/]+/)
    .reduce<string[]>((parts, part) => {
      if (part === "..") parts.pop();
      else parts.push(part);
      return parts;
    }, [])
    .join("\\");

it.layer(NodeServices.layer)("PATH-dependent host commands", (it) => {
  it.effect("pins a relative PATH match before the working directory changes", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const bin = yield* fs.makeTempDirectoryScoped();
      yield* fs.writeFileString(path.join(bin, "ntpo"), "#!/bin/sh\n", { mode: 0o755 });
      const result = yield* resolveHostCliCommand("doctor").pipe(
        Effect.provideService(HostProcess.ExecutablePath, "/usr/bin/node"),
        Effect.provideService(HostProcess.Arguments, ["/usr/bin/node", "/opt/ntpo/dist/bin.mjs"]),
        Effect.provideService(HostProcess.IsExecutable, false),
        Effect.provideService(HostProcess.Platform, "linux"),
        Effect.provideService(HostProcess.Environment, { PATH: path.relative(process.cwd(), bin) }),
      );
      expect(result.command).toBe(`${hostShellWord("linux", path.join(bin, "ntpo"))} doctor`);
    }).pipe(Effect.scoped),
  );
});

it.layer(NodeServices.layer)("root CLI commands", (it) => {
  const rootCommand = (input: {
    readonly node: string;
    readonly entry: string;
    readonly path?: string;
    readonly env?: Record<string, string>;
    readonly executable?: boolean;
    readonly args?: ReadonlyArray<string>;
  }) =>
    resolveRootCliCommand("browser setup", input.args).pipe(
      Effect.provideService(HostProcess.ExecutablePath, input.node),
      Effect.provideService(HostProcess.Arguments, [input.node, input.entry]),
      Effect.provideService(HostProcess.IsExecutable, input.executable ?? false),
      Effect.provideService(HostProcess.Platform, "linux"),
      Effect.provideService(HostProcess.Environment, { PATH: input.path ?? "", ...input.env }),
    );

  const pathWithNtpo = Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const bin = yield* fs.makeTempDirectoryScoped();
    yield* fs.writeFileString(path.join(bin, "ntpo"), "#!/bin/sh\n", { mode: 0o755 });
    return bin;
  });

  it.effect("keeps a user-installed Node reachable when the command runs under sudo", () =>
    Effect.gen(function* () {
      const npx = "/home/sam/.npm/_npx/abc/node_modules/ntpo/dist/bin.mjs";
      // sudo's secure_path already has a system Node.
      expect(yield* rootCommand({ node: "/usr/bin/node", entry: npx })).toBe(
        "sudo ntpo browser setup",
      );
      expect(
        yield* rootCommand({ node: "/home/sam/.nvm/versions/node/v24/bin/node", entry: npx }),
      ).toBe('sudo env "PATH=$PATH" ntpo browser setup');
      expect(
        yield* rootCommand({
          node: "/home/sam/.local/node/bin/node",
          entry: "/home/sam/.local/lib/node_modules/ntpo/dist/bin.mjs",
          path: yield* pathWithNtpo,
        }),
      ).toBe('sudo env "PATH=$PATH" ntpo browser setup');
    }).pipe(Effect.scoped),
  );

  it.effect("keeps the arguments, so root runs setup on the same NTPO home", () =>
    Effect.gen(function* () {
      const args = ["--base-dir", "/srv/ntpo home"];
      expect(
        yield* rootCommand({
          node: "/home/sam/.local/node/bin/node",
          entry: "/home/sam/.local/lib/node_modules/ntpo/dist/bin.mjs",
          path: yield* pathWithNtpo,
          args,
        }),
      ).toBe(`sudo env "PATH=$PATH" ntpo browser setup --base-dir '/srv/ntpo home'`);
      expect(
        yield* rootCommand({
          node: "/opt/ntpo/ntpo",
          entry: "/opt/ntpo/ntpo",
          executable: true,
          args,
        }),
      ).toBe("sudo /opt/ntpo/ntpo browser setup --base-dir '/srv/ntpo home'");
    }).pipe(Effect.scoped),
  );

  it.effect("names this install's launcher when ntpo is not on PATH", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const home = yield* fs.makeTempDirectoryScoped();
      const shim = path.join(home, ".local bin", "ntpo");
      yield* fs.makeDirectory(path.dirname(shim), { recursive: true });
      yield* fs.writeFileString(shim, "#!/bin/sh\n", { mode: 0o755 });
      const desktop = {
        node: "/tmp/.mount_T3abc/t3code",
        entry: "/tmp/.mount_T3abc/resources/app.asar/apps/server/dist/bin.mjs",
        env: { NTPO_CLI_PATH: shim },
      };

      expect(yield* rootCommand(desktop)).toBe(`sudo '${shim}' browser setup`);

      expect(yield* rootCommand({ ...desktop, path: yield* pathWithNtpo })).toBe(
        `sudo '${shim}' browser setup`,
      );

      const linked = yield* fs.makeTempDirectoryScoped();
      yield* fs.symlink(shim, path.join(linked, "ntpo"));
      expect(yield* rootCommand({ ...desktop, path: linked })).toBe(
        'sudo env "PATH=$PATH" ntpo browser setup',
      );

      expect(
        yield* rootCommand({
          node: "/opt/ntpo/ntpo",
          entry: "/opt/ntpo/ntpo",
          executable: true,
        }),
      ).toBe("sudo /opt/ntpo/ntpo browser setup");

      // A standalone executable started directly (systemd, no launcher) is still this install.
      expect(
        yield* rootCommand({
          node: "/opt/ntpo/ntpo",
          entry: "/opt/ntpo/ntpo",
          executable: true,
          path: yield* pathWithNtpo,
        }),
      ).toBe("sudo /opt/ntpo/ntpo browser setup");

      expect(
        yield* rootCommand({ ...desktop, env: { NTPO_CLI_PATH: path.join(home, "gone") } }),
      ).toBe('sudo env "PATH=$PATH" ntpo browser setup');
    }).pipe(Effect.scoped),
  );
});

it.layer(NodeServices.layer)("host CLI commands", (it) => {
  it.effect("package runner hints never point at a release download", () =>
    Effect.gen(function* () {
      for (const entry of [
        "/tmp/npm/_npx/hash/node_modules/ntpo/dist/bin.mjs",
        "/tmp/pnpm/dlx/hash/node_modules/ntpo/dist/bin.mjs",
        "/tmp/.bun/install/cache/ntpo/dist/bin.mjs",
      ]) {
        const command = yield* resolveCliCommand("serve").pipe(
          Effect.provideService(HostProcess.Arguments, ["node", entry]),
          Effect.provideService(HostProcess.Environment, {}),
          Effect.provideService(HostProcess.IsExecutable, false),
        );
        expect(command).toBe("ntpo serve");
      }
    }),
  );

  it.effect("renders a PowerShell command line on Windows", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const home = yield* fs.makeTempDirectoryScoped();
      const shim = path.join(home, "ntpo.cmd");
      yield* fs.writeFileString(shim, "@echo off\r\n");
      const hostCommand = (platform: NodeJS.Platform, env: Record<string, string>) =>
        resolveHostCliCommand("doctor", ["--base-dir", "C:\\Users\\Jane Doe\\.ntpo"]).pipe(
          Effect.provideService(HostProcess.ExecutablePath, "C:\\Program Files\\NTPO\\ntpo.exe"),
          Effect.provideService(HostProcess.Arguments, [
            "C:\\Program Files\\NTPO\\ntpo.exe",
            "C:\\Program Files\\NTPO\\resources\\app.asar\\apps\\server\\dist\\bin.mjs",
          ]),
          Effect.provideService(HostProcess.IsExecutable, false),
          Effect.provideService(HostProcess.Platform, platform),
          Effect.provideService(HostProcess.Environment, { PATH: "", ...env }),
        );
      expect((yield* hostCommand("win32", { NTPO_CLI_PATH: shim })).command).toBe(
        `& "${shim}" doctor "--base-dir" "C:\\Users\\Jane Doe\\.ntpo"`,
      );
      expect((yield* hostCommand("win32", {})).command).toBe(
        'ntpo doctor "--base-dir" "C:\\Users\\Jane Doe\\.ntpo"',
      );
      expect(
        (yield* resolveHostCliCommand("doctor", ["--base-dir", "C:\\T3\\\u201CArchive\u201D"]).pipe(
          Effect.provideService(HostProcess.Platform, "win32"),
          Effect.provideService(HostProcess.Environment, { PATH: "" }),
          Effect.provideService(HostProcess.ExecutablePath, "C:\\ntpo.exe"),
          Effect.provideService(HostProcess.Arguments, ["C:\\ntpo.exe", "C:\\bin.mjs"]),
          Effect.provideService(HostProcess.IsExecutable, false),
        )).command,
      ).toBe('ntpo doctor "--base-dir" "C:\\T3\\\u201C\u201CArchive\u201D\u201D"');
      // POSIX hosts keep single quotes for the same input. The shim prefix is
      // a host path, so only the arguments are asserted.
      expect((yield* hostCommand("linux", { NTPO_CLI_PATH: shim })).command).toMatch(
        / doctor --base-dir 'C:\\Users\\Jane Doe\\\.ntpo'$/,
      );
    }).pipe(Effect.scoped),
  );
});

it.layer(NodeServices.layer)("manual server installation ownership", (it) => {
  it.effect("proves a Windows npm-global install through its ntpo.cmd shim", () =>
    Effect.gen(function* () {
      const prefix = "C:\\Users\\Jane Doe\\AppData\\Roaming\\npm";
      const packageRoot = `${prefix}\\node_modules\\ntpo`;
      const launcher = `${packageRoot}\\dist\\bin.mjs`;
      const manifest = JSON.stringify({
        name: "ntpo",
        version: "1.0.0",
        bin: { ntpo: "./dist/bin.mjs" },
      });
      // npm's generated shim, with its CRLF line endings.
      const shim = `@ECHO off\r\nGOTO start\r\n:start\r\nSETLOCAL\r\nSET dp0=%~dp0\r\n"%_prog%"  "%dp0%\\node_modules\\ntpo\\dist\\bin.mjs" %*\r\n`;
      const resolve = (files: Record<string, string>, entry = launcher) =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const noop = FileSystem.makeNoop({});
          return yield* resolveServerInstallation.pipe(
            Effect.provideService(
              FileSystem.FileSystem,
              FileSystem.makeNoop({
                realPath: (file) => Effect.succeed(file),
                readFileString: (file) =>
                  file in files ? Effect.succeed(files[file] ?? "") : noop.readFileString(file),
              }),
            ),
            // Windows separators on any host: resolution only joins and splits paths.
            Effect.provideService(Path.Path, {
              ...path,
              join: joinWindowsPath,
              dirname: (file: string) => file.replace(/[\\/][^\\/]*$/, ""),
            }),
            Effect.provideService(HostProcess.Arguments, ["node", entry]),
            Effect.provideService(HostProcess.IsExecutable, false),
            Effect.provideService(HostProcess.Platform, "win32"),
          );
        });
      const installed = {
        [`${packageRoot}\\package.json`]: manifest,
        [`${prefix}\\ntpo.cmd`]: shim,
      };

      expect(yield* resolve(installed)).toEqual({ kind: "npm-global", prefix });
      // Without a shim naming this script, the launcher is not a global install.
      expect(
        yield* resolve({ ...installed, [`${prefix}\\ntpo.cmd`]: "@ECHO unrelated\r\n" }),
      ).toBeNull();
      // A package nested in a project's node_modules is not the global prefix.
      const nestedPrefix = `${prefix}\\node_modules\\tool`;
      const nestedRoot = `${nestedPrefix}\\node_modules\\ntpo`;
      expect(
        yield* resolve(
          {
            [`${nestedRoot}\\package.json`]: manifest,
            [`${nestedPrefix}\\ntpo.cmd`]: shim,
          },
          `${nestedRoot}\\dist\\bin.mjs`,
        ),
      ).toBeNull();
    }),
  );

  it.effect("recognizes runner caches for script packages", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped();
      for (const [relative, kind] of [
        ["npm/_npx/hash/node_modules/ntpo/dist/bin.mjs", "npx"],
        ["pnpm/dlx/hash/node_modules/ntpo/dist/bin.mjs", "pnpm-dlx"],
        [".bun/install/cache/ntpo/dist/bin.mjs", "bunx"],
      ] as const) {
        const entry = path.join(root, relative);
        yield* fs.makeDirectory(path.dirname(entry), { recursive: true });
        yield* fs.writeFileString(entry, "");
        const installation = yield* resolveServerInstallation.pipe(
          Effect.provideService(HostProcess.Arguments, ["node", entry]),
          Effect.provideService(HostProcess.IsExecutable, false),
          Effect.provideService(HostProcess.Environment, {}),
        );
        expect(installation).toEqual({ kind });
      }
    }),
  );

  it.effect("requires the npm prefix's bin to point to the running package", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs
        .makeTempDirectoryScoped()
        .pipe(Effect.flatMap((directory) => fs.realPath(directory)));
      const prefix = path.join(root, "bunx-tools");
      const packageRoot = path.join(prefix, "lib/node_modules/ntpo");
      const entry = path.join(packageRoot, "dist/bin.mjs");
      const globalBin = path.join(prefix, "bin/ntpo");
      yield* fs.makeDirectory(path.dirname(entry), { recursive: true });
      yield* fs.makeDirectory(path.dirname(globalBin), { recursive: true });
      yield* fs.writeFileString(entry, "");
      yield* fs.writeFileString(
        path.join(packageRoot, "package.json"),
        '{"name":"ntpo","version":"0.0.45","bin":{"ntpo":"./dist/bin.mjs"}}',
      );
      const resolve = resolveServerInstallation.pipe(
        Effect.provideService(HostProcess.Arguments, ["node", entry]),
        Effect.provideService(HostProcess.IsExecutable, false),
        Effect.provideService(HostProcess.Platform, "linux"),
      );
      expect(yield* resolve).toBeNull();
      yield* fs.symlink(entry, globalBin);
      expect(yield* resolve).toEqual({ kind: "npm-global", prefix });
      yield* fs.remove(globalBin);
      yield* fs.writeFileString(globalBin, "an unrelated command");
      expect(yield* resolve).toBeNull();
      expect(yield* resolve.pipe(Effect.provideService(HostProcess.Platform, "win32"))).toBeNull();
    }),
  );

  it.effect("names the launcher symlink that started a downloaded runtime", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped());
      const executable = path.join(root, "data/ntpo/runtime/ntpo/versions/1.0.0/ntpo");
      const launcher = path.join(root, "bin/ntpo");
      const copy = path.join(root, "bin/ntpo-copy");
      yield* fs.makeDirectory(path.dirname(executable), { recursive: true });
      yield* fs.makeDirectory(path.dirname(launcher), { recursive: true });
      yield* fs.writeFileString(executable, "", { mode: 0o755 });
      yield* fs.writeFileString(copy, "", { mode: 0o755 });
      yield* fs.symlink(path.join(root, "data/ntpo"), path.join(root, ".ntpo"));
      yield* fs.symlink(path.join(root, ".ntpo/runtime/ntpo/versions/1.0.0/ntpo"), launcher);
      yield* fs.makeDirectory(path.join(root, "shadow-dir/ntpo"), { recursive: true });
      yield* fs.makeDirectory(path.join(root, "shadow-file"));
      yield* fs.writeFileString(path.join(root, "shadow-file/ntpo"), "");
      const resolve = (invokedAs: string) =>
        resolveServerInstallation.pipe(
          Effect.provideService(HostProcess.ExecutablePath, executable),
          Effect.provideService(HostProcess.IsExecutable, true),
          Effect.provideService(HostProcess.InvokedAs, invokedAs),
          Effect.provideService(HostProcess.WorkingDirectory, root),
          Effect.provideService(HostProcess.Environment, { PATH: "shadow-dir:shadow-file:bin" }),
          Effect.provideService(HostProcess.Platform, "linux"),
        );
      const baseDir = path.join(root, ".ntpo");

      expect(yield* resolve("ntpo")).toEqual({ kind: "ntpo-launcher", launcher, baseDir });
      expect(yield* resolve(launcher)).toEqual({ kind: "ntpo-launcher", launcher, baseDir });
      expect(yield* resolve(executable)).toBeNull();
      expect(yield* resolve(copy)).toBeNull();
    }),
  );

  it.effect("leaves local, standalone, missing and unreadable installs unknown", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped();
      for (const relative of [
        "project/node_modules/ntpo/dist/bin.mjs",
        "project/apps/server/dist/bin.mjs",
        ".ntpo/runtime/0.0.45/ntpo",
        "missing/dist/bin.mjs",
      ]) {
        const entry = path.join(root, relative);
        if (!relative.startsWith("missing")) {
          yield* fs.makeDirectory(path.dirname(entry), { recursive: true });
          yield* fs.writeFileString(entry, "");
        }
        expect(
          yield* resolveServerInstallation.pipe(
            Effect.provideService(HostProcess.Arguments, ["node", entry]),
            Effect.provideService(HostProcess.IsExecutable, false),
          ),
        ).toBeNull();
      }
    }),
  );
});
