import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE research_study_revisions (
    report TEXT NOT NULL, version INTEGER NOT NULL CHECK(version BETWEEN 1 AND 64),
    authority TEXT NOT NULL REFERENCES research_allocation_owners(authority_id),
    challenge TEXT NOT NULL, material TEXT NOT NULL CHECK(length(CAST(material AS BLOB)) <= 98304 AND json_valid(material)),
    digest TEXT NOT NULL CHECK(length(digest)=64), evidence TEXT NOT NULL CHECK(length(CAST(evidence AS BLOB)) <= 98304 AND json_valid(evidence)),
    PRIMARY KEY(report,version), FOREIGN KEY(report,version) REFERENCES research_report_versions(report_id,version),
    FOREIGN KEY(challenge,authority) REFERENCES research_allocation_challenges(id,authority_id)
  ) STRICT`;
  for (const operation of ["UPDATE", "DELETE"]) {
    yield* sql.unsafe(
      `CREATE TRIGGER research_study_fixed_${operation} BEFORE ${operation} ON research_study_revisions BEGIN SELECT RAISE(ABORT,'Immutable study revision'); END`,
    );
  }
});
