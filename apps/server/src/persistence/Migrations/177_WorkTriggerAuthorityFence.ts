import * as Effect from "effect/Effect";
import {
  fenceWorkTriggerRollback,
  hasPersistedWorkTriggers,
} from "../reconcileNtpoMigrationIds.ts";

export default Effect.gen(function* () {
  if (yield* hasPersistedWorkTriggers()) yield* fenceWorkTriggerRollback();
});
