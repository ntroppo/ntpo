import * as M from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import type * as SqlClient from "effect/sql/SqlClient";
import { memoryStableUuid } from "./MemoryService.ts";
import * as SourceScan from "./memorySourceScan.ts";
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

interface SummaryProgress {
  readonly watermark: number | null;
  readonly consolidated: number | null;
  readonly consolidatedAt: number | null;
}

const consolidationDue = (now: number, firstMessageAt: number, progress: SummaryProgress) =>
  now - (progress.consolidatedAt ?? firstMessageAt) >= 86_400_000;

export const selectSummaryRange = (
  now: number,
  firstMessageAt: number,
  progress: SummaryProgress,
  reusable: boolean,
) => {
  const consolidated = progress.consolidated ?? 0;
  const watermark = Math.max(progress.watermark ?? 0, consolidated);
  if (!consolidationDue(now, firstMessageAt, progress))
    return { mode: "summary", fromSequence: watermark } as const;
  return { mode: "consolidate", fromSequence: reusable ? watermark : consolidated } as const;
};

interface SummaryTarget {
  readonly thread: M.ScopedThreadRef;
  readonly space: string;
  readonly memoryId: M.MemoryId;
}

const readSummaryProgress = (
  sql: SqlClient.SqlClient,
  { thread, space, memoryId }: SummaryTarget,
) =>
  sql<SummaryProgress>`SELECT
    max(CASE WHEN kind='summary' THEN json_extract(metadata_json,'$.sourceWatermark.throughSequence') END) AS watermark,
    max(CASE WHEN kind='consolidate' THEN json_extract(metadata_json,'$.sourceWatermark.throughSequence') END) AS consolidated,
    max(CASE WHEN kind='consolidate' AND json_extract(metadata_json,'$.sourceWatermark.throughSequence')>=coalesce(json_extract(metadata_json,'$.observedThroughSequence'),0)
      THEN json_extract(metadata_json,'$.completedAt') END) AS consolidatedAt
    FROM memory_outbox WHERE kind IN ('summary','consolidate') AND status='completed'
    AND space=${space} AND memory_id=${memoryId}
    AND json_extract(metadata_json,'$.sourceThread.environmentId')=${thread.environmentId}
    AND json_extract(metadata_json,'$.sourceThread.threadId')=${thread.threadId}`.pipe(
    Effect.map(([row]) => row ?? { watermark: null, consolidated: null, consolidatedAt: null }),
  );

// A completed call may have produced nothing durable, leaving an older summary in place.
const storedSummaryThrough = (
  sql: SqlClient.SqlClient,
  { thread, space, memoryId }: SummaryTarget,
) => {
  const rows = space.startsWith("_local:")
    ? sql<{
        through: number | null;
      }>`SELECT json_extract(o.metadata_json,'$.provenance.sourceWatermark.throughSequence') AS through
      FROM memory_outbox o JOIN memory_payloads p ON p.space=o.space AND p.payload_ref=o.payload_ref
      WHERE o.id=${`local:${thread.environmentId}:${thread.environmentId}:${thread.threadId}:summary`}
      AND o.space=${space} AND o.memory_id=${memoryId} AND o.status!='cancelled'
      AND json_extract(o.metadata_json,'$.provenance.sourceThread.environmentId')=${thread.environmentId}
      AND json_extract(o.metadata_json,'$.provenance.sourceThread.threadId')=${thread.threadId}`
    : sql<{
        through: number | null;
      }>`SELECT json_extract(r.provenance_json,'$.sourceWatermark.throughSequence') AS through
      FROM memory_items i JOIN memory_revisions r ON r.space=i.space AND r.memory_id=i.memory_id AND r.revision_id=json_extract(i.heads_json,'$[0]')
      JOIN memory_payloads p ON p.space=r.space AND p.payload_ref=r.payload_ref
      WHERE i.space=${space} AND i.memory_id=${memoryId} AND json_array_length(i.heads_json)=1
      AND json_extract(r.provenance_json,'$.sourceThread.environmentId')=${thread.environmentId}
      AND json_extract(r.provenance_json,'$.sourceThread.threadId')=${thread.threadId}`;
  return rows.pipe(Effect.map(([row]) => row?.through ?? 0));
};

const readSummaryRange = Effect.fn("MemoryWorker.readSummaryRange")(function* (
  sql: SqlClient.SqlClient,
  target: SummaryTarget,
  now: number,
  firstMessageAt: number,
) {
  const progress = yield* readSummaryProgress(sql, target);
  const consolidated = progress.consolidated ?? 0;
  const watermark = progress.watermark ?? 0;
  const reusable =
    consolidationDue(now, firstMessageAt, progress) &&
    watermark > consolidated &&
    (yield* storedSummaryThrough(sql, target)) === watermark &&
    !(yield* sql`SELECT 1 FROM orchestration_events WHERE application_event_version=2
      AND aggregate_kind='thread' AND stream_id=${target.thread.threadId} AND sequence>${watermark}
      AND event_type='run.updated' AND json_extract(payload_json,'$.status')='rolled_back' LIMIT 1`)
      .length;
  return { ...selectSummaryRange(now, firstMessageAt, progress, reusable), consolidated };
});

