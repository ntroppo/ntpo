import {
  ResearchError,
  type MessageId,
  type OrchestrationV2StoredEvent,
  type ProjectId,
  type ThreadId,
} from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import type * as SqlClient from "effect/sql/SqlClient";
import { makeResearchRuntimeStore } from "./ResearchRuntimeStore.ts";

export const enabledDirection = Effect.fn("ResearchDirection.enabled")(function* (
  sql: SqlClient.SqlClient,
  projectId: ProjectId,
) {
  const [enabled] =
    yield* sql`SELECT 1 FROM research_compass WHERE project_id=${projectId} AND direction_context_enabled=1`;
  if (!enabled) return null;
  const store = makeResearchRuntimeStore(sql);
  const compass = yield* store.compassGet({ projectId });
  const payload = store.payloadFor(compass);
  if (compass.lockedDecisions.length > 64 || payload.byteLength > 65536)
    return yield* new ResearchError({
      reason: "too_large",
      message: "Direction exceeds 64 decisions or 64 KiB.",
    });
  return { ...payload, compassRevision: compass.revision };
});

export const admitDirection = Effect.fn("ResearchDirection.admit")(function* (
  sql: SqlClient.SqlClient,
  projectId: ProjectId,
  threadId: ThreadId,
  messageId: MessageId,
  expected: string | undefined,
  messageText: string,
  edit = false,
) {
  const snapshot = yield* enabledDirection(sql, projectId);
  if (snapshot && !expected)
    return yield* new ResearchError({
      reason: "confirmation_required",
      message: "Preview the project direction and include context.expectedDirectionSha256 to send.",
    });
  if (snapshot?.sha256 !== expected)
    return yield* new ResearchError({
      reason: "revision_conflict",
      message: "The project direction changed. Preview and confirm it again.",
    });
  if (snapshot && snapshot.byteLength + Buffer.byteLength(messageText) > 65536)
    return yield* new ResearchError({
      reason: "too_large",
      message: "The direction and prompt exceed 64 KiB.",
    });
  if (snapshot)
    yield* sql`INSERT INTO research_direction_admissions (thread_id,message_id,project_id,compass_revision,sha256,byte_length,payload)
      VALUES (${threadId},${messageId},${projectId},${snapshot.compassRevision},${snapshot.sha256},${snapshot.byteLength},${snapshot.text})
      ON CONFLICT(thread_id,message_id) DO UPDATE SET project_id=excluded.project_id,compass_revision=excluded.compass_revision,sha256=excluded.sha256,byte_length=excluded.byte_length,payload=excluded.payload`;
  else if (edit)
    yield* sql`DELETE FROM research_direction_admissions WHERE thread_id=${threadId} AND message_id=${messageId}`;
});

export const admitResearchMessages = Effect.fn("ResearchDirection.admitMessages")(function* (
  sql: SqlClient.SqlClient,
  commandType: string,
  events: ReadonlyArray<OrchestrationV2StoredEvent>,
) {
  if (
    commandType !== "message.dispatch" &&
    commandType !== "thread.create" &&
    commandType !== "queued-run.edit"
  )
    return;
  for (const { event } of events) {
    if (event.type !== "message.updated" || event.payload.role !== "user") continue;
    const [thread] = yield* sql<{
      project_id: ProjectId;
    }>`SELECT project_id FROM orchestration_v2_projection_threads WHERE thread_id=${event.threadId}`;
    if (!thread)
      return yield* new ResearchError({
        reason: "not_found",
        message: "The direction proof has no target thread.",
      });
    yield* admitDirection(
      sql,
      thread.project_id,
      event.threadId,
      event.payload.id,
      event.payload.context?.expectedDirectionSha256,
      event.payload.text,
      commandType === "queued-run.edit",
    );
  }
});
