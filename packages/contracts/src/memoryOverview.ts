import * as Schema from "effect/Schema";
import { EnvironmentId, PositiveInt } from "./baseSchemas.ts";
import { MemoryScope, MemorySpaceId, MemoryUtcTimestamp } from "./memory.ts";

export const MEMORY_OVERVIEW_MAX_ROWS = 2000;

export const MemoryOverviewInput = Schema.Struct({ memorySpaceId: MemorySpaceId });
export type MemoryOverviewInput = typeof MemoryOverviewInput.Type;

/** How many readable memories each device saved in each scope. Conversation memories are left out. */
export const MemoryOverview = Schema.Struct({
  rows: Schema.Array(
    Schema.Struct({
      scope: MemoryScope,
      environmentId: EnvironmentId,
      count: PositiveInt,
      lastSavedAtUtc: MemoryUtcTimestamp,
    }),
  ).check(Schema.isMaxLength(MEMORY_OVERVIEW_MAX_ROWS)),
});
export type MemoryOverview = typeof MemoryOverview.Type;
