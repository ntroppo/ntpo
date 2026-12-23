import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE research_study_entries(
 study_id TEXT NOT NULL REFERENCES research_studies(study_id),
 entry_id TEXT NOT NULL, body TEXT NOT NULL CHECK(json_valid(body)),
 created_at INTEGER NOT NULL, PRIMARY KEY(study_id,entry_id)
 ) STRICT`;
  yield* sql`CREATE INDEX research_study_owner ON research_studies(project_id,owner_session_id,created_at DESC)`;
});
