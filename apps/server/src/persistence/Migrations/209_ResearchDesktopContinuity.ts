import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // Preserve the immutable allocation receipt. Only a live desktop rotation writes this mapping.
  yield* sql`CREATE TABLE research_desktop_continuations (
 owner_session_id TEXT PRIMARY KEY NOT NULL,
 active_session_id TEXT NOT NULL
 )`;
  yield* sql`CREATE INDEX research_desktop_current ON research_desktop_continuations(active_session_id)`;
});
