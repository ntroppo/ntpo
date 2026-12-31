import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as SqlClient from "effect/sql/SqlClient";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { runMigrations } from "../Migrations.ts";
import { connect } from "../../research/ResearchJobLedger.testkit.ts";

it.effect("upgrades a 200 allocation without creating an owner, then reopens idempotently", () =>
  Effect.gen(function* () {
    const file = (yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped()) + "/upgrade.db";
    yield* connect(
      file,
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* runMigrations({ toMigrationInclusive: 200 });
        yield* sql`INSERT INTO projection_projects(project_id,title,workspace_root,scripts_json,created_at,updated_at) VALUES ('p','p','/p','[]','t','t')`;
        yield* sql`INSERT INTO research_job_accounts VALUES ('p','old','cpu_ms',100)`;
      }),
    );
    yield* connect(
      file,
      Effect.gen(function* () {
        assert.deepEqual(yield* runMigrations(), [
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
        const sql = yield* SqlClient.SqlClient;
        assert.deepEqual(yield* sql`SELECT * FROM research_allocation_owners`, []);
        assert.deepEqual(yield* sql`SELECT capacity FROM research_job_accounts`, [
          { capacity: 100 },
        ]);
        assert.deepEqual(yield* sql`PRAGMA foreign_key_check`, []);
      }),
    );
    assert.deepEqual(yield* connect(file, runMigrations()), []);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
