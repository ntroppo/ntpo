import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import type { ServerInstallation } from "@ntpo/contracts";
import * as HostProcess from "@ntpo/shared/HostProcess";
import { resolveCommandPath } from "@ntpo/shared/shell";

import { resolveLauncherPath } from "../cloud/pinnedRuntime.ts";
import { findPosixLauncher, posixLauncherTarget } from "../cloud/posixLauncher.ts";

const PINNED_RUNTIME_ENTRY = /^(.*)\/runtime\/ntpo\/versions\/[^/]+\/ntpo$/;

export type CliRunner = "npx" | "pnpm dlx" | "bunx";

function detectCliRunner(entryPath: string): CliRunner | null {
  const path = entryPath.replaceAll("\\", "/");
  if (path.includes("/_npx/")) {
    return "npx";
  }
  if (
    path.includes("/pnpm/dlx/") ||
    path.includes("/.pnpm/dlx/") ||
    path.includes("/pnpm-cache/dlx/")
  ) {
    return "pnpm dlx";
  }
  if (path.includes("/.bun/install/cache/") || path.includes("/bunx-")) {
    return "bunx";
  }
  return null;
}

const InstallManifest = Schema.Struct({
  name: Schema.String,
  version: Schema.String,
  bin: Schema.optionalKey(
    Schema.Struct({
      ntpo: Schema.optionalKey(Schema.String),
    }),
  ),
});
const decodeInstallManifest = Schema.decodeUnknownEffect(Schema.fromJsonString(InstallManifest));

const POSIX_NPM_GLOBAL_ENTRY = /^(.*)\/lib\/node_modules\/(ntpo)\/dist\/bin\.mjs$/;
const WINDOWS_NPM_GLOBAL_ENTRY = /^(.*)\/node_modules\/(ntpo)\/(dist\/bin\.mjs)$/;

const resolveWindowsNpmGlobal = Effect.fn("invocation.resolveWindowsNpmGlobal")(function* (
  entry: string,
) {
  const match = WINDOWS_NPM_GLOBAL_ENTRY.exec(entry.replaceAll("\\", "/"));
  if (!match?.[1] || match[1].includes("/node_modules/")) return null;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const prefix = entry.slice(0, match[1].length);
  const script = `node_modules/${match[2]}/${match[3]}`;
  const shim = yield* fs.readFileString(path.join(prefix, "ntpo.cmd")).pipe(Effect.option);
  if (Option.isSome(shim) && shim.value.replaceAll("\\", "/").includes(`%dp0%/${script}`)) {
    return { kind: "npm-global", prefix } satisfies ServerInstallation;
  }
  return null;
});

export const resolveEntryPath = Effect.gen(function* () {
  if (yield* HostProcess.IsExecutable) return yield* HostProcess.ExecutablePath;
  return (yield* HostProcess.Arguments)[1] ?? "";
});

export const resolveServerInstallation = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const platform = yield* HostProcess.Platform;
  const entry = yield* fs.realPath(yield* resolveEntryPath);
  const runtime = PINNED_RUNTIME_ENTRY.exec(entry);
  if (runtime) {
    const launchedAs = yield* resolveLauncherPath;
    if (launchedAs === undefined) return null;
    const environment = yield* HostProcess.Environment;
    const cwd = yield* HostProcess.WorkingDirectory;
    const home = yield* HostProcess.HomeDirectory;
    const launcher = yield* Effect.promise(() =>
      findPosixLauncher({
        launchedAs,
        versionsDir: path.join(runtime[1] || "/", "runtime/ntpo/versions"),
        environment,
        cwd,
        home,
      }),
    );
    if (launcher === undefined) return null;
    const target = yield* Effect.promise(() => posixLauncherTarget(launcher));
    const linked = target === undefined ? null : PINNED_RUNTIME_ENTRY.exec(target);
    if (!linked || (yield* fs.realPath(linked[1] || "/")) !== (runtime[1] || "/")) return null;
    return {
      kind: "ntpo-launcher",
      launcher,
      baseDir: linked[1] || "/",
    } satisfies ServerInstallation;
  }
  if (platform === "win32") {
    const owned = yield* resolveWindowsNpmGlobal(entry);
    if (owned !== null) return owned;
  }
  // Matched with `/` so the layout reads the same whatever separators the host returns.
  const match =
    platform === "win32" ? null : POSIX_NPM_GLOBAL_ENTRY.exec(entry.replaceAll("\\", "/"));
  if (!match) {
    const runner = detectCliRunner(entry);
    return runner === null
      ? null
      : ({ kind: runner === "pnpm dlx" ? "pnpm-dlx" : runner } satisfies ServerInstallation);
  }
  const layoutPrefix = match[1] ?? "";
  const prefix = entry.slice(0, layoutPrefix.length) || "/";
  if (
    layoutPrefix.includes("/node_modules/") ||
    /\/(?:Cellar|Caskroom)\//i.test(layoutPrefix) ||
    /\/mise\/installs\/(?!node\/)[^/]+\//.test(layoutPrefix)
  )
    return null;

  const packageName = match[2] ?? "ntpo";
  const packageRoot = path.join(prefix, "lib/node_modules", packageName);
  const manifest = yield* fs
    .readFileString(path.join(packageRoot, "package.json"))
    .pipe(Effect.flatMap(decodeInstallManifest));
  if (manifest.name !== packageName || !manifest.bin) return null;
  const binScript = manifest.bin.ntpo;
  if (binScript === undefined) return null;
  const bin = yield* fs.realPath(path.join(packageRoot, binScript));
  const globalBin = yield* fs.realPath(path.join(prefix, "bin", "ntpo"));
  if (globalBin !== bin || bin !== entry) return null;
  return { kind: "npm-global", prefix } satisfies ServerInstallation;
}).pipe(Effect.orElseSucceed(() => null));

