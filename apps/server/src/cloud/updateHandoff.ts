import { DESKTOP_UPDATE_RESTART_MARKER_FILE } from "@ntpo/contracts";
import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";
import * as RuntimeDrain from "../runtimeDrain.ts";
import {
  SERVICE_STATE_FILE,
  SERVICE_STOP_MARKER_FILE,
  serviceStateHasPendingUpdate,
} from "./serviceProtocol.ts";

const DESKTOP_UPDATE_RESTART_MARKER_TTL = Duration.minutes(1);

export const pendingServiceUpdateExists = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const runtimeDir = path.join(config.baseDir, "runtime");
  const stateText = yield* fs
    .readFileString(path.join(runtimeDir, SERVICE_STATE_FILE))
    .pipe(Effect.option);
  return Option.isSome(stateText) && serviceStateHasPendingUpdate(stateText.value);
});

export const pendingUpdateHandoffExists = Effect.gen(function* () {
  if (!(yield* pendingServiceUpdateExists)) {
    return false;
  }
  const config = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const runtimeDir = path.join(config.baseDir, "runtime");
  const stopping = yield* fs
    .exists(path.join(runtimeDir, SERVICE_STOP_MARKER_FILE))
    .pipe(Effect.orElseSucceed(() => false));
  return !stopping;
});

const desktopUpdateRestartMarkerPath = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const path = yield* Path.Path;
  return path.join(config.baseDir, "runtime", DESKTOP_UPDATE_RESTART_MARKER_FILE);
});

/** Leaves the marker in place, so every shutdown phase can check it. */
export const desktopUpdateRestartMarkerActive = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const marker = yield* fs.stat(yield* desktopUpdateRestartMarkerPath).pipe(Effect.option);
  const writtenAt = Option.flatMap(marker, (info) => info.mtime);
  if (Option.isNone(writtenAt)) return false;
  const now = yield* Clock.currentTimeMillis;
  return now - writtenAt.value.getTime() < Duration.toMillis(DESKTOP_UPDATE_RESTART_MARKER_TTL);
});

// Reading consumes it, so shutdown checks it first.
export const desktopUpdateRestartPending = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const active = yield* desktopUpdateRestartMarkerActive;
  yield* fs.remove(yield* desktopUpdateRestartMarkerPath).pipe(Effect.ignore);
  return active;
});

export const serviceRestartPending = Effect.gen(function* () {
  return (yield* desktopUpdateRestartMarkerActive) || (yield* pendingUpdateHandoffExists);
});

/** Consumes the restart marker file, so it records the restart for terminals that stop later. */
export const claimServiceRestart = Effect.gen(function* () {
  if (!(yield* desktopUpdateRestartPending) && !(yield* pendingUpdateHandoffExists)) return false;
  const restartMarker = yield* Effect.serviceOption(RuntimeDrain.RuntimeRestartMarker);
  if (Option.isSome(restartMarker)) yield* restartMarker.value.markRestart;
  return true;
});
