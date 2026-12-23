import * as Effect from "effect/Effect";
import * as Path from "effect/Path";

export const NTPO_HOME_DIR_NAME = ".ntpo";

export const resolveNtpoHome = (parent: string): Effect.Effect<string, never, Path.Path> =>
  Effect.gen(function* () {
    const path = yield* Path.Path;
    return path.join(parent, NTPO_HOME_DIR_NAME);
  });
