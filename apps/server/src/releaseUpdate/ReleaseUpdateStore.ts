import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import { pinnedRuntimeVersionsDir } from "../cloud/pinnedRuntime.ts";
import { isProcessAlive } from "../serverRuntimeState.ts";
import {
  ReleaseFileError,
  ReleaseStateInvalidError,
  ReleaseUpdateBusyError,
} from "./ReleaseUpdateErrors.ts";

export interface ReleaseUpdatePaths {
  readonly root: string;
  readonly lock: string;
  readonly state: string;
  readonly staging: string;
}

export function releaseUpdatePaths(path: Path.Path, baseDir: string): ReleaseUpdatePaths {
  const root = path.join(path.dirname(pinnedRuntimeVersionsDir(path, baseDir)), "update");
  return {
    root,
    lock: path.join(root, "update.lock"),
    state: path.join(root, "state.json"),
    staging: path.join(root, "staging"),
  };
}

export const ReleaseUpdateState = Schema.Struct({
  selected: Schema.String,
  previous: Schema.String,
  archiveSha256: Schema.String,
  restart: Schema.Literals(["pending", "approved"]),
  committedAt: Schema.String,
});
export type ReleaseUpdateState = typeof ReleaseUpdateState.Type;

const StateJson = Schema.fromJsonString(ReleaseUpdateState);
const decodeState = Schema.decodeUnknownOption(StateJson);
const encodeState = Schema.encodeSync(StateJson);

const LockOwnerJson = Schema.fromJsonString(Schema.Struct({ pid: Schema.Number }));
const decodeLockOwner = Schema.decodeUnknownOption(LockOwnerJson);
const encodeLockOwner = Schema.encodeSync(LockOwnerJson);

export const readReleaseUpdateState = Effect.fn("ReleaseUpdate.readState")(function* (
  paths: ReleaseUpdatePaths,
) {
  const fs = yield* FileSystem.FileSystem;
  const exists = yield* fs
    .exists(paths.state)
    .pipe(
      Effect.mapError(
        (cause) => new ReleaseFileError({ stage: "read-state", path: paths.state, cause }),
      ),
    );
  if (!exists) return Option.none<ReleaseUpdateState>();
  const text = yield* fs
    .readFileString(paths.state)
    .pipe(
      Effect.mapError(
        (cause) => new ReleaseFileError({ stage: "read-state", path: paths.state, cause }),
      ),
    );
  const state = decodeState(text);
  if (Option.isNone(state)) return yield* new ReleaseStateInvalidError({ path: paths.state });
  return state;
});

export const writeReleaseUpdateState = Effect.fn("ReleaseUpdate.writeState")(function* (
  paths: ReleaseUpdatePaths,
  state: ReleaseUpdateState,
) {
  const fs = yield* FileSystem.FileSystem;
  const temporary = `${paths.state}.next`;
  yield* fs.writeFileString(temporary, `${encodeState(state)}\n`).pipe(
    Effect.andThen(fs.rename(temporary, paths.state)),
    Effect.mapError(
      (cause) => new ReleaseFileError({ stage: "write-state", path: paths.state, cause }),
    ),
  );
});

const tryCreateLock = (fs: FileSystem.FileSystem, paths: ReleaseUpdatePaths) =>
  fs.writeFileString(paths.lock, `${encodeLockOwner({ pid: process.pid })}\n`, { flag: "wx" }).pipe(
    Effect.as(true),
    Effect.catchTags({
      PlatformError: (cause) =>
        fs.exists(paths.lock).pipe(
          Effect.flatMap((held) =>
            held
              ? Effect.succeed(false)
              : Effect.fail(new ReleaseFileError({ stage: "lock", path: paths.lock, cause })),
          ),
          Effect.mapError((error) =>
            error._tag === "PlatformError"
              ? new ReleaseFileError({ stage: "lock", path: paths.lock, cause: error })
              : error,
          ),
        ),
    }),
  );

const acquireLock = Effect.fn("ReleaseUpdate.acquireLock")(function* (paths: ReleaseUpdatePaths) {
  const fs = yield* FileSystem.FileSystem;
  yield* fs
    .makeDirectory(paths.root, { recursive: true })
    .pipe(
      Effect.mapError((cause) => new ReleaseFileError({ stage: "lock", path: paths.root, cause })),
    );
  if (yield* tryCreateLock(fs, paths)) return;
  const owner = yield* fs.readFileString(paths.lock).pipe(
    Effect.map((text) => decodeLockOwner(text.trim())),
    Effect.orElseSucceed(() => Option.none<{ readonly pid: number }>()),
  );
  if (Option.isNone(owner)) return yield* new ReleaseUpdateBusyError({ path: paths.lock });
  if (isProcessAlive(owner.value.pid)) {
    return yield* new ReleaseUpdateBusyError({ path: paths.lock, pid: owner.value.pid });
  }
  yield* fs
    .remove(paths.lock, { force: true })
    .pipe(
      Effect.mapError((cause) => new ReleaseFileError({ stage: "lock", path: paths.lock, cause })),
    );
  if (!(yield* tryCreateLock(fs, paths))) {
    return yield* new ReleaseUpdateBusyError({ path: paths.lock });
  }
});

export const withReleaseUpdateLock = Effect.fn("ReleaseUpdate.withLock")(function* <A, E, R>(
  paths: ReleaseUpdatePaths,
  effect: Effect.Effect<A, E, R>,
) {
  const fs = yield* FileSystem.FileSystem;
  return yield* Effect.acquireUseRelease(
    acquireLock(paths),
    () => effect,
    () => fs.remove(paths.lock, { force: true }).pipe(Effect.ignore),
  );
});
