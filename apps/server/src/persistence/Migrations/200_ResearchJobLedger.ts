import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE research_job_accounts (
    project_id TEXT NOT NULL REFERENCES projection_projects(project_id),
    authority_id TEXT NOT NULL,
    unit TEXT NOT NULL CHECK(unit IN ('cpu_ms','usd_micros','eur_micros')),
    capacity INTEGER NOT NULL CHECK(capacity BETWEEN 0 AND 9007199254740991),
    PRIMARY KEY(project_id,authority_id),
    UNIQUE(project_id,authority_id,unit)
  ) STRICT`;
  yield* sql`CREATE TABLE research_job_intents (
    job_id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL, authority_id TEXT NOT NULL, unit TEXT NOT NULL,
    target_id TEXT NOT NULL,
    content TEXT NOT NULL CHECK(json_valid(content)), digest TEXT NOT NULL,
    UNIQUE(job_id,project_id,authority_id),
    FOREIGN KEY(project_id,authority_id,unit) REFERENCES research_job_accounts(project_id,authority_id,unit)
  ) STRICT`;
  yield* sql`CREATE TABLE research_job_receipts (
    version INTEGER NOT NULL CHECK(version=1),
    project_id TEXT NOT NULL, authority_id TEXT NOT NULL, operation_key TEXT NOT NULL,
    job_id TEXT NOT NULL UNIQUE,
    PRIMARY KEY(project_id,authority_id,operation_key),
    FOREIGN KEY(job_id,project_id,authority_id) REFERENCES research_job_intents(job_id,project_id,authority_id)
  ) STRICT`;
  yield* sql`CREATE TRIGGER research_job_intents_immutable BEFORE UPDATE ON research_job_intents
    BEGIN SELECT RAISE(ABORT,'Immutable research job intent'); END`;
  yield* sql`CREATE TRIGGER research_job_receipts_immutable BEFORE UPDATE ON research_job_receipts
    BEGIN SELECT RAISE(ABORT,'Immutable research job receipt'); END`;
  yield* sql`CREATE TABLE research_job_attempts (
    attempt_id TEXT PRIMARY KEY, job_id TEXT NOT NULL UNIQUE REFERENCES research_job_intents(job_id),
    state TEXT NOT NULL CHECK(state IN ('queued','unknown','running','cancel_requested','never_started','stopped','completed')),
    witnessed_start INTEGER NOT NULL DEFAULT 0 CHECK(witnessed_start IN (0,1)),
    last_sequence INTEGER NOT NULL DEFAULT 0 CHECK(last_sequence BETWEEN 0 AND 9007199254740991)
  ) STRICT`;
  yield* sql`CREATE TABLE research_job_holds (
    attempt_id TEXT PRIMARY KEY REFERENCES research_job_attempts(attempt_id),
    amount INTEGER NOT NULL CHECK(amount BETWEEN 0 AND 9007199254740991),
    spent INTEGER NOT NULL DEFAULT 0 CHECK(spent BETWEEN 0 AND amount)
  ) STRICT`;
  yield* sql`CREATE TABLE research_job_outbox (
    dispatch_id TEXT PRIMARY KEY, attempt_id TEXT NOT NULL UNIQUE REFERENCES research_job_attempts(attempt_id),
    claimed INTEGER NOT NULL DEFAULT 0 CHECK(claimed IN (0,1))
  ) STRICT`;
  yield* sql`CREATE TABLE research_job_observations (
    attempt_id TEXT NOT NULL REFERENCES research_job_attempts(attempt_id),
    receipt_key TEXT NOT NULL, sequence INTEGER NOT NULL CHECK(sequence BETWEEN 1 AND 9007199254740991),
    content TEXT NOT NULL CHECK(json_valid(content)),
    PRIMARY KEY(attempt_id,receipt_key), UNIQUE(attempt_id,sequence)
  ) STRICT`;
});
