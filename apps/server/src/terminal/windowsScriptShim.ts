import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

const SHIM_SCRIPT = /"%(?:~dp0|dp0%)\\?([^"%]+\.(?:c|m)?js)"/iu;

/**
 * The script behind an npm or pnpm `.cmd`, to run with Node directly: cmd.exe would reinterpret
 * the quotes and line breaks of a message passed through it.
 */
export const windowsShimScript = Effect.fn("terminal.windowsShimScript")(function* (shim: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const text = yield* fileSystem.readFileString(shim).pipe(Effect.orElseSucceed(() => ""));
  const script = SHIM_SCRIPT.exec(text)?.[1];
  return script === undefined ? null : path.resolve(path.dirname(shim), script);
});
