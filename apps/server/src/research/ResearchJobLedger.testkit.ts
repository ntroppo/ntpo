import { ProjectId } from "@ntpo/contracts";
import * as NodeSqliteClient from "@ntpo/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Deferred from "effect/Deferred";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";
import { runMigrations } from "../persistence/Migrations.ts";
import { openTrustedJobLedger } from "./ResearchJobLedger.ts";
import {
  JobIntent,
  LedgerScope,
  OperationKey,
  type AdmissionReceipt,
  type Observation,
} from "./researchJobLedgerModel.ts";

export const scope = LedgerScope.make({
  projectId: ProjectId.make("project-a"),
  authorityId: LedgerScope.fields.authorityId.make("authority-a"),
});
export const unit = "cpu_ms";
export const key = OperationKey.make;
export const spec = (amount: number) =>
  JobIntent.make({
    version: 1,
    targetId: JobIntent.fields.targetId.make("fixture-host"),
    recipeDigest: "a".repeat(64),
    parameters: ["synthetic condition"],
    unit,
    amount,
  });

export const observation = (
  binding: AdmissionReceipt,
  kind: Observation["kind"],
  sequence: number,
  cumulative: number,
): Observation => ({
  binding,
  kind,
  sequence,
  cumulative,
  receiptKey: "receipt-" + sequence,
  unit,
  proofDigest: "b".repeat(64),
});

export const connect = <A, E, R>(filename: string, work: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`PRAGMA foreign_keys = ON`;
    yield* sql`PRAGMA busy_timeout = 5000`;
    return yield* work;
  }).pipe(
    Effect.provide(
      NodeSqliteClient.layer({
        filename,
        readerWorker: false,
        writerWorker: true,
        checkpointWorker: false,
      }),
    ),
  );

export const fixture = Effect.fn("ResearchJobLedgerTest.fixture")(function* (capacity: number) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.join(yield* fs.makeTempDirectoryScoped(), "ledger.sqlite");
  yield* connect(
    file,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations();
      yield* sql`INSERT INTO projection_projects(project_id,title,workspace_root,scripts_json,created_at,updated_at)
      VALUES (${scope.projectId},'fixture','/fixture','[]','2026-12-07','2026-12-07')`;
      yield* (yield* openTrustedJobLedger(scope)).fund({ unit, capacity });
    }),
  );
  return file;
});

export const counts = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const [row] = yield* sql`SELECT
    (SELECT COUNT(*) FROM research_job_intents) AS intents,
    (SELECT COUNT(*) FROM research_job_attempts) AS attempts,
    (SELECT COUNT(*) FROM research_job_receipts) AS receipts,
    (SELECT COUNT(*) FROM research_job_holds) AS holds,
    (SELECT COUNT(*) FROM research_job_outbox) AS outbox,
    (SELECT COUNT(*) FROM research_job_observations) AS observations`;
  return row;
});

export interface ScriptedJobPort {
  readonly submit: (
    receipt: AdmissionReceipt,
    intent: typeof JobIntent.Type,
  ) => Effect.Effect<Observation | null>;
  readonly lookup: (receipt: AdmissionReceipt) => Effect.Effect<Observation | null>;
}

export const stepScriptedJob = Effect.fn("ResearchJobLedger.stepScripted")(function* (
  ledger: Effect.Success<ReturnType<typeof openTrustedJobLedger>>,
  receipt: AdmissionReceipt,
  port: ScriptedJobPort,
) {
  const next = yield* ledger.claim(receipt);
  if (next._tag === "closed") return;
  const observation = yield* next._tag === "submit"
    ? port.submit(receipt, next.intent)
    : port.lookup(receipt);
  if (observation !== null) yield* ledger.observeTrusted(receipt, observation);
});

export const raceConnections = <A, E, R>(
  filename: string,
  left: Effect.Effect<A, E, R>,
  right: Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const leftReady = yield* Deferred.make<void>();
    const rightReady = yield* Deferred.make<void>();
    const meet = (
      own: Deferred.Deferred<void>,
      peer: Deferred.Deferred<void>,
      work: Effect.Effect<A, E, R>,
    ) =>
      connect(
        filename,
        Effect.gen(function* () {
          yield* Deferred.succeed(own, undefined);
          yield* Deferred.await(peer);
          return yield* work;
        }),
      );
    return yield* Effect.all(
      [meet(leftReady, rightReady, left), meet(rightReady, leftReady, right)],
      { concurrency: "unbounded" },
    );
  });
