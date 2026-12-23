import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE research_studies ADD COLUMN workspace_mode TEXT NOT NULL DEFAULT 'sandbox' CHECK(workspace_mode IN ('worktree','project_cwd','sandbox','ssh_remote'))`;
  yield* sql`ALTER TABLE research_studies ADD COLUMN samples INTEGER NOT NULL DEFAULT 1 CHECK(samples BETWEEN 1 AND 20)`;
});
