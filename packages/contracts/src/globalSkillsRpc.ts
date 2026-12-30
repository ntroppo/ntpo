import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";
import * as RpcGroup from "effect/rpc/RpcGroup";
import { EnvironmentAuthorizationError } from "./auth.ts";
import { ServerProviderSkill } from "./server.ts";

export const GLOBAL_SKILLS_WS_METHODS = {
  globalRemove: "skills.globalRemove",
  globalRescan: "skills.globalRescan",
  globalOrigins: "skills.globalOrigins",
  globalInspect: "skills.globalInspect",
  globalInstall: "skills.globalInstall",
} as const;
export class GlobalSkillsRpcError extends Schema.TaggedError<GlobalSkillsRpcError>()(
  "GlobalSkillsRpcError",
  {
    message: Schema.String,
    /** Why a skill source failed; plain text, so a reason from a newer server still decodes. */
    reason: Schema.optionalKey(Schema.String),
  },
) {}

export const GlobalSkillOrigin = Schema.Struct({
  name: Schema.String,
  kind: Schema.Literals(["github", "folder"]),
  /** `owner/repository`, or the folder on the machine that runs the server. */
  location: Schema.String,
  /** What to inspect again for a newer version; absent for folders. */
  source: Schema.optionalKey(Schema.String),
  update: Schema.Literals(["none", "available", "unknown"]),
});
export type GlobalSkillOrigin = typeof GlobalSkillOrigin.Type;

export const SkillSourceFile = Schema.Struct({
  path: Schema.String,
  kind: Schema.Literals(["document", "executable", "other"]),
});
export type SkillSourceFile = typeof SkillSourceFile.Type;

export const SkillSourceEntry = Schema.Struct({
  /** Folder of the skill inside the source; empty when the source is the skill. */
  path: Schema.String,
  /** The ntpo skill name it installs as. */
  name: Schema.String,
  displayName: Schema.String,
  description: Schema.optionalKey(Schema.String),
  /** `taken`: another skill has the folder name. `blocked`: it holds links or too many files. */
  status: Schema.Literals(["new", "installed", "update", "taken", "blocked"]),
  counts: Schema.Struct({
    document: Schema.Number,
    executable: Schema.Number,
    other: Schema.Number,
  }),
  /** Executables first; shorter than the counts when the skill has many files. */
  files: Schema.Array(SkillSourceFile),
  /** Its files on GitHub at the inspected commit. */
  url: Schema.optionalKey(Schema.String),
});
export type SkillSourceEntry = typeof SkillSourceEntry.Type;

export const SkillSourceContents = Schema.Struct({
  source: Schema.String,
  kind: Schema.Literals(["github", "folder"]),
  /** The inspected commit; installing with it installs exactly what was shown. */
  revision: Schema.optionalKey(Schema.String),
  skills: Schema.Array(SkillSourceEntry),
  truncated: Schema.Boolean,
});
export type SkillSourceContents = typeof SkillSourceContents.Type;
const errors = Schema.Union([GlobalSkillsRpcError, EnvironmentAuthorizationError]);
const result = Schema.Struct({
  globalSkillsDir: Schema.String,
  skills: Schema.Array(ServerProviderSkill),
});
/** rpc.ts adds scope authorization, which lives there, when it publishes WsGlobalSkillsRpcGroup. */
export const GlobalSkillsRpcs = RpcGroup.make(
  Rpc.make(GLOBAL_SKILLS_WS_METHODS.globalRemove, {
    payload: Schema.Struct({ name: Schema.String }),
    success: result,
    error: errors,
  }),
  Rpc.make(GLOBAL_SKILLS_WS_METHODS.globalRescan, {
    payload: Schema.Struct({}),
    success: result,
    error: errors,
  }),
  Rpc.make(GLOBAL_SKILLS_WS_METHODS.globalOrigins, {
    payload: Schema.Struct({ checkUpdates: Schema.Boolean }),
    success: Schema.Array(GlobalSkillOrigin),
    error: errors,
  }),
  Rpc.make(GLOBAL_SKILLS_WS_METHODS.globalInspect, {
    payload: Schema.Struct({ source: Schema.String }),
    success: SkillSourceContents,
    error: errors,
  }),
  Rpc.make(GLOBAL_SKILLS_WS_METHODS.globalInstall, {
    payload: Schema.Struct({
      source: Schema.String,
      revision: Schema.optionalKey(Schema.String),
      paths: Schema.Array(Schema.String),
    }),
    success: result,
    error: errors,
  }),
);
