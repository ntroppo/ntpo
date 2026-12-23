import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { HubDisposableMachinesPatch, HubDisposableMachinesSaved } from "./disposableMachines.ts";

/**
 * "hub": cloud launches from any device go to the hub's sign-ins. "auto": the least loaded
 * ready holder, as without a hub.
 */
export const HubCloudHolder = Schema.Literals(["hub", "auto"]);
export type HubCloudHolder = typeof HubCloudHolder.Type;

/** Server settings key `hub`, read on the environment that is the hub. */
export const HubSettings = Schema.Struct({
  enabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  connectDevicesHubProxy: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  cloudHolder: HubCloudHolder.pipe(Schema.withDecodingDefault(Effect.succeed("hub" as const))),
  /** "Attach disposable machines": off, with no provisioners, until a person turns it on. */
  attachDisposableMachines: HubDisposableMachinesSaved.pipe(
    Schema.withDecodingDefault(Effect.succeed({})),
  ),
});
export type HubSettings = typeof HubSettings.Type;

export const HubSettingsPatch = Schema.Struct({
  enabled: Schema.optionalKey(Schema.Boolean),
  connectDevicesHubProxy: Schema.optionalKey(Schema.Boolean),
  cloudHolder: Schema.optionalKey(HubCloudHolder),
  /** Merged field by field; a person's session is required to change it. */
  attachDisposableMachines: Schema.optionalKey(HubDisposableMachinesPatch),
});

export const HubServerSettingsFields = {
  hub: HubSettings.pipe(Schema.withDecodingDefault(Effect.succeed({}))),
};
export const HubServerSettingsPatchFields = {
  hub: Schema.optionalKey(HubSettingsPatch),
};
