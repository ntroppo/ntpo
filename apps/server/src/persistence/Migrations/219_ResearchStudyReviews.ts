import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE research_study_reviews (
    review_id TEXT PRIMARY KEY,
    study_id TEXT NOT NULL REFERENCES research_studies(study_id),
    run_id TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
    body TEXT NOT NULL CHECK (json_valid(body)),
    started_at INTEGER NOT NULL
  ) STRICT`;
  yield* sql`CREATE INDEX research_study_reviews_study
    ON research_study_reviews (study_id, started_at)`;
  yield* sql`CREATE INDEX research_study_reviews_run ON research_study_reviews (run_id)`;
  yield* sql`CREATE UNIQUE INDEX research_study_reviews_active
    ON research_study_reviews (run_id) WHERE status = 'running'`;
  yield* sql`ALTER TABLE research_studies
    ADD COLUMN auto_review INTEGER NOT NULL DEFAULT 0 CHECK (auto_review IN (0, 1))`;
});
