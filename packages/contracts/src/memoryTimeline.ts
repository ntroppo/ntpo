import * as Schema from "effect/Schema";
import { EnvironmentId, PositiveInt } from "./baseSchemas.ts";
import { ScopedThreadRef } from "./environment.ts";
import { MemoryItem, MemoryScope, MemorySpaceId } from "./memory.ts";

export const MEMORY_TIMELINE_MAX_ITEMS = 100;
export const MEMORY_TIMELINE_QUERY_MAX_CHARS = 200;

export const MemoryTimelineInput = Schema.Struct({
  memorySpaceId: MemorySpaceId,
  scope: Schema.optionalKey(MemoryScope),
  savedBy: Schema.optionalKey(EnvironmentId),
  /** Only memories first saved from this conversation. */
  origin: Schema.optionalKey(ScopedThreadRef),
  /** Matches anywhere in the text, ignoring the case of Latin letters. */
  query: Schema.optionalKey(
    Schema.String.check(Schema.isMaxLength(MEMORY_TIMELINE_QUERY_MAX_CHARS)),
  ),
  limit: PositiveInt.check(Schema.isLessThanOrEqualTo(MEMORY_TIMELINE_MAX_ITEMS)),
  cursor: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(200))),
});
export type MemoryTimelineInput = typeof MemoryTimelineInput.Type;

/**
 * Memories of every project, newest first. Held memories have no time of their own and come first;
 * a forgotten one is placed when it was forgotten. Conversation memories are left out.
 */
export const MemoryTimeline = Schema.Struct({
  items: Schema.Array(MemoryItem).check(Schema.isMaxLength(MEMORY_TIMELINE_MAX_ITEMS)),
  nextCursor: Schema.NullOr(Schema.String),
});
export type MemoryTimeline = typeof MemoryTimeline.Type;
