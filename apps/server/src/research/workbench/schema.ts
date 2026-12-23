// The offline worker and migration 215 install the same schema in their respective SQLite connections.
export const tables = {
  versions: "rw_report_versions",
  claims: "rw_claims",
  evidence: "rw_evidence_refs",
  comparisons: "rw_comparisons",
  decisions: "rw_review_decisions",
  questions: "rw_questions",
  replies: "rw_replies",
  plans: "rw_next_plans",
  checkpoints: "rw_checkpoints",
  exports: "rw_plan_exports",
  results: "rw_plan_results",
  handoffs: "rw_handoff_records",
} as const;
const generated = (name: string, field: string, type = "TEXT") =>
  name + " " + type + " GENERATED ALWAYS AS (json_extract(body,'$." + field + "')) STORED NOT NULL";
const ref = (key: string, table: string) =>
  "FOREIGN KEY(project_id," + key + ") REFERENCES " + table + "(project_id,id)";
function entity(name: string, extra: string[], refs: string[] = []) {
  return (
    "CREATE TABLE IF NOT EXISTS " +
    name +
    " (project_id TEXT NOT NULL REFERENCES rw_projects(project_id) ON DELETE CASCADE,id TEXT NOT NULL,body TEXT NOT NULL CHECK(json_valid(body) AND json_extract(body,'$.id')=id)," +
    [...extra, "PRIMARY KEY(project_id,id)", ...refs].join(",") +
    ") STRICT"
  );
}
const version = generated("version_id", "version"),
  claim = generated("claim_id", "claim"),
  question = generated("question_id", "question");
const v = ref("version_id", tables.versions),
  c = ref("claim_id", tables.claims),
  q = ref("question_id", tables.questions);
export const schema = [
  `CREATE TABLE IF NOT EXISTS rw_projects(project_id TEXT PRIMARY KEY,body TEXT NOT NULL CHECK(json_valid(body)),
 ${generated("name", "name")} CHECK(length(name) BETWEEN 1 AND 80),${generated("phase", "phase")} CHECK(phase IN ('explore','experiment','submit','review','closed')),
 ${generated("revision", "revision", "INTEGER")},${generated("is_sample", "sample", "INTEGER")},deleting INTEGER NOT NULL DEFAULT 0 CHECK(deleting IN(0,1))) STRICT`,
  entity("rw_team_events", []),
  entity("rw_experiments", []),
  entity(
    "rw_runs",
    [
      generated("external_source", "source"),
      generated("external_run_id", "externalId"),
      generated("state", "state") +
        " CHECK(state IN ('planned','queued','running','completed','failed','cancelled','unknown'))",
    ],
    ["UNIQUE(project_id,external_source,external_run_id)"],
  ),
  entity("rw_reports", []),
  entity(
    tables.versions,
    [generated("seq", "seq", "INTEGER"), generated("bundle_sha256", "hash")],
    ["UNIQUE(project_id,seq)", "UNIQUE(project_id,bundle_sha256)"],
  ),
  "CREATE TABLE IF NOT EXISTS rw_report_version_runs(project_id TEXT,version_id TEXT,run_id TEXT,PRIMARY KEY(project_id,version_id,run_id)," +
    v +
    "," +
    ref("run_id", "rw_runs") +
    ") STRICT",
  "CREATE TABLE IF NOT EXISTS rw_artifacts(sha256 TEXT PRIMARY KEY CHECK(length(sha256)=64),bytes INTEGER NOT NULL,media_type TEXT NOT NULL) STRICT",
  "CREATE TABLE IF NOT EXISTS rw_version_artifacts(project_id TEXT,version_id TEXT,logical_name TEXT,sha256 TEXT NOT NULL REFERENCES rw_artifacts,PRIMARY KEY(project_id,version_id,logical_name),FOREIGN KEY(project_id,version_id) REFERENCES rw_report_versions(project_id,id) ON DELETE CASCADE) STRICT",
  entity(
    tables.claims,
    [
      version,
      generated("kind", "kind") +
        " CHECK(kind IN ('observation','comparison','causal','generalization'))",
      generated("quoted_text", "quote"),
    ],
    [v],
  ),
  entity(tables.evidence, [version, claim, generated("excerpt_sha256", "digest")], [v, c]),
  "CREATE TABLE IF NOT EXISTS rw_claim_evidence(project_id TEXT REFERENCES rw_projects ON DELETE CASCADE,claim_id TEXT,evidence_id TEXT,role TEXT CHECK(role IN('support','counter','reference','control')),PRIMARY KEY(project_id,claim_id,evidence_id,role)," +
    c +
    "," +
    ref("evidence_id", tables.evidence) +
    ") STRICT",
  entity(
    "rw_metrics",
    [version, generated("evidence_id", "evidence")],
    [v, ref("evidence_id", tables.evidence)],
  ),
  entity(tables.comparisons, [version, claim], [v, c]),
  entity(
    tables.decisions,
    [
      version,
      claim,
      generated("status", "status") + " CHECK(status IN ('supported','needs_evidence','rejected'))",
      generated("evidence_set_sha256", "digest"),
    ],
    [v, c],
  ),
  entity(tables.questions, [version, claim], [v, c]),
  entity(tables.replies, [version, question], [v, q]),
  entity(tables.handoffs, [version, question, generated("preview_sha256", "hash")], [v, q]),
  entity(
    tables.plans,
    [
      version,
      question,
      generated("revision", "revision", "INTEGER"),
      "execution_authorized INTEGER NOT NULL DEFAULT 0 CHECK(execution_authorized=0 AND coalesce(json_extract(body,'$.executionAuthorized'),0)=0)",
    ],
    [v, q],
  ),
  entity(
    tables.exports,
    [version, generated("plan_id", "plan")],
    [v, ref("plan_id", tables.plans)],
  ),
  entity(
    tables.results,
    [version, generated("plan_id", "plan")],
    [v, ref("plan_id", tables.plans)],
  ),
  entity(tables.checkpoints, [version], [v]),
  "CREATE TABLE IF NOT EXISTS rw_workspace_resume(project_id TEXT PRIMARY KEY REFERENCES rw_projects ON DELETE CASCADE,body TEXT NOT NULL CHECK(json_valid(body))) STRICT",
  "CREATE TABLE IF NOT EXISTS rw_idempotency(request_id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES rw_projects ON DELETE CASCADE,method TEXT NOT NULL,input_sha256 TEXT NOT NULL,response_json TEXT NOT NULL,created_at_utc TEXT NOT NULL) STRICT",
  "CREATE VIRTUAL TABLE IF NOT EXISTS rw_search USING fts5(project_id UNINDEXED,version_id UNINDEXED,target_id UNINDEXED,body,tokenize='unicode61')",
  ...[
    tables.versions,
    "rw_version_artifacts",
    tables.claims,
    tables.evidence,
    tables.comparisons,
    tables.decisions,
    tables.checkpoints,
    tables.plans,
    tables.exports,
    tables.handoffs,
  ].flatMap((name) =>
    ["UPDATE", "DELETE"].map(
      (action) =>
        "CREATE TRIGGER IF NOT EXISTS " +
        name +
        "_immutable_" +
        action +
        " BEFORE " +
        action +
        " ON " +
        name +
        " WHEN EXISTS(SELECT 1 FROM rw_projects WHERE project_id=OLD.project_id AND deleting=0) BEGIN SELECT RAISE(ABORT,'IMMUTABLE'); END",
    ),
  ),
];
