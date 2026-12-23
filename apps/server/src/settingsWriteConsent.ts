import type { ServerSettings } from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import { withDisposableStamp } from "./hub/disposable/disposableSwitch.ts";

/** Run person-only transition checks on every committed settings write. */
export const withSettingsWriteConsent =
  <E, R>(update: (current: ServerSettings) => Effect.Effect<ServerSettings, E, R>) =>
  (current: ServerSettings) =>
    withDisposableStamp(update)(current);
