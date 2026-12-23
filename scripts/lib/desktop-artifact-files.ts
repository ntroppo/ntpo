import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type { PlatformError } from "effect/PlatformError";

export const copyPackagedArtifact = Effect.fn("release.copyPackagedArtifact")(function* (
  source: string,
  destination: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const copy = Effect.fn("release.copyArtifactEntry")(function* (
    from: string,
    to: string,
  ): Effect.fn.Return<void, PlatformError> {
    const stat = yield* fs.lstat(from);
    if (stat.type === "SymbolicLink") {
      yield* fs.symlink(yield* fs.readLink(from), to);
    } else if (stat.type === "Directory") {
      yield* fs.makeDirectory(to);
      for (const entry of yield* fs.readDirectory(from)) {
        yield* copy(path.join(from, entry), path.join(to, entry));
      }
      yield* fs.chmod(to, stat.mode & 0o7777);
    } else {
      yield* fs.copy(from, to);
    }
  });
  yield* copy(source, destination);
});
