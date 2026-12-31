import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as SqlClient from "effect/sql/SqlClient";
import { runMigrations } from "../Migrations.ts";
import { connect } from "../../research/ResearchJobLedger.testkit.ts";

it.effect("applies 204_ResearchStudyFlow idempotently and passes foreign key check", () =>
  Effect.gen(function* () {
    const file = (yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped()) + "/study.db";
    yield* connect(
      file,
      Effect.gen(function* () {
        yield* runMigrations({ toMigrationInclusive: 203 });
        const sql = yield* SqlClient.SqlClient;
        yield* sql`INSERT INTO projection_projects(project_id,title,workspace_root,scripts_json,created_at,updated_at) VALUES ('p','p','/p','[]','t','t')`;
      }),
    );
    yield* connect(
      file,
      Effect.gen(function* () {
        assert.deepStrictEqual(yield* runMigrations(), [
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
        const tables = yield* sql<{ name: string }>`
          SELECT name FROM sqlite_schema WHERE type = 'table' AND name IN (
            'research_studies',
            'research_questions_v2',
            'research_question_v2_receipts',
            'research_study_targets',
            'research_study_runs'
          ) ORDER BY name
        `;
        assert.deepStrictEqual(
          tables.map((t) => t.name),
          [
            "research_question_v2_receipts",
            "research_questions_v2",
            "research_studies",
            "research_study_runs",
            "research_study_targets",
          ],
        );
        assert.deepStrictEqual(yield* sql`PRAGMA foreign_key_check`, []);
      }),
    );
    assert.deepStrictEqual(yield* connect(file, runMigrations()), []);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect(
  "upgrades workspace state without losing settings or mixing study and project stages",
  () =>
    Effect.gen(function* () {
      const file =
        (yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped()) + "/workspace.db";
      yield* connect(
        file,
        Effect.gen(function* () {
          yield* runMigrations({ toMigrationInclusive: 213 });
          const sql = yield* SqlClient.SqlClient;
          for (const kind of ["setup_draft", "study_team", "project_shortcuts"]) {
            yield* sql`INSERT INTO research_workspace_state VALUES ('project','old',${kind},'{"retained":true}',99)`;
          }
          const before = yield* sql`SELECT * FROM research_workspace_state ORDER BY kind`;
          yield* runMigrations();
          assert.deepStrictEqual(
            yield* sql`SELECT * FROM research_workspace_state ORDER BY kind`,
            before,
          );
          for (const scope of ["", "study"])
            yield* sql`INSERT INTO research_workspace_state VALUES ('project',${scope},'study_stages','{}',100)`;
          assert.isTrue(
            yield* Effect.isFailure(
              sql`INSERT INTO research_workspace_state VALUES ('project','','study_stages','{}',101)`,
            ),
          );
          assert.isTrue(
            yield* Effect.isFailure(
              sql`INSERT INTO research_workspace_state VALUES ('project','','bogus','{}',101)`,
            ),
          );
          assert.deepStrictEqual(yield* runMigrations(), []);
        }),
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
