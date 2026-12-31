import * as Effect from "effect/Effect";
import type * as SqlClient from "effect/sql/SqlClient";
import type * as Store from "./MemoryStore.ts";

export const memoryRetryDelay = (attempt: number) =>
  [5000, 30000, 120000][Math.max(0, attempt - 1)] ?? 600000;
/** A rejected output repeats on retry; past this the work fails until the thread's next run. */
export const MEMORY_GENERATION_MAX_ATTEMPTS = 2;
/** A storage failure can follow a paid generation, so every retry may spend tokens again. */
export const MEMORY_STORAGE_MAX_ATTEMPTS = 5;

const attemptLimits: Readonly<Record<string, number>> = {
  generation_failed: MEMORY_GENERATION_MAX_ATTEMPTS,
  storage_failed: MEMORY_STORAGE_MAX_ATTEMPTS,
  unavailable: Number.POSITIVE_INFINITY,
  route_unavailable: Number.POSITIVE_INFINITY,
};

/** When failed summary work runs again, or null when it stays failed. */
export const summaryRetryAt = (code: string, attempt: number, now: number, held = false) =>
  held || attempt < (attemptLimits[code] ?? 0) ? now + memoryRetryDelay(attempt) : null;

/** A bounded chunk can stop short of its run's end; only the recovery scan queues the rest. */
export const leavesSourceBehind = ({ metadata }: Pick<Store.MemoryWork, "metadata">) =>
  metadata.kind === "summary" &&
  metadata.sourceWatermark.throughSequence <
    (metadata.observedThroughSequence ?? metadata.sourceWatermark.throughSequence);

/**
 * Whether a scheduled task's prompt started the run and nobody else wrote in the unsummarized
 * range. Another message there keeps the run, since its own summary may have been skipped.
 */
export const isScheduledOnlySource = (
  sql: SqlClient.SqlClient,
  input: {
    readonly threadId: string;
    readonly userMessageId: string;
    readonly afterSequence: number;
    readonly throughSequence: number;
  },
) =>
  sql<{ scheduled: number | null; other: number | null }>`SELECT
      max(json_extract(payload_json,'$.id')=${input.userMessageId} AND json_extract(payload_json,'$.scheduledTaskId') IS NOT NULL) AS scheduled,
      max(json_extract(payload_json,'$.scheduledTaskId') IS NULL) AS other
      FROM orchestration_events WHERE application_event_version=2 AND aggregate_kind='thread' AND stream_id=${input.threadId} AND event_type='message.updated' AND sequence>${input.afterSequence} AND sequence<=${input.throughSequence} AND json_extract(payload_json,'$.role')='user'`.pipe(
    Effect.map((rows) => rows[0]?.scheduled === 1 && rows[0].other === 0),
  );
