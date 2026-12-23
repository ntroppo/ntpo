import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { NtpoclawFleetSync } from "./FleetSync.ts";

/** Fleet sync for tests whose hosts never confirm ntpoclaw; remote calls still go through. */
export const layerNoFleetSync = Layer.mock(NtpoclawFleetSync)({
  ensure: () => Effect.succeed({ sync: { state: "pending" }, enforcesCeilings: false }),
  reconcile: Effect.void,
});
