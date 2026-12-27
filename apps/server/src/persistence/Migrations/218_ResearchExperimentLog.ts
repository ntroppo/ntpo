import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE research_experiment_log (
    entry_id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1,
    verdict TEXT NOT NULL CHECK (verdict IN ('success', 'failure', 'hold')),
    do_not_retry INTEGER NOT NULL DEFAULT 0,
    title TEXT NOT NULL,
    hypothesis TEXT,
    change_text TEXT,
    result TEXT,
    lesson TEXT,
    server_label TEXT,
    study_id TEXT,
    run_id TEXT,
    thread_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  ) STRICT`;
  yield* sql`CREATE INDEX idx_research_experiment_log_project_active
    ON research_experiment_log (project_id, deleted_at, created_at DESC)`;
  yield* sql`CREATE TABLE research_experiment_log_settings (
    project_id TEXT PRIMARY KEY,
    auto_inject INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
  ) STRICT`;
});
