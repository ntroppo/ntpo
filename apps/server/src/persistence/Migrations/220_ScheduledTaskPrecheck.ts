import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE scheduled_tasks ADD COLUMN precheck_json TEXT`;
  yield* sql`ALTER TABLE scheduled_tasks ADD COLUMN last_precheck_hash TEXT`;
  yield* sql`ALTER TABLE scheduled_tasks ADD COLUMN last_precheck_output TEXT`;
  yield* sql`ALTER TABLE scheduled_tasks ADD COLUMN last_precheck_checked_at TEXT`;
  // Channel intake and restart recovery can confirm acceptance after the scheduler returns.
  yield* sql`ALTER TABLE scheduled_task_runs ADD COLUMN pending_precheck_json TEXT`;
});
