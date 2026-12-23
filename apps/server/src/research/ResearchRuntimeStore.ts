import {
  ResearchGateFinding,
  ResearchGateSubject,
  type ProjectId,
  type ResearchCompass,
  type ResearchProjectInput,
  type ResearchDirectionPreview,
  type ResearchGateCheckInput,
} from "@ntpo/contracts";
import { evaluateResearchGate } from "@ntpo/shared/researchConflictGate";
import { canonicalJson, directionPayload, sha256Hex } from "@ntpo/shared/researchDirectionContext";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type * as SqlClient from "effect/sql/SqlClient";
import {
  decisionColumns,
  decodeCompassRows,
  decodeDecisionRows,
  decodeGateRows,
  encodeJson,
  gateColumns,
  newResearchId,
  nowIso,
  notFound,
  storageError,
  toGateCheck,
  toLockedDecision,
} from "./researchRows.ts";
const ResearchGateFindings = Schema.Array(ResearchGateFinding);
export const makeResearchRuntimeStore = (sql: SqlClient.SqlClient) => {
  const lockedDecisions = (projectId: ProjectId) =>
    sql
      .unsafe(
        `SELECT ${decisionColumns} FROM research_decisions
         WHERE project_id = ? AND status = 'locked' ORDER BY locked_at, decision_id`,
        [projectId],
      )
      .pipe(
        Effect.mapError(storageError),
        Effect.flatMap(decodeDecisionRows),
        Effect.flatMap(Effect.forEach(toLockedDecision)),
      );

  const compassRow = (projectId: ProjectId) =>
    sql`
      SELECT revision, goal, constraints_json AS "constraintsJson",
        direction_context_enabled AS "directionContextEnabled", updated_at AS "updatedAt"
      FROM research_compass WHERE project_id = ${projectId}
    `.pipe(
      Effect.mapError(storageError),
      Effect.flatMap(decodeCompassRows),
      Effect.map((rows) => rows[0] ?? null),
    );

  const compassGet = Effect.fn("ResearchService.compassGet")(function* ({
    projectId,
  }: ResearchProjectInput) {
    const row = yield* compassRow(projectId);
    return {
      projectId,
      revision: row?.revision ?? 0,
      goal: row?.goal ?? "",
      constraints: row?.constraintsJson ?? [],
      lockedDecisions: yield* lockedDecisions(projectId),
      directionContextEnabled: row?.directionContextEnabled === 1,
      updatedAt: row?.updatedAt ?? null,
    } satisfies ResearchCompass;
  });

  const payloadFor = (compass: ResearchCompass) =>
    directionPayload({
      projectId: compass.projectId,
      revision: compass.revision,
      goal: compass.goal,
      constraints: compass.constraints,
      decisions: compass.lockedDecisions.map((decision) => ({
        id: decision.id,
        question: decision.question,
        label: decision.choice.label,
        rationale: decision.choice.rationale,
        rules: decision.rules.map((rule) => ({ ...rule })),
      })),
    });

  const directionContextPreview = Effect.fn("ResearchService.directionContextPreview")(function* (
    input: ResearchProjectInput,
  ) {
    const compass = yield* compassGet(input);
    return {
      projectId: compass.projectId,
      compassRevision: compass.revision,
      enabled: compass.directionContextEnabled,
      payload: payloadFor(compass),
    } satisfies ResearchDirectionPreview;
  });

  const readGate = (checkId: string) =>
    sql
      .unsafe(`SELECT ${gateColumns} FROM research_gate_checks WHERE check_id = ?`, [checkId])
      .pipe(
        Effect.mapError(storageError),
        Effect.flatMap(decodeGateRows),
        Effect.flatMap((rows) =>
          rows[0] === undefined
            ? Effect.fail(notFound(`Gate check ${checkId} was not found.`))
            : toGateCheck(rows[0]),
        ),
      );

  const recordGate = Effect.fn("ResearchService.recordGate")(function* (
    input: ResearchGateCheckInput,
    compass: ResearchCompass,
  ) {
    const [project] = yield* sql<{ workspace_root: string }>`
      SELECT workspace_root FROM projection_projects WHERE project_id = ${input.projectId}
    `.pipe(Effect.mapError(storageError));
    const evaluation = evaluateResearchGate(
      compass.lockedDecisions,
      input.subject,
      project?.workspace_root ? { projectRoot: project.workspace_root } : undefined,
    );
    const checkId = yield* newResearchId("rgate");
    const checkedAt = yield* nowIso;
    const subjectJson = yield* encodeJson(ResearchGateSubject, input.subject);
    const findingsJson = yield* encodeJson(ResearchGateFindings, evaluation.findings);
    yield* sql`
      INSERT INTO research_gate_checks (check_id, project_id, thread_id, subject_json,
        subject_sha256, compass_revision, verdict, findings_json, state, confirmation_id,
        override_requested_at, override_reason, overridden_at, checked_at)
      VALUES (${checkId}, ${input.projectId}, ${input.threadId ?? null}, ${subjectJson},
        ${sha256Hex(canonicalJson(input.subject))}, ${compass.revision}, ${evaluation.verdict},
        ${findingsJson}, 'checked', NULL, NULL, NULL, NULL, ${checkedAt})
    `.pipe(Effect.mapError(storageError));
    return yield* readGate(checkId);
  });

  return { compassGet, payloadFor, directionContextPreview, readGate, recordGate };
};
