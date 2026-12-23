import {
  ResearchError,
  type ResearchWorkspaceStateGetInput,
  type ResearchWorkspaceStateResult,
  type ResearchWorkspaceStateSetInput,
} from "@ntpo/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

const decodeUnknownJson = Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown));

const storageErr = (cause: unknown) =>
  new ResearchError({
    reason: "storage",
    message: cause instanceof Error ? cause.message : "Failed to access research workspace state.",
  });

export const getWorkspaceState = Effect.fn("ResearchWorkspaceState.get")(function* (
  input: ResearchWorkspaceStateGetInput,
) {
  const sql = yield* SqlClient.SqlClient;
  const scopeKey = input.scopeKey ?? "";
  const [row] = yield* sql<{ payload_json: string; updated_at: number }>`
    SELECT payload_json, updated_at
    FROM research_workspace_state
    WHERE project_id = ${input.projectId} AND scope_key = ${scopeKey} AND kind = ${input.kind}
  `.pipe(Effect.mapError(storageErr));
  return {
    payloadJson: row?.payload_json ?? null,
    updatedAt: row?.updated_at ?? null,
  } satisfies ResearchWorkspaceStateResult;
});

export const setWorkspaceState = Effect.fn("ResearchWorkspaceState.set")(function* (
  input: ResearchWorkspaceStateSetInput,
) {
  const sql = yield* SqlClient.SqlClient;
  const scopeKey = input.scopeKey ?? "";
  if (input.payloadJson === null) {
    yield* sql`
      DELETE FROM research_workspace_state
      WHERE project_id = ${input.projectId} AND scope_key = ${scopeKey} AND kind = ${input.kind}
    `.pipe(Effect.mapError(storageErr));
    return { payloadJson: null, updatedAt: null } satisfies ResearchWorkspaceStateResult;
  }
  yield* decodeUnknownJson(input.payloadJson).pipe(
    Effect.mapError(
      () =>
        new ResearchError({
          reason: "invalid",
          message: "Workspace state payload must be valid JSON.",
        }),
    ),
  );
  const now = (yield* DateTime.now).epochMilliseconds;
  yield* sql`
    INSERT INTO research_workspace_state(project_id, scope_key, kind, payload_json, updated_at)
    VALUES (${input.projectId}, ${scopeKey}, ${input.kind}, ${input.payloadJson}, ${now})
    ON CONFLICT(project_id, scope_key, kind)
    DO UPDATE SET payload_json = excluded.payload_json, updated_at = excluded.updated_at
  `.pipe(Effect.mapError(storageErr));
  return { payloadJson: input.payloadJson, updatedAt: now } satisfies ResearchWorkspaceStateResult;
});

export const getStageSettings = Effect.fn("ResearchWorkspaceState.stages")(function* (
  projectId: ResearchWorkspaceStateGetInput["projectId"],
  studyId: string,
) {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql<{ scope_key: string; payload_json: string }>`
 SELECT scope_key,payload_json FROM research_workspace_state
 WHERE project_id=${projectId} AND kind='study_stages' AND scope_key IN ('',${studyId})
 `.pipe(Effect.mapError(storageErr));
  return {
    project: rows.find((row) => row.scope_key === "")?.payload_json ?? null,
    own: rows.find((row) => row.scope_key === studyId)?.payload_json ?? null,
  };
});
