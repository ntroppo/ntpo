import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

/**
 * Moves a file or folder that an older build wrote under its pre-ntpo name to the current name.
 * Nothing moves when the current name already exists, so a later write is never replaced; a
 * failed move leaves the old one where it was and is tried again next time.
 */
export const carryRenamedPath = Effect.fn("carryRenamedPath")(
  function* (previous: string, next: string) {
    const fs = yield* FileSystem.FileSystem;
    if (!(yield* fs.exists(previous)) || (yield* fs.exists(next))) return;
    yield* fs.rename(previous, next);
  },
  (effect) =>
    effect.pipe(
      Effect.catch((cause) =>
        Effect.logWarning("Could not move a file from its pre-ntpo name; it stays in place.", {
          cause,
        }),
      ),
    ),
);
