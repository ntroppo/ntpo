import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE research_planning_projects(
 project TEXT PRIMARY KEY REFERENCES projection_projects(project_id),
 policy TEXT NOT NULL CHECK(policy IN ('fast-result','throughput-fairness','resource-saving')),
 policy_revision INTEGER NOT NULL CHECK(policy_revision BETWEEN 1 AND 9007199254740991),
 queue_revision INTEGER NOT NULL CHECK(queue_revision BETWEEN 0 AND 9007199254740991),
 queue TEXT NOT NULL CHECK(json_valid(queue) AND json_array_length(queue)<=64)
 ) STRICT`;
  yield* sql`CREATE UNIQUE INDEX research_planning_link_binding ON research_allocation_links(challenge,job_id,project_id)`;
  yield* sql`CREATE TABLE research_planning_revisions(
 project TEXT NOT NULL REFERENCES research_planning_projects(project),policy_revision INTEGER NOT NULL,queue_revision INTEGER NOT NULL,
 policy TEXT NOT NULL,queue TEXT NOT NULL,PRIMARY KEY(project,policy_revision,queue_revision)
 ) STRICT`;
  for (const event of ["INSERT", "UPDATE"]) {
    yield* sql.unsafe(`CREATE TRIGGER research_planning_record_${event} AFTER ${event} ON research_planning_projects BEGIN
      INSERT INTO research_planning_revisions VALUES(NEW.project,NEW.policy_revision,NEW.queue_revision,NEW.policy,NEW.queue);
      DELETE FROM research_planning_revisions WHERE rowid IN (SELECT rowid FROM research_planning_revisions WHERE project=NEW.project ORDER BY rowid DESC LIMIT -1 OFFSET 32);
    END`);
  }
  yield* sql`CREATE TABLE research_planning_admissions(
 grant_id TEXT PRIMARY KEY REFERENCES research_allocation_links(challenge),
 job_id TEXT NOT NULL UNIQUE REFERENCES research_job_intents(job_id),
 project TEXT NOT NULL REFERENCES research_planning_projects(project),
 run TEXT NOT NULL,target TEXT NOT NULL,cpu_milli INTEGER NOT NULL CHECK(cpu_milli>0),
 ram_bytes INTEGER NOT NULL CHECK(ram_bytes>0), device TEXT, partition TEXT,token TEXT NOT NULL UNIQUE,
 planned_at INTEGER NOT NULL, provenance TEXT NOT NULL CHECK(json_valid(provenance) AND length(provenance)<=2048), UNIQUE(grant_id,project), FOREIGN KEY(grant_id,job_id,project) REFERENCES research_allocation_links(challenge,job_id,project_id)
 ) STRICT`;
  yield* sql`CREATE TABLE research_planning_recent(
  grant_id TEXT PRIMARY KEY , project TEXT NOT NULL,
  record TEXT NOT NULL CHECK(json_valid(record) AND length(record)<=131072), FOREIGN KEY(grant_id,project) REFERENCES research_planning_admissions(grant_id,project)
 ) STRICT`;
  yield* sql`CREATE INDEX research_planning_recent_project ON research_planning_recent(project)`;
  yield* sql`CREATE TRIGGER research_planning_bound_history AFTER INSERT ON research_planning_recent BEGIN
 DELETE FROM research_planning_recent WHERE rowid IN (SELECT rowid FROM research_planning_recent WHERE project=NEW.project ORDER BY rowid DESC LIMIT -1 OFFSET 32);
 END`;
  yield* sql`CREATE INDEX research_planning_service ON research_planning_admissions(project,run)`;
});
