import { NTPO_PROJECT_FILE_NAME, type ServerSettings } from "@ntpo/contracts";
import {
  resolveProjectScriptConfiguration,
  resolveProjectSetupScriptConfiguration,
} from "@ntpo/shared/projectScripts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as NtpoProjectFileLoader from "./NtpoProjectFileLoader.ts";

export const makeSetupScriptResolver = Effect.gen(function* () {
  const loader = yield* NtpoProjectFileLoader.NtpoProjectFileLoader;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return Effect.fn("resolveSetupProjectScripts")(function* (
    settings: ServerSettings,
    project: Parameters<typeof resolveProjectScriptConfiguration>[1] & {
      readonly workspaceRoot: string;
    },
    cwd: string,
  ) {
    const { scripts, source } = resolveProjectScriptConfiguration(settings, project);
    if (source !== "unconfigured") return scripts;
    // An invalid branch file must not silently run the root checkout's different command.
    const hasCheckoutFile =
      cwd === project.workspaceRoot || (yield* fs.exists(path.join(cwd, NTPO_PROJECT_FILE_NAME)));
    const file = yield* loader.load(hasCheckoutFile ? cwd : project.workspaceRoot);
    return resolveProjectSetupScriptConfiguration({ scripts, source }, Option.getOrNull(file))
      .scripts;
  });
});
