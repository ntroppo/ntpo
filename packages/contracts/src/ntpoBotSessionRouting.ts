import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { NtpoBotAlerts } from "./channelBotAttention.ts";
import { ModelSelection } from "./modelSelection.ts";

const routing = Schema.Literals(["session", "reception"]);
export const NtpoBotSettingsFields = {
  ntpoBotAlerts: NtpoBotAlerts.pipe(
    Schema.withDecodingDefault(Effect.succeed("needs_you" as const)),
  ),
  ntpoBotResultsOnly: Schema.optionalKey(Schema.Boolean),
  ntpoBotModelSelection: Schema.NullOr(ModelSelection).pipe(
    Schema.withDecodingDefault(Effect.succeed(null)),
  ),
  ntpoBotSessionRouting: routing.pipe(
    Schema.withDecodingDefault(Effect.succeed("session" as const)),
  ),
};
export const NtpoBotSettingsPatchFields = {
  ntpoBotAlerts: Schema.optionalKey(NtpoBotAlerts),
  ntpoBotResultsOnly: Schema.optionalKey(Schema.Boolean),
  ntpoBotModelSelection: Schema.optionalKey(Schema.NullOr(ModelSelection)),
  ntpoBotSessionRouting: Schema.optionalKey(routing),
};
