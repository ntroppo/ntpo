import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as NodeSqliteClient from "@ntpo/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";
import { runMigrations } from "../Migrations.ts";

it.effect(
  "upgrades a populated 199 file once without creating synthetic work or changing legacy evidence",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const filename = path.join(yield* fs.makeTempDirectoryScoped(), "upgrade.sqlite");
      const connect = () => NodeSqliteClient.layer({ filename });
      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* runMigrations({ toMigrationInclusive: 199 });
        yield* sql`INSERT INTO research_reports VALUES ('prior', 'project', '2026-12-05')`;
      }).pipe(Effect.provide(connect()));
      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        assert.deepStrictEqual(yield* runMigrations(), [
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
        assert.deepStrictEqual(yield* sql`SELECT * FROM research_reports`, [
          { report_id: "prior", project_id: "project", created_at: "2026-12-05" },
        ]);
        assert.deepStrictEqual(yield* sql`SELECT COUNT(*) AS total FROM research_job_intents`, [
          { total: 0 },
        ]);
        assert.deepStrictEqual(yield* sql`PRAGMA foreign_key_check`, []);
      }).pipe(Effect.provide(connect()));
      yield* Effect.gen(function* () {
        assert.deepStrictEqual(yield* runMigrations(), []);
      }).pipe(Effect.provide(connect()));
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
it.effect(
  "opens an empty SQLite file with an empty ledger and records its schema exactly once",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const filename = path.join(yield* fs.makeTempDirectoryScoped(), "empty.sqlite");
      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const applied = yield* runMigrations();
        assert.deepStrictEqual(
          applied.filter(([id]) => id >= 200),
          [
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
          ],
        );
        assert.deepStrictEqual(
          yield* sql`SELECT name FROM sqlite_schema WHERE type='table'
        AND name GLOB 'research_job_*' ORDER BY name`,
          [
            { name: "research_job_accounts" },
            { name: "research_job_attempts" },
            { name: "research_job_holds" },
            { name: "research_job_intents" },
            { name: "research_job_observations" },
            { name: "research_job_outbox" },
            { name: "research_job_receipts" },
          ],
        );
        assert.deepStrictEqual(yield* sql`SELECT COUNT(*) AS rows FROM research_job_accounts`, [
          { rows: 0 },
        ]);
      }).pipe(Effect.provide(NodeSqliteClient.layer({ filename })));
      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        assert.deepStrictEqual(yield* runMigrations(), []);
        assert.deepStrictEqual(
          yield* sql`SELECT name FROM effect_sql_migrations WHERE migration_id=200`,
          [{ name: "ResearchJobLedger" }],
        );
      }).pipe(Effect.provide(NodeSqliteClient.layer({ filename })));
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
