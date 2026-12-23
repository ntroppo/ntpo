import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

// SQLite cannot extend the kind CHECK in place. Copy all existing scopes
// inside the migration transaction before replacing the original table.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE research_workspace_state_v214 (
    project_id TEXT NOT NULL,
    scope_key TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('setup_draft','study_team','project_shortcuts','study_stages')),
    payload_json TEXT NOT NULL CHECK(json_valid(payload_json)),
    updated_at INTEGER NOT NULL,
    PRIMARY KEY(project_id, scope_key, kind)
  ) STRICT`;
  yield* sql`INSERT INTO research_workspace_state_v214 (project_id,scope_key,kind,payload_json,updated_at)
    SELECT project_id,scope_key,kind,payload_json,updated_at FROM research_workspace_state`;
  yield* sql`DROP TABLE research_workspace_state`;
  yield* sql`ALTER TABLE research_workspace_state_v214 RENAME TO research_workspace_state`;
});
