import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    CREATE TABLE IF NOT EXISTS research_compass (
      project_id TEXT PRIMARY KEY,
      revision INTEGER NOT NULL CHECK (revision >= 0),
      goal TEXT NOT NULL,
      constraints_json TEXT NOT NULL CHECK (json_valid(constraints_json)),
      direction_context_enabled INTEGER NOT NULL DEFAULT 0
        CHECK (direction_context_enabled IN (0, 1)),
      updated_at TEXT NOT NULL
    ) WITHOUT ROWID
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS research_evidence (
      evidence_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      thread_id TEXT,
      run_id TEXT,
      source_json TEXT NOT NULL CHECK (json_valid(source_json)),
      note TEXT NOT NULL,
      recorded_at TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE INDEX IF NOT EXISTS research_evidence_project_idx
    ON research_evidence(project_id, recorded_at, evidence_id)
  `;
  yield* sql`
    CREATE INDEX IF NOT EXISTS research_evidence_thread_idx
    ON research_evidence(thread_id, recorded_at) WHERE thread_id IS NOT NULL
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS research_decision_cards (
      card_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      thread_id TEXT,
      author TEXT NOT NULL CHECK (author IN ('agent', 'user')),
      source_message_id TEXT,
      block_sha256 TEXT,
      kind TEXT NOT NULL CHECK (kind IN ('question', 'proposal')),
      question TEXT NOT NULL,
      options_json TEXT NOT NULL CHECK (json_valid(options_json)),
      status TEXT NOT NULL CHECK (status IN ('open', 'locked')),
      inbox_state TEXT NOT NULL CHECK (inbox_state IN ('active', 'hold', 'read')),
      locked_decision_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      CHECK (author = 'user' OR (thread_id IS NOT NULL AND source_message_id IS NOT NULL
        AND block_sha256 IS NOT NULL))
    )
  `;
  yield* sql`
    CREATE UNIQUE INDEX IF NOT EXISTS research_decision_cards_source_idx
    ON research_decision_cards(thread_id, source_message_id) WHERE author = 'agent'
  `;
  yield* sql`
    CREATE INDEX IF NOT EXISTS research_decision_cards_project_idx
    ON research_decision_cards(project_id, inbox_state, created_at)
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS research_decisions (
      decision_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      card_id TEXT,
      thread_id TEXT,
      question TEXT NOT NULL,
      choice_json TEXT NOT NULL CHECK (json_valid(choice_json)),
      rules_json TEXT NOT NULL CHECK (json_valid(rules_json)),
      status TEXT NOT NULL CHECK (status IN ('locked', 'withdrawn')),
      locked_at TEXT NOT NULL,
      withdrawn_at TEXT
    )
  `;
  yield* sql`
    CREATE INDEX IF NOT EXISTS research_decisions_project_idx
    ON research_decisions(project_id, status, decision_id)
  `;
  yield* sql`
    CREATE UNIQUE INDEX IF NOT EXISTS research_decisions_locked_card_idx
    ON research_decisions(card_id) WHERE card_id IS NOT NULL AND status = 'locked'
  `;
  yield* sql`
    CREATE TRIGGER IF NOT EXISTS research_decisions_immutable
    BEFORE UPDATE OF decision_id, project_id, card_id, thread_id, question, choice_json,
      rules_json, locked_at ON research_decisions
    BEGIN
      SELECT RAISE(ABORT, 'locked research decisions are immutable');
    END
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS research_reports (
      report_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS research_report_versions (
      report_id TEXT NOT NULL REFERENCES research_reports(report_id),
      version INTEGER NOT NULL CHECK (version >= 1),
      title TEXT NOT NULL,
      markdown TEXT NOT NULL,
      sha256 TEXT NOT NULL,
      byte_length INTEGER NOT NULL,
      thread_id TEXT,
      run_id TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (report_id, version)
    ) WITHOUT ROWID
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS research_review_rounds (
      report_id TEXT NOT NULL REFERENCES research_reports(report_id),
      round INTEGER NOT NULL CHECK (round >= 1),
      version INTEGER NOT NULL,
      opened_at TEXT NOT NULL,
      closed_at TEXT,
      PRIMARY KEY (report_id, round)
    ) WITHOUT ROWID
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS research_review_comments (
      comment_id TEXT PRIMARY KEY,
      report_id TEXT NOT NULL REFERENCES research_reports(report_id),
      round_opened INTEGER NOT NULL,
      body TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('open', 'resolved')),
      anchor_json TEXT NOT NULL CHECK (json_valid(anchor_json)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE INDEX IF NOT EXISTS research_review_comments_report_idx
    ON research_review_comments(report_id, round_opened)
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS research_review_placements (
      comment_id TEXT NOT NULL REFERENCES research_review_comments(comment_id),
      round INTEGER NOT NULL,
      version INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('resolved', 'edited', 'drifted')),
      placement_json TEXT NOT NULL CHECK (json_valid(placement_json)),
      carried_forward INTEGER NOT NULL CHECK (carried_forward IN (0, 1)),
      PRIMARY KEY (comment_id, round)
    ) WITHOUT ROWID
  `;
  yield* sql`
    CREATE TRIGGER IF NOT EXISTS research_review_placements_immutable
    BEFORE UPDATE ON research_review_placements
    BEGIN
      SELECT RAISE(ABORT, 'review placements are immutable per round');
    END
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS research_gate_checks (
      check_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      thread_id TEXT,
      subject_json TEXT NOT NULL CHECK (json_valid(subject_json)),
      subject_sha256 TEXT NOT NULL,
      compass_revision INTEGER NOT NULL,
      verdict TEXT NOT NULL CHECK (verdict IN ('aligned', 'conflict', 'unverified')),
      findings_json TEXT NOT NULL CHECK (json_valid(findings_json)),
      state TEXT NOT NULL
        CHECK (state IN ('checked', 'awaiting_second_confirmation', 'overridden')),
      confirmation_id TEXT,
      override_requested_at TEXT,
      override_reason TEXT,
      overridden_at TEXT,
      checked_at TEXT NOT NULL,
      CHECK (state != 'overridden' OR (verdict = 'conflict' AND override_reason IS NOT NULL
        AND overridden_at IS NOT NULL AND override_requested_at IS NOT NULL))
    )
  `;
  yield* sql`
    CREATE INDEX IF NOT EXISTS research_gate_checks_project_idx
    ON research_gate_checks(project_id, checked_at)
  `;
});
