import { ResearchError, ThreadId, type ProjectId } from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import { ServerEnvironmentIdentity } from "../environment/ServerEnvironment.ts";
import { makeProjectionThreadReads } from "../orchestration-v2/ProjectionThreadReads.ts";
import type { AuthenticatedSession } from "../auth/EnvironmentAuth.ts";
import type { StudyRow } from "./researchStudyFlowModel.ts";

const unavailable = () =>
  new ResearchError({
    reason: "not_found",
    message:
      "The selected thread is unavailable in this project. Reload the chat, or use New study setup from a new chat.",
  });

export const requireStudyThread = Effect.fn("ResearchStudyThread.require")(function* (
  projectId: ProjectId,
  threadId: ThreadId | undefined,
) {
  if (threadId === undefined) return;
  const sql = yield* SqlClient.SqlClient;
  const thread = yield* makeProjectionThreadReads(sql)
    .findThread(threadId)
    .pipe(Effect.mapError(unavailable));
  if (!thread || thread.projectId !== projectId || thread.deletedAt !== null)
    return yield* unavailable();
});

export const withStudyThread = Effect.fn("ResearchStudyThread.write")(function* <A, E, R>(
  projectId: ProjectId,
  threadId: ThreadId | undefined,
  write: Effect.Effect<A, E, R>,
) {
  const sql = yield* SqlClient.SqlClient;
  return yield* sql.withTransaction(
    Effect.gen(function* () {
      yield* requireStudyThread(projectId, threadId);
      return yield* write;
    }),
  );
});

const unconfirmedOrphan = (sql: SqlClient.SqlClient) => sql`(
  s.status='awaiting_plan' AND s.report_id IS NULL AND s.thread_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM orchestration_v2_projection_threads t WHERE t.thread_id=s.thread_id)
  AND NOT EXISTS (SELECT 1 FROM research_study_runs r WHERE r.study_id=s.study_id)
  AND NOT EXISTS (SELECT 1 FROM research_allocation_grants g WHERE g.authority_id=s.authority_id)
  AND EXISTS (SELECT 1 FROM research_questions_v2 q WHERE q.study_id=s.study_id AND q.kind='plan_approval' AND q.status='open')
  AND NOT EXISTS (SELECT 1 FROM research_questions_v2 q WHERE q.study_id=s.study_id AND (
    q.kind<>'plan_approval' OR q.status NOT IN ('open','hold') OR q.decision_id IS NOT NULL
    OR q.challenge_id IS NOT NULL OR q.grant_id IS NOT NULL OR q.reserved_amount IS NOT NULL
    OR q.chosen_option_id IS NOT NULL OR q.proposal_digest IS NOT NULL OR q.proposal_json IS NOT NULL
    OR q.free_text_answer IS NOT NULL))
)`;

export const currentStudy = Effect.fn("ResearchStudyThread.current")(function* (
  projectId: ProjectId,
  studyId?: string,
) {
  const sql = yield* SqlClient.SqlClient;
  const chosen = studyId === undefined ? sql`` : sql`AND s.study_id=${studyId}`;
  const [study] = yield* sql<StudyRow>`
    SELECT s.* FROM research_studies s WHERE s.project_id=${projectId} ${chosen}
    AND NOT ${unconfirmedOrphan(sql)} ORDER BY s.created_at DESC,s.rowid DESC LIMIT 1
  `;
  return study ?? null;
});

export const requireCurrentStudyPlan = Effect.fn("ResearchStudyThread.requireCurrentPlan")(
  function* (studyId: string) {
    const sql = yield* SqlClient.SqlClient;
    const rows =
      yield* sql`SELECT 1 FROM research_studies s WHERE s.study_id=${studyId} AND ${unconfirmedOrphan(sql)}`;
    if (rows.length > 0)
      return yield* new ResearchError({
        reason: "state_conflict",
        message:
          "This unconfirmed study refers to an unavailable draft chat. Use New study setup to request another plan in this project; its previous records are preserved.",
      });
  },
);

export const studiesForSession = Effect.fn("ResearchStudyThread.forOwner")(function* (
  projectId: ProjectId,
  _session: AuthenticatedSession,
) {
  const sql = yield* SqlClient.SqlClient;
  const installation = yield* Effect.flatMap(
    ServerEnvironmentIdentity,
    (env) => env.getEnvironmentId,
  );
  const rows = yield* sql<{ study_id: string; activity: "open" | "running" | null }>`
 SELECT s.study_id, CASE
 WHEN EXISTS (SELECT 1 FROM research_questions_v2 q WHERE q.study_id=s.study_id AND q.status='open') THEN 'open'
 WHEN EXISTS (SELECT 1 FROM research_study_runs r WHERE r.study_id=s.study_id AND r.status='running') THEN 'running'
 END AS activity FROM research_studies s
 JOIN research_allocation_owners o ON o.authority_id=s.authority_id AND o.project_id=s.project_id AND o.session_id=s.owner_session_id
 JOIN research_allocation_offers f ON f.authority_id=o.authority_id AND f.project_id=o.project_id AND f.unit=o.unit
 WHERE s.project_id=${projectId} AND f.installation=${installation}
 AND NOT ${unconfirmedOrphan(sql)} ORDER BY s.created_at DESC,s.rowid DESC`;
  const related = rows.slice(1);
  const active =
    related.find((r) => r.activity === "open") ?? related.find((r) => r.activity === "running");
  return {
    ids: rows.map((r) => r.study_id),
    relatedActivity: active?.activity
      ? { studyId: active.study_id, status: active.activity }
      : null,
  };
});
