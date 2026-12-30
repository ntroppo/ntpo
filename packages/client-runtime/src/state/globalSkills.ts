import { GLOBAL_SKILLS_WS_METHODS } from "@ntpo/contracts";
import { Atom } from "effect/reactivity";
import type { EnvironmentRegistry } from "../connection/registry.ts";
import { createEnvironmentRpcCommand, createEnvironmentRpcQueryAtomFamily } from "./runtime.ts";

export function createGlobalSkillsEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    remove: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:skills:remove",
      tag: GLOBAL_SKILLS_WS_METHODS.globalRemove,
    }),
    rescan: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:skills:rescan",
      tag: GLOBAL_SKILLS_WS_METHODS.globalRescan,
    }),
    inspect: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:skills:inspect",
      tag: GLOBAL_SKILLS_WS_METHODS.globalInspect,
    }),
    install: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:skills:install",
      tag: GLOBAL_SKILLS_WS_METHODS.globalInstall,
    }),
    origins: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:skills:origins",
      tag: GLOBAL_SKILLS_WS_METHODS.globalOrigins,
      staleTimeMs: 0,
    }),
    updates: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:skills:updates",
      tag: GLOBAL_SKILLS_WS_METHODS.globalOrigins,
      staleTimeMs: 10 * 60_000,
    }),
  };
}
