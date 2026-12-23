import { ProjectId } from "@ntpo/contracts";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as SqlClient from "effect/sql/SqlClient";

import {
  app,
  grantFor,
  host,
  newDecision,
  provision,
  rows,
} from "../src/research/ResearchAllocation.testkit.ts";
import { openTrustedJobLedger } from "../src/research/ResearchJobLedger.ts";
import { reserveGrant } from "../src/research/ResearchAllocationConsent.ts";
import { ResearchService } from "../src/research/ResearchService.ts";
import { runMigrateDevDb } from "./migrate-dev-db.ts";
import { createFixtureSource, withDatabase } from "./migrate-dev-db.testkit.ts";

const keptProject = ProjectId.make("project-kept");

const admitOnePlannedJob = Effect.gen(function* () {
  const setup = yield* provision;
  const grant = yield* grantFor(setup, yield* newDecision, 1);
  yield* reserveGrant(setup.person.request, setup.scope, grant.id);
  yield* (yield* ResearchService).cardCreate({
    projectId: keptProject,
    kind: "proposal",
    question: "Keep the baseline?",
    options: [
      { id: "a", label: "Keep", rationale: "", cost: "", recommended: false, evidenceRef: null },
    ],
  });
  return setup.scope;
});

it.effect.each([
  { projects: 5, planned: 1 },
  { projects: 1, planned: 0 },
])(
  "regression: a dev copy of a source with planned research jobs keeps research reads working (projects=$projects)",
  ({ projects, planned }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const sourceDir = yield* fs.makeTempDirectoryScoped({ prefix: "migrate-dev-db-research-" });
      const destDir = yield* fs.makeTempDirectoryScoped({
        prefix: "migrate-dev-db-research-dest-",
      });
      const source = yield* createFixtureSource(sourceDir);
      yield* withDatabase(
        source,
        Effect.flatMap(SqlClient.SqlClient, (sql) => sql`DELETE FROM auth_sessions`),
      );
      const scope = yield* admitOnePlannedJob.pipe(Effect.provide(app(source)));

      const result = yield* runMigrateDevDb(
        { baseDir: destDir, source, projects, threadsPerProject: 10 },
        { sharedHome: sourceDir },
      );

      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        assert.deepStrictEqual(yield* sql.unsafe("PRAGMA foreign_key_check").unprepared, []);
        assert.equal((yield* rows).links, planned);
        const research = yield* ResearchService;
        const inbox = yield* research.inboxList({ projectId: keptProject });
        assert.deepStrictEqual(
          inbox.cards.map((card) => card.question),
          ["Keep the baseline?"],
        );
        yield* research.compassGet({ projectId: keptProject });
        if (planned > 0) {
          assert.equal((yield* (yield* openTrustedJobLedger(scope)).balance()).capacity, 100);
        }
        const [guards] = yield* sql<{ count: number }>`
          SELECT COUNT(*) AS count FROM sqlite_master
          WHERE type = 'trigger' AND name = 'research_offer_no_delete'`;
        assert.equal(guards?.count, 1);
      }).pipe(Effect.provide(app(result.databasePath)));
    }).pipe(Effect.scoped, Effect.provide(host)),
);
