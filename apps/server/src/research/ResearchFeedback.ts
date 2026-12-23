import {
  CommandId,
  MessageId,
  ResearchError,
  ResearchFeedbackDispatch,
  type ResearchFeedbackDispatchInput,
  type ResearchFeedbackPreview,
  type ResearchFeedbackTarget,
  type ResearchFeedbackHistoryInput,
  type ResearchReviewComment,
  type ResearchReportId,
  type ResearchReportVersion,
  type RunId,
} from "@ntpo/contracts";
import { canonicalJson, sha256Hex } from "@ntpo/shared/researchDirectionContext";
import * as Effect from "effect/Effect";
import type * as SqlClient from "effect/sql/SqlClient";
import { CommitGuard, CommitGuardRefused } from "../orchestration-v2/ntpo/CommitGuard.ts";
import type { ThreadManagementServiceShape } from "../orchestration-v2/ThreadManagementService.ts";
import { isBlockingRun } from "../orchestration-v2/ntpo/OrchestratorRunState.ts";
import { enabledDirection } from "./ResearchDirectionAdmission.ts";
import { researchDispatchCause } from "./researchDispatchCause.ts";
import type { ResearchReviewMethods } from "./ResearchReview.ts";
import {
  invalid,
  isResearchError,
  newResearchId,
  nowIso,
  stateConflict,
  storageError,
} from "./researchRows.ts";
import * as Schema from "effect/Schema";

type Target = typeof ResearchFeedbackTarget.Type;
type DispatchInput = typeof ResearchFeedbackDispatchInput.Type;
const stale = () =>
  new ResearchError({
    reason: "revision_conflict",
    message: "Review feedback changed. Preview the current open round again.",
  });
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const position = (comment: ResearchReviewComment) =>
  comment.placement.status === "drifted"
    ? (comment.placement.predicted?.lineStart ?? Infinity)
    : comment.placement.lineStart;
const offset = (comment: ResearchReviewComment) =>
  comment.placement.status === "drifted" ? Infinity : comment.placement.start;
const matches = (a: DispatchInput, b: ResearchFeedbackPreview) =>
  a.threadId === b.threadId &&
  a.round === b.round &&
  a.version === b.version &&
  (a.expectedDirectionSha256 ?? null) === b.expectedDirectionSha256 &&
  a.sha256 === b.sha256;
