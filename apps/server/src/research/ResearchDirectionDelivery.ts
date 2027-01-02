import * as ProviderAdapter from "@ntpo/provider-core/server/ProviderAdapter";
import {
  canonicalJson,
  RESEARCH_DIRECTION_HEADER,
  sha256Hex,
} from "@ntpo/shared/researchDirectionContext";
import * as Option from "effect/Option";
import {
  ResearchError,
  type ProjectId,
  type MessageId,
  type ThreadId,
  type RunId,
  type RunAttemptId,
  ResearchDirectionInjection,
  type ResearchDirectionHistoryInput,
} from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type * as SqlClient from "effect/sql/SqlClient";

import { decodeRows, nowIso, isResearchError, storageError } from "./researchRows.ts";

export const directionInjectionHistory = Effect.fn("ResearchDirection.history")(function* (
  sql: SqlClient.SqlClient,
  input: typeof ResearchDirectionHistoryInput.Type,
) {
  return yield* sql`SELECT project_id AS projectId, thread_id AS threadId, run_id AS runId, attempt_id AS attemptId, message_id AS messageId,
    compass_revision AS compassRevision, sha256, byte_length AS byteLength, payload, injected_at AS injectedAt
    FROM research_direction_injections WHERE project_id=${input.projectId} AND thread_id=${input.threadId} AND run_id=${input.runId}
    ORDER BY injected_at,attempt_id,message_id`.pipe(
    Effect.mapError(storageError),
    Effect.flatMap(decodeRows(ResearchDirectionInjection)),
  );
});

export const noDirection = { prefix: "", recordDelivery: Effect.void };

const MAX_TRACKED_THREADS = 256;
const decodeDirection = Schema.decodeEffect(
  Schema.fromJsonString(
    Schema.Struct({
      format: Schema.Literal("ntpo-direction-v1"),
      project: Schema.Struct({ id: Schema.String }),
      revision: Schema.Int,
      goal: Schema.String,
      constraints: Schema.Array(Schema.String),
      instruction: Schema.String,
      decisions: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          question: Schema.String,
          choice: Schema.String,
          rationale: Schema.String,
          rules: Schema.Array(Schema.Json),
        }),
      ).check(Schema.isMaxLength(64)),
    }),
  ),
);

interface DeliveredDirection {
  readonly projectId: ProjectId;
  readonly providerThreadId: string;
  readonly rollbackRequestId: string | undefined;
  readonly compactionId: string | undefined;
  readonly decisions: ReadonlyMap<string, string>;
}

// A new wrapper is constructed per turn. Eviction or server restart safely resends the snapshot.
const delivered = new WeakMap<SqlClient.SqlClient, Map<ThreadId, DeliveredDirection>>();

const directionForTurn = Effect.fn("ResearchDirection.forTurn")(function* (
  sql: SqlClient.SqlClient,
  projectId: ProjectId,
  threadId: ThreadId,
  payload: string,
  turn: ProviderAdapter.ProviderAdapterV2TurnInput,
) {
  const body = yield* decodeDirection(payload.slice(RESEARCH_DIRECTION_HEADER.length + 1));
  if (!body.decisions.length) {
    return { prefix: payload, remember: Effect.sync(() => delivered.get(sql)?.delete(threadId)) };
  }
  const sessions = delivered.get(sql) ?? new Map<ThreadId, DeliveredDirection>();
  delivered.set(sql, sessions);
  const [compaction] = yield* sql<{ turn_item_id: string }>`SELECT turn_item_id
    FROM orchestration_v2_projection_turn_items
    WHERE thread_id=${threadId} AND type='compaction' AND status='completed'
    ORDER BY ordinal DESC, turn_item_id DESC LIMIT 1`;
  const previous = sessions.get(threadId);
  const providerThreadId = turn.providerThread.id;
  const rollbackRequestId = turn.appThread.rollbackRequestId;
  const compactionId = compaction?.turn_item_id;
  const sameContext =
    previous?.projectId === projectId &&
    previous.providerThreadId === providerThreadId &&
    previous.rollbackRequestId === rollbackRequestId &&
    previous.compactionId === compactionId &&
    turn.nativeThreadHasTurns !== false;
  const decisions = new Map<string, string>();
  const retainedIds: string[] = [];
  const changed = body.decisions.filter((decision) => {
    const digest = sha256Hex(canonicalJson(decision));
    decisions.set(decision.id, digest);
    if (!sameContext || previous.decisions.get(decision.id) !== digest) return true;
    retainedIds.push(decision.id);
    return false;
  });
  // A normal V1 block replaces all locks. Only withdrawals need an explicit list of retained IDs.
  const withdrawn = sameContext && [...previous.decisions.keys()].some((id) => !decisions.has(id));
  const prefix =
    retainedIds.length === 0
      ? payload
      : `${RESEARCH_DIRECTION_HEADER}\n${canonicalJson({
          ...body,
          decisions: changed,
          ...(withdrawn ? { retainedIds } : {}),
          instruction: withdrawn
            ? "Replace earlier direction. Lock decisions here and keep prior locks only for retainedIds. If you propose a choice, add one fenced ntpo-decision JSON block."
            : "Update goal and constraints. Keep prior locks and add or replace these decisions by ID. If you propose a choice, add one fenced ntpo-decision JSON block.",
        })}\n`;
  const remember = Effect.sync(() => {
    sessions.delete(threadId);
    sessions.set(threadId, {
      projectId,
      providerThreadId,
      rollbackRequestId,
      compactionId,
      decisions,
    });
    if (sessions.size > MAX_TRACKED_THREADS) {
      const oldest = sessions.keys().next().value;
      if (oldest !== undefined) sessions.delete(oldest);
    }
  });
  return { prefix, remember };
}, Effect.mapError(storageError));

