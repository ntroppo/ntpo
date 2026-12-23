import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

export const NTPO_SKILL_SCOPE = "ntpo";
export const NTPO_SKILL_NAME_PREFIX = "ntpo:";
export const isNtpoSkillName = (name: string): boolean => name.startsWith(NTPO_SKILL_NAME_PREFIX);

export const NtpoGlobalSkillSettingsFields = {
  disabledGlobalSkills: Schema.Array(Schema.String).pipe(
    Schema.withDecodingDefault(Effect.succeed([])),
  ),
};
export const NtpoGlobalSkillSettingsPatchFields = {
  disabledGlobalSkills: Schema.optionalKey(Schema.Array(Schema.String)),
};
