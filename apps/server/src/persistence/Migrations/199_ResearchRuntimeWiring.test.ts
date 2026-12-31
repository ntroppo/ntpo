import { assert, it } from "@effect/vitest";
import * as NodeSqliteClient from "@ntpo/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import { runMigrations } from "../Migrations.ts";

it.effect("upgrades a populated research database and records 199 once", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* runMigrations({ toMigrationInclusive: 198 });
    yield* sql`INSERT INTO research_reports VALUES ('r', 'p', '2026-12-05')`;
    assert.deepStrictEqual(yield* runMigrations(), [
      [199, "ResearchRuntimeWiring"],
      [200, "ResearchJobLedger"],
      [201, "ResearchPersonAllocation"],
      [202, "ResearchPlanning"],
      [203, "ResearchStudyReports"],
      [204, "ResearchStudyFlow"],
      [205, "ResearchStudyExecution"],
      [206, "ResearchStudyLocale"],
      [207, "ChannelKindNtpo"],
      [208, "BotWorkspacePaths"],
      [209, "ResearchDesktopContinuity"],
      [210, "ResearchStudyEntries"],
      [211, "ResearchWorkspaceState"],
      [212, "ResearchStudyWorkspaceMode"],
      [213, "ResearchLiveProgress"],
      [214, "ResearchStudyStages"],
      [215, "ResearchReviewWorkbench"],
      [216, "NtpoclawTableNames"],
      [217, "NtpoStoredNames"],
      [218, "ResearchExperimentLog"],
      [219, "ResearchStudyReviews"],
      [220, "ScheduledTaskPrecheck"],
    ]);
    assert.deepStrictEqual(yield* sql`SELECT report_id FROM research_reports`, [
      { report_id: "r" },
    ]);
    assert.isEmpty(yield* runMigrations());
    for (const name of [
      "research_direction_admissions",
      "research_direction_injections",
      "research_approval_checks",
      "research_feedback_dispatches",
    ]) {
      assert.lengthOf(
        yield* sql`SELECT name FROM sqlite_schema WHERE type = 'table' AND name = ${name}`,
        1,
      );
    }
  }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
);
