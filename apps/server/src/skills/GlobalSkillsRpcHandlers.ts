import {
  GLOBAL_SKILLS_WS_METHODS,
  GlobalSkillsRpcError,
  WsGlobalSkillsRpcGroup,
} from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import { RpcInstrumentation } from "../observability/RpcInstrumentation.ts";
import type * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import type * as ServerSettings from "../serverSettings.ts";
import type * as ProcessRunner from "../processRunner.ts";
import { makeGlobalSkills } from "./GlobalSkills.ts";
import { makeSkillInstaller } from "./SkillInstaller.ts";
import type { SkillSourceError } from "./SkillRepository.ts";

const group = WsGlobalSkillsRpcGroup.middleware(RpcInstrumentation);

const logSource = (error: SkillSourceError) =>
  Effect.logWarning("Skill source failed", { reason: error.reason, cause: error.cause });
const sourceError = (message: string) => (error: SkillSourceError) =>
  new GlobalSkillsRpcError({ message, reason: error.reason });

export function makeGlobalSkillsRpcLayer(
  globalSkillsDir: string,
  settings: ServerSettings.ServerSettingsService["Service"],
  providers: ProviderRegistry.ProviderRegistry["Service"],
  runner: ProcessRunner.ProcessRunner["Service"],
) {
  const installer = makeSkillInstaller({ globalSkillsDir, runner });
  const scan = Effect.fn("GlobalSkills.rescan")(function* () {
    const current = yield* settings.getSettings;
    const skills = makeGlobalSkills({
      globalSkillsDir,
      disabled: Effect.succeed(current.disabledGlobalSkills),
    });
    if (providers.rescanGlobalSkills === undefined) {
      return yield* new GlobalSkillsRpcError({ message: "Global skill refresh is unavailable." });
    }
    yield* providers.rescanGlobalSkills;
    return { globalSkillsDir: skills.globalSkillsDir, skills: yield* skills.list() };
  });
  const remove = Effect.fn("GlobalSkills.removeAndRescan")(function* (name: string) {
    const skills = makeGlobalSkills({ globalSkillsDir, disabled: Effect.succeed([]) });
    yield* skills.remove(name);
    return yield* scan();
  });
  const origins = Effect.fn("GlobalSkills.origins")(function* (checkUpdates: boolean) {
    // Opening the list also picks up folders that were added or removed by hand.
    if (!checkUpdates) yield* scan();
    return yield* installer.origins(checkUpdates);
  });
  const install = Effect.fn("GlobalSkills.installAndRescan")(function* (
    request: Parameters<typeof installer.install>[0],
  ) {
    yield* installer.install(request);
    return yield* scan();
  });
  return group.toLayer(
    group.of({
      [GLOBAL_SKILLS_WS_METHODS.globalRemove]: ({ name }) =>
        remove(name).pipe(
          Effect.mapError(
            () => new GlobalSkillsRpcError({ message: "Could not remove global skill." }),
          ),
        ),
      [GLOBAL_SKILLS_WS_METHODS.globalRescan]: () =>
        scan().pipe(
          Effect.mapError(
            () => new GlobalSkillsRpcError({ message: "Could not rescan global skills." }),
          ),
        ),
      [GLOBAL_SKILLS_WS_METHODS.globalOrigins]: ({ checkUpdates }) =>
        origins(checkUpdates).pipe(
          Effect.mapError(
            () => new GlobalSkillsRpcError({ message: "Could not read where skills came from." }),
          ),
        ),
      [GLOBAL_SKILLS_WS_METHODS.globalInspect]: ({ source }) =>
        installer
          .inspect(source)
          .pipe(Effect.tapError(logSource), Effect.mapError(sourceError("Could not read skills."))),
      [GLOBAL_SKILLS_WS_METHODS.globalInstall]: (request) =>
        install(request).pipe(
          Effect.tapError((error) =>
            error._tag === "SkillSourceError" ? logSource(error) : Effect.void,
          ),
          Effect.mapError((error) =>
            error._tag === "SkillSourceError"
              ? sourceError("Could not install skills.")(error)
              : new GlobalSkillsRpcError({
                  message: "Could not install skills.",
                  reason: "failed",
                }),
          ),
        ),
    }),
  );
}
