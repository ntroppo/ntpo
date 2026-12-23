import { assert, it } from "@effect/vitest";
import * as NodeSqliteClient from "@ntpo/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import { runMigrations } from "../Migrations.ts";

const tables = [
  "research_compass",
  "research_evidence",
  "research_decision_cards",
  "research_decisions",
  "research_reports",
  "research_report_versions",
  "research_review_rounds",
  "research_review_comments",
  "research_review_placements",
  "research_gate_checks",
] as const;

const tableNames = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql<{ readonly name: string }>`
    SELECT name FROM sqlite_schema WHERE type = 'table' AND name LIKE 'research_%' ORDER BY name
  `;
  return rows.map((row) => row.name);
});

it.effect("creates the research tables on a fresh database", () =>
  Effect.gen(function* () {
    yield* runMigrations({ toMigrationInclusive: 198 });
    assert.deepStrictEqual(yield* tableNames, [...tables].sort());
    assert.isEmpty(yield* runMigrations({ toMigrationInclusive: 198 }));
  }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
);

it.effect("adds only new tables to an existing database and keeps its rows", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* runMigrations({ toMigrationInclusive: 197 });
    assert.isEmpty(yield* tableNames);
    yield* sql`INSERT INTO thread_run_results (thread_id, run_id, report_json, reported_at)
      VALUES ('thread-1', 'run-1', '{"outcome":"succeeded"}', '2026-12-05T00:00:00.000Z')`;
    const before = yield* sql<{ readonly name: string; readonly sql: string }>`
      SELECT name, sql FROM sqlite_schema WHERE tbl_name NOT LIKE 'research%' ORDER BY name
    `;
    assert.deepStrictEqual(yield* runMigrations({ toMigrationInclusive: 198 }), [
      [198, "ResearchDomain"],
    ]);
    const after = yield* sql<{ readonly name: string; readonly sql: string }>`
      SELECT name, sql FROM sqlite_schema WHERE tbl_name NOT LIKE 'research%' ORDER BY name
    `;
    assert.deepStrictEqual(after, before);
    assert.deepStrictEqual(yield* tableNames, [...tables].sort());
    const kept = yield* sql<{ readonly reportJson: string }>`
      SELECT report_json AS "reportJson" FROM thread_run_results WHERE thread_id = 'thread-1'
    `;
    assert.deepStrictEqual(kept, [{ reportJson: '{"outcome":"succeeded"}' }]);
  }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
);

it.effect("refuses edits to a locked decision and to a recorded placement", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* runMigrations({ toMigrationInclusive: 198 });
    yield* sql`INSERT INTO research_decisions (decision_id, project_id, card_id, thread_id,
      question, choice_json, rules_json, status, locked_at, withdrawn_at)
      VALUES ('rd_1', 'p', NULL, NULL, 'q', '{}', '[]', 'locked', '2026-12-05', NULL)`;
    const edit = yield* Effect.exit(
      sql`UPDATE research_decisions SET question = 'changed' WHERE decision_id = 'rd_1'`,
    );
    assert.isTrue(edit._tag === "Failure");
    yield* sql`UPDATE research_decisions SET status = 'withdrawn', withdrawn_at = '2026-12-06'
      WHERE decision_id = 'rd_1'`;
    yield* sql`INSERT INTO research_reports (report_id, project_id, created_at)
      VALUES ('r', 'p', '2026-12-05')`;
    yield* sql`INSERT INTO research_review_comments (comment_id, report_id, round_opened, body,
      state, anchor_json, created_at, updated_at)
      VALUES ('c', 'r', 1, 'b', 'open', '{}', '2026-12-05', '2026-12-05')`;
    yield* sql`INSERT INTO research_review_placements (comment_id, round, version, status,
      placement_json, carried_forward) VALUES ('c', 1, 1, 'resolved', '{}', 0)`;
    const moved = yield* Effect.exit(
      sql`UPDATE research_review_placements SET status = 'drifted' WHERE comment_id = 'c'`,
    );
    assert.isTrue(moved._tag === "Failure");
  }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
);
