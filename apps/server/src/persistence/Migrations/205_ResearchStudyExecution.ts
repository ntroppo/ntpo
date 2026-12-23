import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE research_study_runs ADD COLUMN receipt_json TEXT CHECK(receipt_json IS NULL OR json_valid(receipt_json))`;
  yield* sql`ALTER TABLE research_study_runs ADD COLUMN reserved INTEGER NOT NULL DEFAULT 0`;
  yield* sql`ALTER TABLE research_study_runs ADD COLUMN spent INTEGER NOT NULL DEFAULT 0`;
  yield* sql`ALTER TABLE research_study_runs ADD COLUMN follow_up_value REAL`;
  yield* sql`ALTER TABLE research_study_runs ADD COLUMN observation_seq INTEGER NOT NULL DEFAULT 0`;
  yield* sql`ALTER TABLE research_study_runs ADD COLUMN transport_note TEXT NOT NULL DEFAULT ''`;
  yield* sql`ALTER TABLE research_study_runs ADD COLUMN placement_json TEXT CHECK(placement_json IS NULL OR json_valid(placement_json))`;
  yield* sql`CREATE UNIQUE INDEX research_study_runs_question_idx ON research_study_runs(question_id)`;
});