const summaryWork = (
  target: SummaryTarget,
  mode: "summary" | "consolidate",
  fromSequence: number,
  sourceWatermark: M.MemorySourceWatermark,
  modelSelection: M.MemoryModelSelection,
) => {
  const { thread, space, memoryId } = target;
  const id = `${thread.environmentId}:${thread.threadId}:${sourceWatermark.throughSequence}:v1:${mode}`;
  return {
    id,
    space,
    memoryId,
    kind: mode,
    status: "pending",
    payloadRef: null,
    attempt: 0,
    nextAttemptAt: 0,
    claimedBy: null,
    claimedUntil: null,
    metadata: {
      kind: "summary",
      sourceThread: thread,
      fromSequence,
      observedThroughSequence: sourceWatermark.throughSequence,
      sourceWatermark,
      memoryId,
      ...summaryIds(id),
      modelSelection,
    },
  } satisfies Store.MemoryWork;
};

export const summaryIds = (id: string) => ({
  operationId: M.MemoryOperationId.make(memoryStableUuid(`${id}:operation`)),
  revisionId: M.MemoryRevisionId.make(memoryStableUuid(`${id}:revision`)),
});

// Queued work may outlive the payload that allowed catch-up to skip the prefix.
export const recheckSummaryRange = Effect.fn("MemoryWorker.recheckSummaryRange")(function* (
  sql: SqlClient.SqlClient,
  target: SummaryTarget,
  fromSequence: number,
  previous: M.MemoryPayload | undefined,
) {
  if (previous && (yield* storedSummaryThrough(sql, target)) === fromSequence) return fromSequence;
  const { consolidated } = yield* readSummaryProgress(sql, target);
  return Math.min(fromSequence, consolidated ?? 0);
});

export const planSummaryWork = Effect.fn("MemoryWorker.planSummaryWork")(function* (
  sql: SqlClient.SqlClient,
  {
    thread,
    space,
    modelSelection,
    now,
    row,
  }: {
    readonly thread: M.ScopedThreadRef;
    readonly space: string;
    readonly modelSelection: M.MemoryModelSelection;
    readonly now: number;
    readonly row: { readonly sequence: number; readonly event_id: string };
  },
) {
  const [first] = yield* sql<{ event_id: string; occurred_at: string }>`
    SELECT event_id,occurred_at FROM orchestration_events WHERE application_event_version=2
    AND aggregate_kind='thread' AND stream_id=${thread.threadId} AND event_type='message.updated'
    AND sequence<=${row.sequence} ORDER BY sequence LIMIT 1`;
  if (!first) return null;
  const memoryId = M.MemoryId.make(
    memoryStableUuid(`${thread.environmentId}:${thread.threadId}:summary`),
  );
  const target = { thread, space, memoryId };
  const { mode, fromSequence, consolidated } = yield* readSummaryRange(
    sql,
    target,
    now,
    Date.parse(first.occurred_at),
  );
  // A fully summarized run still needs its daily promotion pass and completion clock.
  if (fromSequence > row.sequence) return null;
  if (mode !== "consolidate" || fromSequence === consolidated) {
    const delta = yield* sql`SELECT 1 FROM orchestration_events WHERE application_event_version=2
      AND aggregate_kind='thread' AND stream_id=${thread.threadId} AND event_type='message.updated'
      AND sequence>${fromSequence} AND sequence<=${row.sequence} LIMIT 1`;
    if (!delta.length) return null;
  }
  return summaryWork(
    target,
    mode,
    fromSequence,
    {
      fromEventId: M.EventId.make(first.event_id),
      toEventId: M.EventId.make(row.event_id),
      throughSequence: row.sequence,
    },
    modelSelection,
  );
});

export const summaryEvidenceValid = Effect.fn("MemoryWorker.summaryEvidenceValid")(function* (
  sql: SqlClient.SqlClient,
  thread: M.ScopedThreadRef,
  records: ReadonlyArray<M.MemorySuppressionRecord>,
  payload: M.MemoryPayload,
) {
  // One pass over the source serves every evidence entry.
  let scan: SourceScan.SourceScan | undefined;
  for (const evidence of payload.evidence) {
    if (evidence.origin === "model") continue;
    if (
      !evidence.sourceThread ||
      !evidence.watermark ||
      evidence.sourceThread.environmentId !== thread.environmentId ||
      evidence.sourceThread.threadId !== thread.threadId
    )
      return false;
    const ids = [...new Set(evidence.messageIds)];
    if (
      records.some(
        (r) =>
          r.kind === "sourceExclusion" &&
          r.exclusion.sourceThread.environmentId === thread.environmentId &&
          r.exclusion.sourceThread.threadId === thread.threadId &&
          r.exclusion.messageIds.some((id) => ids.includes(id)),
      )
    )
      return false;
    scan ??= yield* SourceScan.scanWholeSource(sql, thread.threadId);
    const through = evidence.watermark.throughSequence;
    const eligible = SourceScan.eligibleSourceMessages(scan, { ids: new Set(ids) }).filter(
      (message) => message.sequence <= through,
    );
    if (eligible.length !== ids.length) return false;
  }
  return payload.evidence.some((e) => e.origin !== "model" && e.messageIds.length > 0);
});