export const prepareDirection = Effect.fn("ResearchDirection.prepare")(function* (
  sql: SqlClient.SqlClient,
  projectId: ProjectId,
  threadId: ThreadId,
  runId: RunId,
  attemptId: RunAttemptId,
  messageId: MessageId,
  outgoingText: string,
  turn?: ProviderAdapter.ProviderAdapterV2TurnInput,
) {
  const admission = yield* sql
    .withTransaction(
      Effect.gen(function* () {
        const [admission] = yield* sql<{
          compass_revision: number;
          sha256: string;
          byte_length: number;
          payload: string;
        }>`SELECT a.compass_revision,a.sha256,a.byte_length,a.payload
      FROM research_direction_admissions a WHERE a.thread_id=${threadId} AND a.message_id=${messageId} AND a.project_id=${projectId}`;
        const [enabled] =
          yield* sql`SELECT 1 FROM research_compass WHERE project_id=${projectId} AND direction_context_enabled=1`;
        if (!enabled && admission)
          return yield* new ResearchError({
            reason: "revision_conflict",
            message:
              "Direction was turned off after admission. Send again without a direction proof.",
          });
        if (!enabled) return undefined;
        if (!admission)
          return yield* new ResearchError({
            reason: "confirmation_required",
            message: "This send has no verified direction preview. Preview and send again.",
          });
        if (
          sha256Hex(admission.payload) !== admission.sha256 ||
          Buffer.byteLength(admission.payload) !== admission.byte_length
        )
          return yield* new ResearchError({
            reason: "storage",
            message: "The stored direction snapshot failed verification.",
          });
        if (admission.byte_length + Buffer.byteLength(outgoingText) > 65536)
          return yield* new ResearchError({
            reason: "too_large",
            message: "The provider prompt and direction exceed 64 KiB.",
          });
        return admission;
      }),
    )
    .pipe(Effect.mapError((cause) => (isResearchError(cause) ? cause : storageError(cause))));
  if (!admission) {
    delivered.get(sql)?.delete(threadId);
    return noDirection;
  }
  const { prefix, remember } = turn
    ? yield* directionForTurn(sql, projectId, threadId, admission.payload, turn)
    : {
        prefix: admission.payload,
        remember: Effect.sync(() => delivered.get(sql)?.delete(threadId)),
      };
  const digest = prefix === admission.payload ? admission.sha256 : sha256Hex(prefix);
  const byteLength = Buffer.byteLength(prefix);
  const recordDelivery = Effect.gen(function* () {
    yield* remember;
    yield* sql`INSERT INTO research_direction_injections (thread_id,run_id,attempt_id,project_id,compass_revision,sha256,byte_length,payload,injected_at,message_id)
      VALUES (${threadId},${runId},${attemptId},${projectId},${admission.compass_revision},${digest},${byteLength},${prefix},${yield* nowIso},${messageId})
      ON CONFLICT(thread_id,run_id,attempt_id,message_id) DO NOTHING`;
  }).pipe(
    Effect.catch((cause) =>
      Effect.logError("Delivered research direction could not be recorded", {
        threadId,
        runId,
        attemptId,
        messageId,
        cause,
      }),
    ),
    Effect.withSpan("ResearchDirection.recordDelivery"),
  );
  return { prefix, recordDelivery };
});

export const isResearchFeedbackMessage = Effect.fn("ResearchFeedback.verifyMessage")(function* (
  sql: Option.Option<SqlClient.SqlClient>,
  threadId: ThreadId,
  message: { id: string; text: string },
) {
  if (!message.id.startsWith("rfeedback_") || Option.isNone(sql)) return false;
  const [record] = yield* sql.value<{
    sha256: string;
  }>`SELECT sha256 FROM research_feedback_dispatches WHERE thread_id=${threadId} AND message_id=${message.id}`;
  if (!record) return false;
  if (record.sha256 !== sha256Hex(message.text))
    return yield* new ResearchError({
      reason: "revision_conflict",
      message: "The review message differs from its dispatch record.",
    });
  return true;
});

export const withResearchDirection = (
  sql: Option.Option<SqlClient.SqlClient>,
  session: ProviderAdapter.ProviderAdapterV2SessionRuntime,
  projectId: ProjectId,
  threadId: ThreadId,
  runId: RunId,
  attemptId: RunAttemptId,
  literalFeedback: boolean,
): ProviderAdapter.ProviderAdapterV2SessionRuntime => ({
  ...session,
  startTurn: Effect.fn("ResearchDirection.submit")(function* (input) {
    if (input.resume) return yield* session.startTurn(input);
    const { prefix, recordDelivery } = yield* (
      Option.isSome(sql)
        ? prepareDirection(
            sql.value,
            projectId,
            threadId,
            runId,
            attemptId,
            input.message.messageId,
            input.message.text,
            input,
          )
        : Effect.fail(storageError(new Error("Research direction storage is unavailable.")))
    ).pipe(
      Effect.mapError(
        (cause) =>
          new ProviderAdapter.ProviderAdapterTurnStartError({
            driver: session.driver,
            threadId,
            providerThreadId: input.providerThread.id,
            runId,
            cause,
          }),
      ),
    );
    yield* session.startTurn(
      prefix || literalFeedback
        ? {
            ...input,
            verbatimPrefixLength: prefix.length + (literalFeedback ? input.message.text.length : 0),
            inlineContextLength:
              prefix.length +
              (literalFeedback ? input.message.text.length : (input.inlineContextLength ?? 0)),
            message: { ...input.message, text: prefix + input.message.text },
          }
        : input,
    );
    yield* recordDelivery;
  }),
});
