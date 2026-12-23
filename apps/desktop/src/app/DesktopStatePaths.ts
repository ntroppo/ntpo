import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import {
  DESKTOP_DEV_STATE_DIR_NAME,
  DESKTOP_USERDATA_DIR_NAME,
  PREVIEW_DESKTOP_HOME_DIR_NAME,
  STABLE_DESKTOP_HOME_DIR_NAME,
} from "@ntpo/shared/desktopAppServer";
import { NTPO_HOME_DIR_NAME } from "@ntpo/shared/ntpoHome";
import { usesPreviewDesktopState } from "../updates/updateChannels.ts";

const OTHER_APP_HOME_DIR_NAMES = [".t3"];

export type JoinPath = (first: string, ...segments: string[]) => string;

export { PREVIEW_DESKTOP_HOME_DIR_NAME, STABLE_DESKTOP_HOME_DIR_NAME };

function normalizeConfiguredBaseDir(ntpoHome: Option.Option<string>): Option.Option<string> {
  if (Option.isNone(ntpoHome)) {
    return Option.none();
  }
  const trimmed = ntpoHome.value.trim();
  return trimmed.length > 0 ? Option.some(trimmed) : Option.none();
}

// Resolve symlinks through the nearest existing ancestor, since the home may
// not exist yet; a link into ~/.ntpo must not pass as isolated.
const canonicalPath = Effect.fnUntraced(function* (path: Path.Path, raw: string) {
  const fs = yield* FileSystem.FileSystem;
  const missing: Array<string> = [];
  for (let current = path.resolve(raw); ; current = path.dirname(current)) {
    const real = yield* fs.realPath(current).pipe(Effect.option);
    if (Option.isSome(real)) return path.join(real.value, ...missing.toReversed());
    if (path.dirname(current) === current) return path.resolve(raw);
    missing.push(path.basename(current));
  }
});

export const isIsolatedDesktopBaseDir = Effect.fnUntraced(function* (input: {
  readonly homeDirectory: string;
  readonly baseDir: string;
  readonly platform: NodeJS.Platform;
}) {
  const path = yield* Path.Path;
  if (!path.isAbsolute(input.baseDir)) return false;
  const fold = (value: string) =>
    input.platform === "darwin" || input.platform === "win32" ? value.toLowerCase() : value;
  const baseDir = fold(yield* canonicalPath(path, input.baseDir));
  if (baseDir === fold(yield* canonicalPath(path, input.homeDirectory))) return false;
  for (const dirName of [NTPO_HOME_DIR_NAME, ...OTHER_APP_HOME_DIR_NAMES]) {
    const root = fold(yield* canonicalPath(path, path.join(input.homeDirectory, dirName)));
    if (baseDir === root || baseDir.startsWith(`${root}${path.sep}`)) return false;
  }
  return true;
});

export function resolveDesktopBaseDir(input: {
  readonly homeDirectory: string;
  readonly joinPath: JoinPath;
  readonly ntpoHome: Option.Option<string>;
  readonly isDevelopment: boolean;
  readonly appVersion: string;
}): string {
  return Option.getOrElse(normalizeConfiguredBaseDir(input.ntpoHome), () => {
    if (!input.isDevelopment) {
      return input.joinPath(
        input.homeDirectory,
        NTPO_HOME_DIR_NAME,
        usesPreviewDesktopState(input.appVersion)
          ? PREVIEW_DESKTOP_HOME_DIR_NAME
          : STABLE_DESKTOP_HOME_DIR_NAME,
      );
    }
    return input.joinPath(input.homeDirectory, NTPO_HOME_DIR_NAME);
  });
}

export function resolveDesktopStateDir(input: {
  readonly baseDir: string;
  readonly isDevelopment: boolean;
  readonly joinPath: JoinPath;
  readonly ntpoHome: Option.Option<string>;
}): string {
  const useDevSubdir =
    input.isDevelopment && Option.isNone(normalizeConfiguredBaseDir(input.ntpoHome));
  return input.joinPath(
    input.baseDir,
    useDevSubdir ? DESKTOP_DEV_STATE_DIR_NAME : DESKTOP_USERDATA_DIR_NAME,
  );
}