export const resolveCliCommand = (subcommand: string) => Effect.succeed(`ntpo ${subcommand}`);

const shellWord = (value: string) =>
  /^[\w@%+=:,./-]+$/.test(value) ? value : `'${value.replaceAll("'", `'"'"'`)}'`;

/** PowerShell also treats typographic quotes as delimiters; escape them and suppress expansion. */
const powershellWord = (value: string) =>
  `"${value
    .replaceAll("`", "``")
    .replaceAll("$", "`$")
    .replace(/["\u201C\u201D\u201E]/g, "$&$&")}"`;

export const hostShellWord = (platform: NodeJS.Platform, value: string) =>
  platform === "win32" ? powershellWord(value) : shellWord(value);

const resolveInstallLauncher = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const shim = (yield* HostProcess.Environment).NTPO_CLI_PATH?.trim();
  if (shim && (yield* fs.exists(shim).pipe(Effect.orElseSucceed(() => false)))) {
    return Option.some(shim);
  }
  return (yield* HostProcess.IsExecutable)
    ? Option.some(yield* HostProcess.ExecutablePath)
    : Option.none<string>();
});

export const resolveHostCliCommand = Effect.fn("invocation.resolveHostCliCommand")(function* (
  subcommand: string,
  args: ReadonlyArray<string> = [],
) {
  const platform = yield* HostProcess.Platform;
  const withArgs = (prefix: string) =>
    [prefix, ...args.map((arg) => hostShellWord(platform, arg))].join(" ");
  const command = yield* resolveCliCommand(subcommand);
  const onPath = yield* resolveCommandPath("ntpo");
  if (onPath !== null) {
    const shim = (yield* HostProcess.Environment).NTPO_CLI_PATH?.trim();
    const fs = yield* FileSystem.FileSystem;
    const real = (file: string) => fs.realPath(file).pipe(Effect.orElseSucceed(() => null));
    const own = shim
      ? yield* real(shim)
      : platform !== "win32" && (yield* HostProcess.IsExecutable)
        ? yield* resolveEntryPath.pipe(
            Effect.flatMap((entry) =>
              real(entry).pipe(Effect.map((resolved) => resolved ?? entry)),
            ),
          )
        : null;
    if (own === null || own === (yield* real(onPath))) {
      const path = yield* Path.Path;
      const searchPath = (yield* HostProcess.Environment).PATH ?? "";
      const cwdDependent =
        platform !== "win32" &&
        searchPath.length > 0 &&
        searchPath.split(":").some((entry) => !path.isAbsolute(entry));
      if (!cwdDependent) return { command: withArgs(command), launcher: false };
      const quoted = hostShellWord(platform, path.resolve(onPath));
      return { command: withArgs(`${quoted} ${subcommand}`), launcher: false };
    }
  }
  const launcher = yield* resolveInstallLauncher;
  if (Option.isNone(launcher)) return { command: withArgs(command), launcher: false };
  // PowerShell runs a quoted path only through the call operator.
  const quoted = hostShellWord(platform, launcher.value);
  const call = platform === "win32" ? `& ${quoted}` : quoted;
  return { command: withArgs(`${call} ${subcommand}`), launcher: true };
});

export const resolveRootCliCommand = Effect.fn("invocation.resolveRootCliCommand")(function* (
  subcommand: string,
  args: ReadonlyArray<string> = [],
) {
  const { command, launcher } = yield* resolveHostCliCommand(subcommand, args);
  if (launcher) return `sudo ${command}`;
  const executablePath = yield* HostProcess.ExecutablePath;
  const systemNode = ROOT_PATH_DIRECTORIES.some((directory) =>
    executablePath.startsWith(`${directory}/`),
  );
  return systemNode ? `sudo ${command}` : `sudo env "PATH=$PATH" ${command}`;
});

const ROOT_PATH_DIRECTORIES = [
  "/usr/local/sbin",
  "/usr/local/bin",
  "/usr/sbin",
  "/usr/bin",
  "/sbin",
  "/bin",
];