const columns = `d.report_id AS reportId, r.project_id AS projectId, d.thread_id AS threadId, d.round, d.version,
d.sha256, d.direction_sha256 AS expectedDirectionSha256, d.markdown, length(CAST(d.markdown AS BLOB)) AS byteLength, d.comment_ids AS commentIds,
d.request_id AS requestId, d.message_id AS messageId, d.run_id AS runId, d.dispatched_at AS dispatchedAt, d.outcome`;
const row = Schema.Struct({
  ...ResearchFeedbackDispatch.fields,
  commentIds: Schema.fromJsonString(ResearchFeedbackDispatch.fields.commentIds),
});
const encodeIds = Schema.encodeEffect(
  Schema.fromJsonString(ResearchFeedbackDispatch.fields.commentIds),
);
const decode = Schema.decodeUnknownEffect(Schema.Array(row));
export const makeResearchFeedback = (
  sql: SqlClient.SqlClient,
  review: Pick<ResearchReviewMethods, "reviewGet"> & {
    readonly latestVersion: (
      reportId: ResearchReportId,
    ) => Effect.Effect<ResearchReportVersion, ResearchError>;
  },
  threads: ThreadManagementServiceShape,
) => {
  const transaction = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    sql
      .withTransaction(effect)
      .pipe(Effect.mapError((error) => (isResearchError(error) ? error : storageError(error))));
  const compose = Effect.fn("ResearchFeedback.compose")(function* (input: Target) {
    const state = yield* review.reviewGet(input);
    if (input.projectId !== state.projectId)
      return yield* invalid("Report belongs to a different project.");
    const round = state.rounds.at(-1);
    if (!round || round.state !== "open" || round.version !== state.latestVersion)
      return yield* stale();
    const version = yield* review.latestVersion(input.reportId);
    if (version.threadId === null)
      return yield* stateConflict("This report version has no linked thread.");
    const comments = state.comments
      .filter((c) => c.state === "open" && c.placement.round === round.round)
      .toSorted(
        (a, b) => position(a) - position(b) || offset(a) - offset(b) || compare(a.id, b.id),
      );
    if (!comments.length) return yield* stateConflict("This round has no open comments.");
    const blocks = new Set(
      comments.map(({ anchor, placement }) =>
        placement.status === "drifted"
          ? `original:${anchor.version}:${anchor.lineStart}:${anchor.lineEnd}`
          : `current:${placement.start}:${placement.end}`,
      ),
    );
    const sections = comments.map(
      (c) =>
        `## ${c.id}\n\nOriginal anchor (reference): ${canonicalJson(c.anchor)}\n\nCurrent placement: ${canonicalJson(c.placement)}\n\nReviewer feedback:\n${c.body}`,
    );
    const markdown = [
      `# Review feedback for ${state.reportId}, R${round.round}, version ${round.version}`,
      ...sections,
    ].join("\n\n");
    const byteLength = Buffer.byteLength(markdown);
    const direction = yield* enabledDirection(sql, input.projectId);
    if (
      markdown.length > 8000 ||
      blocks.size > 16 ||
      byteLength + (direction?.byteLength ?? 0) > 65536
    )
      return yield* new ResearchError({
        reason: "too_large",
        message:
          "Feedback exceeds 8000 UTF-16 units, 16 selections or 64 KiB. Send fewer comments.",
      });
    return {
      ...input,
      threadId: version.threadId,
      round: round.round,
      version: round.version,
      expectedDirectionSha256: direction?.sha256 ?? null,
      sha256: sha256Hex(markdown),
      markdown,
      byteLength,
      commentIds: comments.map((c) => c.id),
    } satisfies ResearchFeedbackPreview;
  });
  const rows = Effect.fn("ResearchFeedback.rows")(function* (
    target: typeof ResearchFeedbackHistoryInput.Type,
    requestId?: string,
  ) {
    const [cursor] =
      target.after === undefined
        ? []
        : yield* sql<{
            round: number;
            dispatched_at: string;
          }>`SELECT round,dispatched_at FROM research_feedback_dispatches WHERE report_id=${target.reportId} AND message_id=${target.after}`;
    if (target.after && !cursor)
      return yield* invalid("Dispatch cursor does not belong to this report.");
    return yield* sql`SELECT ${sql.literal(columns)} FROM research_feedback_dispatches d JOIN research_reports r ON r.report_id=d.report_id
      WHERE r.project_id=${target.projectId} AND d.report_id=${target.reportId}
      ${requestId === undefined ? sql`` : sql`AND d.request_id=${requestId}`}
      ${cursor && target.after ? sql`AND (d.round,d.dispatched_at,d.message_id)>(${cursor.round},${cursor.dispatched_at},${target.after})` : sql``}
      ORDER BY d.round,d.dispatched_at,d.message_id LIMIT ${target.limit ?? 50}`.pipe(
      Effect.flatMap(decode),
    );
  });
  const reconcile = Effect.fn("ResearchFeedback.reconcile")(function* (
    input: typeof ResearchFeedbackHistoryInput.Type,
    requestId?: string,
  ) {
    const records = yield* rows(input, requestId);
    return yield* Effect.forEach(
      records,
      Effect.fn("ResearchFeedback.reconcileRecord")(function* (record) {
        if (record.outcome !== "unknown") return record;
        const [message] = yield* sql<{
          run_id: RunId | null;
          text: string;
        }>`SELECT m.run_id, json_extract(m.payload_json,'$.text') AS text
          FROM orchestration_v2_projection_messages m JOIN orchestration_command_receipts c
            ON c.command_id=m.message_id AND c.aggregate_kind='thread' AND c.aggregate_id=m.thread_id
            AND c.command_type='message.dispatch' AND c.status='accepted'
          WHERE m.thread_id=${record.threadId} AND m.message_id=${record.messageId} AND m.run_id IS NOT NULL`;
        if (message && message.text === record.markdown) {
          yield* sql`UPDATE research_feedback_dispatches SET outcome='dispatched',run_id=${message.run_id} WHERE message_id=${record.messageId}`;
          return { ...record, outcome: "dispatched" as const, runId: message.run_id };
        }
        const [rejected] =
          yield* sql`SELECT 1 FROM orchestration_command_receipts WHERE command_id=${record.messageId} AND status='rejected' AND aggregate_kind='thread' AND aggregate_id=${record.threadId} AND command_type='message.dispatch'`;
        if (rejected) {
          yield* sql`UPDATE research_feedback_dispatches SET outcome='not_submitted' WHERE message_id=${record.messageId}`;
          return { ...record, outcome: "not_submitted" as const };
        }
        return record;
      }),
    );
  });
  const reviewFeedbackHistory = Effect.fn("ResearchFeedback.history")(function* (
    input: typeof ResearchFeedbackHistoryInput.Type,
  ) {
    const version = yield* review.latestVersion(input.reportId);
    if (version.projectId !== input.projectId)
      return yield* invalid("Report belongs to a different project.");
    const records = yield* reconcile(input);
    const [round] = yield* sql<{
      currentRound: number;
    }>`SELECT MAX(round) AS currentRound FROM research_review_rounds WHERE report_id=${input.reportId}`;
    if (!round?.currentRound) return yield* stateConflict("Report has no review rounds.");
    return yield* Effect.forEach(
      records,
      Effect.fn("ResearchFeedback.followUp")(function* (record) {
        const [answer] =
          record.runId === null
            ? []
            : yield* sql<{ version: number }>`SELECT version FROM research_report_versions
        WHERE report_id=${record.reportId} AND thread_id=${record.threadId} AND run_id=${record.runId} AND version>${record.version}
        ORDER BY version LIMIT 1`;
        return {
          ...record,
          latestVersion: version.version,
          currentRound: round.currentRound,
          answerVersion: answer?.version ?? null,
        };
      }),
    );
  }, transaction);
  const reviewFeedbackPreview = (input: Target) => transaction(compose(input));
  const reviewFeedbackDispatch = Effect.fn("ResearchFeedback.dispatch")(function* (
    input: DispatchInput,
  ) {
    const reservation = yield* transaction(
      Effect.gen(function* () {
        const [previous] = yield* reconcile(input, input.requestId);
        if (previous) {
          if (!matches(input, previous))
            return yield* stateConflict("This request ID already names different feedback.");
          return { previous };
        }
        const preview = yield* compose({ reportId: input.reportId, projectId: input.projectId });
        if (preview.expectedDirectionSha256 && !input.expectedDirectionSha256)
          return yield* new ResearchError({
            reason: "confirmation_required",
            message: "Preview and confirm the project direction before sending feedback.",
          });
        if (!matches(input, preview)) return yield* stale();
        const thread = yield* threads
          .getThreadRecords(input.threadId, ["runs"])
          .pipe(Effect.mapError(storageError));
        if (thread.thread.projectId !== input.projectId)
          return yield* invalid("Target thread belongs to a different project.");
        if (thread.thread.archivedAt || thread.runs.some(isBlockingRun))
          return yield* stateConflict("The linked thread is archived or busy.");
        const [other] =
          yield* sql`SELECT 1 FROM research_feedback_dispatches WHERE report_id=${input.reportId} AND round=${input.round} AND outcome<>'not_submitted'`;
        if (other)
          return yield* stateConflict(
            "A dispatch already exists for this round. Read its history.",
          );
        const messageId = MessageId.make(yield* newResearchId("rfeedback"));
        yield* sql`INSERT INTO research_feedback_dispatches (report_id,round,version,thread_id,message_id,request_id,sha256,direction_sha256,markdown,comment_ids,dispatched_at,outcome) VALUES
        (${input.reportId},${input.round},${input.version},${input.threadId},${messageId},${input.requestId},${input.sha256},${preview.expectedDirectionSha256},${preview.markdown},${yield* encodeIds(preview.commentIds)},${yield* nowIso},'unknown')`;
        return { messageId, preview };
      }),
    );
    if (reservation.previous) return reservation.previous;
    const { messageId, preview } = reservation;
    const commandId = CommandId.make(messageId);
    let refused = false;
    let admissionError: ResearchError | undefined;
    yield* threads
      .dispatch(
        {
          type: "message.dispatch",
          threadId: input.threadId,
          commandId,
          messageId,
          text: preview.markdown,
          ...(preview.expectedDirectionSha256
            ? {
                context: {
                  version: 1,
                  records: [],
                  expectedDirectionSha256: preview.expectedDirectionSha256,
                },
              }
            : {}),
          attachments: [],
          createdBy: "user",
          creationSource: "server",
          dispatchMode: { type: "start_immediately" },
        },
        { refuseUnrestorableWorktree: true },
      )
      .pipe(
        Effect.provideService(CommitGuard, (command) =>
          command.commandId !== commandId
            ? undefined
            : (events) =>
                Effect.gen(function* () {
                  const current = yield* Effect.result(compose(input));
                  const run = events.find((e) => e.event.type === "run.created")?.event;
                  const message = events.find(
                    (e) => e.event.type === "message.updated" && e.event.payload.id === messageId,
                  )?.event;
                  if (
                    current._tag === "Failure" ||
                    !matches(input, current.success) ||
                    run?.type !== "run.created" ||
                    run.payload.status === "queued" ||
                    message?.type !== "message.updated" ||
                    message.payload.text !== preview.markdown
                  ) {
                    refused = true;
                    return yield* new CommitGuardRefused({
                      reason: "The target is busy or the preview changed.",
                    });
                  }
                  yield* sql`UPDATE research_feedback_dispatches SET outcome='dispatched',run_id=${run.payload.id} WHERE message_id=${messageId}`.pipe(
                    Effect.mapError(
                      () =>
                        new CommitGuardRefused({ reason: "Could not record feedback delivery." }),
                    ),
                  );
                }),
        ),
        Effect.catch((error) =>
          Effect.sync(() => {
            admissionError = researchDispatchCause(error);
            if (
              admissionError ||
              error._tag === "ThreadManagementProviderInstanceDisabledError" ||
              error._tag === "ThreadManagementWorktreeUnrestorableError"
            )
              refused = true;
          }),
        ),
      );
    const result = yield* transaction(
      Effect.gen(function* () {
        if (refused)
          yield* sql`UPDATE research_feedback_dispatches SET outcome='not_submitted' WHERE message_id=${messageId} AND outcome='unknown'`;
        const [record] = yield* reconcile(input, input.requestId);
        if (!record) return yield* stateConflict("Feedback dispatch intent disappeared.");
        return record;
      }),
    );
    if (admissionError) return yield* admissionError;
    return result;
  });
  return { reviewFeedbackHistory, reviewFeedbackPreview, reviewFeedbackDispatch };
};
