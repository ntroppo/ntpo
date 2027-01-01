import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

/**
 * `keepAwakeWhileAgentsWork` is the on/off switch older clients and servers know.
 * The other two only widen it, so an older client can still turn all of it off.
 */
export const KeepAwakeSettingsFields = {
  keepAwakeWhileAgentsWork: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  keepAwakeAlways: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  keepDisplayAwake: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
};

export const KeepAwakeSettingsPatchFields = {
  keepAwakeWhileAgentsWork: Schema.optionalKey(Schema.Boolean),
  keepAwakeAlways: Schema.optionalKey(Schema.Boolean),
  keepDisplayAwake: Schema.optionalKey(Schema.Boolean),
};

export type KeepAwakeMode = "off" | "working" | "always";

export function keepAwakeMode(settings: {
  readonly keepAwakeWhileAgentsWork: boolean;
  readonly keepAwakeAlways: boolean;
}): KeepAwakeMode {
  if (!settings.keepAwakeWhileAgentsWork) return "off";
  return settings.keepAwakeAlways ? "always" : "working";
}
