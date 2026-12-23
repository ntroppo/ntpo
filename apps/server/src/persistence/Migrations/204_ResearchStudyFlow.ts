import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE research_studies (
    study_id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projection_projects(project_id),
    thread_id TEXT,
    authority_id TEXT NOT NULL,
    owner_session_id TEXT NOT NULL,
    hypothesis TEXT NOT NULL,
    metric TEXT NOT NULL,
    metric_unit TEXT NOT NULL,
    metric_direction TEXT NOT NULL CHECK(metric_direction IN ('lower_is_better','higher_is_better')),
    baseline_command TEXT NOT NULL,
    experiment_command TEXT NOT NULL,
    follow_up_command TEXT,
    allowed_targets_json TEXT NOT NULL CHECK(json_valid(allowed_targets_json)),
    budget_unit TEXT NOT NULL CHECK(budget_unit IN ('cpu_ms','usd_micros','eur_micros')),
    budget_ceiling INTEGER NOT NULL CHECK(budget_ceiling BETWEEN 1 AND 9007199254740991),
    expires_at INTEGER NOT NULL,
    policy TEXT NOT NULL CHECK(policy IN ('fast-result','throughput-fairness','resource-saving')),
    coordinator_mode TEXT NOT NULL CHECK(coordinator_mode IN ('local','ssh','absent')),
    coordinator_status TEXT NOT NULL CHECK(coordinator_status IN ('active','ssh_active','paused_no_coordinator','reconciling')),
    coordinator_epoch INTEGER NOT NULL DEFAULT 1,
    report_id TEXT,
    direction_revision INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL CHECK(status IN ('awaiting_plan','running','paused','completed','declined')),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT`;
  yield* sql`CREATE INDEX research_studies_project_idx ON research_studies(project_id, updated_at)`;
  yield* sql`CREATE TABLE research_questions_v2 (
    question_id TEXT PRIMARY KEY,
    study_id TEXT NOT NULL REFERENCES research_studies(study_id),
    project_id TEXT NOT NULL,
    authority_id TEXT NOT NULL,
    decision_id TEXT,
    challenge_id TEXT,
    proposal_digest TEXT,
    proposal_json TEXT CHECK(proposal_json IS NULL OR json_valid(proposal_json)),
    kind TEXT NOT NULL CHECK(kind IN ('plan_approval','direction_change','budget_overrun','replication_request','next_step')),
    question TEXT NOT NULL,
    summary TEXT NOT NULL,
    options_json TEXT NOT NULL CHECK(json_valid(options_json)),
    status TEXT NOT NULL CHECK(status IN ('open','confirmed','declined','hold','superseded')),
    chosen_option_id TEXT,
    free_text_answer TEXT,
    grant_id TEXT,
    reserved_amount INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT`;
  yield* sql`CREATE INDEX research_questions_v2_study_idx ON research_questions_v2(study_id, created_at)`;
  yield* sql`CREATE TABLE research_question_v2_receipts (
    project_id TEXT NOT NULL,
    question_id TEXT NOT NULL REFERENCES research_questions_v2(question_id),
    idempotency_key TEXT NOT NULL,
    action TEXT NOT NULL CHECK(action IN ('confirm','decline','hold','free_text')),
    option_id TEXT,
    result_json TEXT NOT NULL CHECK(json_valid(result_json)),
    created_at INTEGER NOT NULL,
    PRIMARY KEY(question_id, idempotency_key)
  ) STRICT`;
  yield* sql`CREATE TABLE research_study_targets (
    target_id TEXT NOT NULL,
    project_id TEXT NOT NULL REFERENCES projection_projects(project_id),
    label TEXT NOT NULL,
    mode TEXT NOT NULL CHECK(mode IN ('local','ssh')),
    enrollment_generation INTEGER NOT NULL,
    enrollment_digest TEXT NOT NULL,
    public_key_pem TEXT NOT NULL,
    private_key_pem TEXT NOT NULL,
    config_json TEXT NOT NULL CHECK(json_valid(config_json)),
    created_at INTEGER NOT NULL,
    PRIMARY KEY(project_id, target_id)
  ) STRICT`;
  yield* sql`CREATE TABLE research_study_runs (
    run_id TEXT PRIMARY KEY,
    study_id TEXT NOT NULL REFERENCES research_studies(study_id),
    project_id TEXT NOT NULL,
    authority_id TEXT NOT NULL,
    question_id TEXT NOT NULL REFERENCES research_questions_v2(question_id),
    job_id TEXT NOT NULL,
    attempt_id TEXT NOT NULL,
    dispatch_id TEXT NOT NULL,
    operation_key TEXT NOT NULL,
    target_id TEXT NOT NULL,
    target_mode TEXT NOT NULL CHECK(target_mode IN ('local','ssh')),
    policy TEXT NOT NULL,
    placement_reason TEXT NOT NULL,
    condition_label TEXT NOT NULL,
    command TEXT NOT NULL,
    invocation TEXT,
    workspace_dir TEXT,
    status TEXT NOT NULL,
    execution TEXT NOT NULL,
    exit_code INTEGER,
    baseline_value REAL,
    condition_value REAL,
    unit TEXT,
    stdout_tail TEXT NOT NULL DEFAULT '',
    stderr_tail TEXT NOT NULL DEFAULT '',
    metrics_json TEXT CHECK(metrics_json IS NULL OR json_valid(metrics_json)),
    checks_json TEXT CHECK(checks_json IS NULL OR json_valid(checks_json)),
    started_at INTEGER NOT NULL,
    finished_at INTEGER
  ) STRICT`;
  yield* sql`CREATE INDEX research_study_runs_study_idx ON research_study_runs(study_id, started_at)`;
});
