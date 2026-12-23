import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import * as HostProcess from "@ntpo/shared/HostProcess";

import {
  launcherOwnsVersionsDir,
  pinnedRuntimeVersionsDir,
  resolveLauncherPath,
} from "../cloud/pinnedRuntime.ts";
import { posixLauncherTarget } from "../cloud/posixLauncher.ts";
import {
  ReleaseSourceCheckoutRefusedError,
  ReleaseUnmanagedInstallRefusedError,
} from "./ReleaseUpdateErrors.ts";

export type ReleaseInstall =
  | { readonly kind: "runtime"; readonly executable: string }
  | { readonly kind: "launcher"; readonly executable: string; readonly launcher: string };

const CHECKOUT_SEARCH_DEPTH = 64;

const findCheckoutRoot = Effect.fn("ReleaseUpdate.findCheckoutRoot")(function* (start: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  let directory = path.dirname(start);
  for (let depth = 0; depth < CHECKOUT_SEARCH_DEPTH; depth++) {
    const marked = yield* fs
      .exists(path.join(directory, ".git"))
      .pipe(Effect.orElseSucceed(() => false));
    if (marked) return directory;
    const parent = path.dirname(directory);
    if (parent === directory) return undefined;
    directory = parent;
  }
  return undefined;
});

export const detectReleaseInstall = Effect.fn("ReleaseUpdate.detectInstall")(function* (
  baseDir: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  if (!(yield* HostProcess.IsExecutable)) {
    const cwd = yield* HostProcess.WorkingDirectory;
    const entry = (yield* HostProcess.Arguments)[1];
    const script = entry === undefined ? cwd : path.resolve(cwd, entry);
    const checkout = yield* findCheckoutRoot(script);
    return yield* checkout === undefined
      ? new ReleaseUnmanagedInstallRefusedError({ executable: script })
      : new ReleaseSourceCheckoutRefusedError({ checkout });
  }
  const executable = yield* HostProcess.ExecutablePath;
  const versionsDir = pinnedRuntimeVersionsDir(path, baseDir);
  const realVersionsDir = yield* fs
    .realPath(versionsDir)
    .pipe(Effect.orElseSucceed(() => versionsDir));
  const owned = (candidate: string) =>
    launcherOwnsVersionsDir(path, versionsDir, candidate) ||
    launcherOwnsVersionsDir(path, realVersionsDir, candidate);
  if (!owned(executable)) {
    return yield* new ReleaseUnmanagedInstallRefusedError({ executable });
  }
  const launchedAs = yield* resolveLauncherPath;
  if (launchedAs === undefined || owned(launchedAs)) {
    return { kind: "runtime", executable } satisfies ReleaseInstall;
  }
  const target = yield* Effect.promise(() => posixLauncherTarget(launchedAs));
  return target !== undefined && owned(target)
    ? ({ kind: "launcher", executable, launcher: launchedAs } satisfies ReleaseInstall)
    : ({ kind: "runtime", executable } satisfies ReleaseInstall);
});
