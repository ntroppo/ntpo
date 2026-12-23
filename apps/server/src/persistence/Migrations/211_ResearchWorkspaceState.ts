import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE research_workspace_state (
    project_id TEXT NOT NULL,
    scope_key TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('setup_draft','study_team','project_shortcuts')),
    payload_json TEXT NOT NULL CHECK(json_valid(payload_json)),
    updated_at INTEGER NOT NULL,
    PRIMARY KEY(project_id, scope_key, kind)
  ) STRICT`;
});
