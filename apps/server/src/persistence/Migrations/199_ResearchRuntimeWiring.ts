import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE IF NOT EXISTS research_direction_admissions (
    thread_id TEXT NOT NULL, message_id TEXT NOT NULL, project_id TEXT NOT NULL, compass_revision INTEGER NOT NULL,
    sha256 TEXT NOT NULL, byte_length INTEGER NOT NULL, payload TEXT NOT NULL,
    PRIMARY KEY(thread_id, message_id)
  ) WITHOUT ROWID`;
  yield* sql`CREATE TABLE IF NOT EXISTS research_direction_injections (
    thread_id TEXT NOT NULL, run_id TEXT NOT NULL, attempt_id TEXT NOT NULL,
    project_id TEXT NOT NULL, compass_revision INTEGER NOT NULL, sha256 TEXT NOT NULL,
    byte_length INTEGER NOT NULL, payload TEXT NOT NULL, injected_at TEXT NOT NULL,
    message_id TEXT NOT NULL, PRIMARY KEY(thread_id, run_id, attempt_id, message_id)
  ) WITHOUT ROWID`;
  yield* sql`CREATE TABLE IF NOT EXISTS research_approval_checks (
    thread_id TEXT NOT NULL, request_id TEXT NOT NULL, context_hash TEXT NOT NULL,
    check_id TEXT NOT NULL UNIQUE REFERENCES research_gate_checks(check_id), resolved_at TEXT,
    PRIMARY KEY(thread_id, request_id, context_hash)
  ) WITHOUT ROWID`;
  yield* sql`CREATE TABLE IF NOT EXISTS research_feedback_dispatches (
    report_id TEXT NOT NULL, round INTEGER NOT NULL, version INTEGER NOT NULL,
    thread_id TEXT NOT NULL, message_id TEXT NOT NULL UNIQUE, request_id TEXT NOT NULL, run_id TEXT,
    sha256 TEXT NOT NULL, direction_sha256 TEXT, markdown TEXT NOT NULL, comment_ids TEXT NOT NULL CHECK(json_valid(comment_ids)),
    dispatched_at TEXT NOT NULL, outcome TEXT NOT NULL CHECK(outcome IN ('unknown','dispatched','not_submitted')),
    PRIMARY KEY(report_id, request_id),
    FOREIGN KEY(report_id, round) REFERENCES research_review_rounds(report_id, round),
    FOREIGN KEY(report_id, version) REFERENCES research_report_versions(report_id, version)
  ) WITHOUT ROWID`;
  yield* sql`CREATE UNIQUE INDEX IF NOT EXISTS research_feedback_one_send ON research_feedback_dispatches(report_id, round)
    WHERE outcome <> 'not_submitted'`;
});
