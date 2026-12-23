import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE research_allocation_offers(
    authority_id TEXT PRIMARY KEY, installation TEXT NOT NULL, project_id TEXT NOT NULL REFERENCES projection_projects(project_id),
    unit TEXT NOT NULL CHECK(unit IN ('cpu_ms','usd_micros','eur_micros')),
    capacity INTEGER NOT NULL CHECK(capacity BETWEEN 1 AND 9007199254740991),
    issued INTEGER NOT NULL, expires INTEGER NOT NULL CHECK(expires>issued AND expires-issued<=300000),
    verifier TEXT UNIQUE NOT NULL, consumed INTEGER CHECK(consumed IS NULL OR (consumed>=issued AND consumed<expires)),
    redeemed_by TEXT, CHECK((consumed IS NULL)=(redeemed_by IS NULL)), UNIQUE(authority_id,project_id,unit)
  ) STRICT`;
  yield* sql`CREATE TABLE research_allocation_owners(
    authority_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, unit TEXT NOT NULL,
    session_id TEXT NOT NULL, subject TEXT NOT NULL, redeemed INTEGER NOT NULL,
    FOREIGN KEY(authority_id,project_id,unit) REFERENCES research_allocation_offers(authority_id,project_id,unit),
    FOREIGN KEY(project_id,authority_id,unit) REFERENCES research_job_accounts(project_id,authority_id,unit),
    UNIQUE(authority_id,session_id)
  ) STRICT`;
  yield* sql`CREATE TABLE research_allocation_delegations(
    authority_id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0), issuer TEXT NOT NULL,
    terms TEXT NOT NULL CHECK(json_valid(terms)), issued INTEGER NOT NULL,
    PRIMARY KEY(authority_id,revision), FOREIGN KEY(authority_id,issuer) REFERENCES research_allocation_owners(authority_id,session_id)
  ) STRICT`;
  yield* sql`CREATE TABLE research_allocation_revocations(
    authority_id TEXT NOT NULL, revision INTEGER NOT NULL, revoked INTEGER NOT NULL,
    PRIMARY KEY(authority_id,revision), FOREIGN KEY(authority_id,revision) REFERENCES research_allocation_delegations(authority_id,revision)
  ) STRICT`;
  yield* sql`CREATE TABLE research_allocation_challenges(
    id TEXT PRIMARY KEY, authority_id TEXT NOT NULL, delegation INTEGER NOT NULL,
    decision_id TEXT NOT NULL REFERENCES research_decisions(decision_id), revision INTEGER NOT NULL CHECK(revision>0),
    content TEXT NOT NULL CHECK(json_valid(content)), digest TEXT NOT NULL, issued INTEGER NOT NULL, expires INTEGER NOT NULL,
    UNIQUE(authority_id,decision_id,revision), UNIQUE(id,authority_id),
    FOREIGN KEY(authority_id,delegation) REFERENCES research_allocation_delegations(authority_id,revision)
  ) STRICT`;
  yield* sql`CREATE TABLE research_allocation_grants(
    challenge TEXT PRIMARY KEY, authority_id TEXT NOT NULL, responder TEXT NOT NULL, confirmed INTEGER NOT NULL, response TEXT NOT NULL,
    FOREIGN KEY(challenge,authority_id) REFERENCES research_allocation_challenges(id,authority_id),
    FOREIGN KEY(authority_id,responder) REFERENCES research_allocation_owners(authority_id,session_id),
    UNIQUE(challenge,authority_id)
  ) STRICT`;
  yield* sql`CREATE TABLE research_allocation_grant_revocations(
    challenge TEXT PRIMARY KEY REFERENCES research_allocation_grants(challenge), revoked INTEGER NOT NULL
  ) STRICT`;
  yield* sql`CREATE TABLE research_allocation_links(
    challenge TEXT PRIMARY KEY, project_id TEXT NOT NULL, authority_id TEXT NOT NULL, job_id TEXT UNIQUE NOT NULL,
    FOREIGN KEY(challenge,authority_id) REFERENCES research_allocation_grants(challenge,authority_id),
    FOREIGN KEY(job_id,project_id,authority_id) REFERENCES research_job_intents(job_id,project_id,authority_id)
  ) STRICT`;
  yield* sql`CREATE TRIGGER research_offer_terms_fixed BEFORE UPDATE OF authority_id,installation,project_id,unit,capacity,issued,expires,verifier ON research_allocation_offers
    BEGIN SELECT RAISE(ABORT,'Immutable enrollment offer'); END`;
  yield* sql`CREATE TRIGGER research_offer_consume_once BEFORE UPDATE OF consumed,redeemed_by ON research_allocation_offers WHEN OLD.consumed IS NOT NULL OR NEW.consumed IS NULL
    BEGIN SELECT RAISE(ABORT,'Enrollment capability already consumed'); END`;
  yield* sql`CREATE TRIGGER research_offer_no_delete BEFORE DELETE ON research_allocation_offers
    BEGIN SELECT RAISE(ABORT,'Retain enrollment record'); END`;
  for (const table of [
    "owners",
    "delegations",
    "revocations",
    "challenges",
    "grants",
    "grant_revocations",
    "links",
  ]) {
    for (const op of ["UPDATE", "DELETE"]) {
      yield* sql.unsafe(`CREATE TRIGGER research_allocation_${table}_no_${op} BEFORE ${op} ON research_allocation_${table}
        BEGIN SELECT RAISE(ABORT,'Immutable allocation record'); END`);
    }
  }
});
