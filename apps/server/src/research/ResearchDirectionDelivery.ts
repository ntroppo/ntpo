import * as ProviderAdapter from "@ntpo/provider-core/server/ProviderAdapter";
import { sha256Hex } from "@ntpo/shared/researchDirectionContext";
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

export const prepareDirection = Effect.fn("ResearchDirection.prepare")(function* (
  sql: SqlClient.SqlClient,
  projectId: ProjectId,
  threadId: ThreadId,
  runId: RunId,
  attemptId: RunAttemptId,
  messageId: MessageId,
  outgoingText: string,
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
  if (!admission) return noDirection;
  const recordDelivery = Effect.gen(function* () {
    yield* sql`INSERT INTO research_direction_injections (thread_id,run_id,attempt_id,project_id,compass_revision,sha256,byte_length,payload,injected_at,message_id)
      VALUES (${threadId},${runId},${attemptId},${projectId},${admission.compass_revision},${admission.sha256},${admission.byte_length},${admission.payload},${yield* nowIso},${messageId})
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
  return { prefix: admission.payload, recordDelivery };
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
