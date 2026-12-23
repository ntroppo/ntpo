import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as TestClock from "effect/testing/TestClock";
import { openTrustedJobLedger } from "./ResearchJobLedger.ts";
import {
  connect,
  raceConnections,
  stepScriptedJob,
  type ScriptedJobPort,
  counts,
  fixture,
  key,
  observation,
  scope,
  spec,
  unit,
} from "./ResearchJobLedger.testkit.ts";
import { JobIntent, LedgerScope, type Observation } from "./researchJobLedgerModel.ts";

it.effect(
  "binds holds and receipts to one funded project and authority and preserves exact integer and currency limits",
  () =>
    Effect.gen(function* () {
      const file = yield* fixture(Number.MAX_SAFE_INTEGER);
      yield* connect(
        file,
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const ledger = yield* openTrustedJobLedger(scope);
          const second = yield* openTrustedJobLedger({
            ...scope,
            authorityId: LedgerScope.fields.authorityId.make("authority-b"),
          });
          yield* second.fund({ unit: "usd_micros", capacity: 10 });
          assert.equal(
            (yield* Effect.flip(second.fund({ unit: "eur_micros", capacity: 10 })))._tag,
            "JobLedgerConflict",
          );
          assert.equal(
            (yield* Effect.flip(second.admit(key("same"), spec(10))))._tag,
            "JobLedgerConflict",
          );
          const a = yield* ledger.admit(key("same"), spec(Number.MAX_SAFE_INTEGER - 1));
          const b = yield* second.admit(key("same"), { ...spec(10), unit: "usd_micros" });
          assert.notEqual(a.dispatchId, b.dispatchId);
          assert.equal((yield* Effect.flip(second.claim(a)))._tag, "JobLedgerConflict");
          assert.equal((yield* Effect.flip(ledger.cancel(b)))._tag, "JobLedgerConflict");
          assert.equal(
            (yield* Effect.flip(
              second.status({ ...b, projectId: LedgerScope.fields.projectId.make("other") }),
            ))._tag,
            "JobLedgerConflict",
          );
          assert.equal(
            (yield* Effect.flip(ledger.admit(key("overflow"), spec(2))))._tag,
            "JobLedgerConflict",
          );
          for (const amount of [
            -1,
            0.5,
            Number.MAX_SAFE_INTEGER + 1,
            Number.POSITIVE_INFINITY,
            Number.NaN,
          ]) {
            assert.equal(
              (yield* Effect.flip(ledger.admit(key("bad"), { ...spec(1), amount })))._tag,
              "SchemaError",
            );
          }
          yield* ledger.admit(key("last-unit"), spec(1));
          yield* ledger.claim(a);
          for (const binding of [
            { ...a, jobId: b.jobId },
            { ...a, attemptId: b.attemptId },
            { ...a, dispatchId: b.dispatchId },
            { ...a, targetId: JobIntent.fields.targetId.make("other-host") },
          ]) {
            const event = observation(a, "completed", 1, 0);
            assert.equal(
              (yield* Effect.flip(ledger.observeTrusted(a, { ...event, binding })))._tag,
              "JobLedgerConflict",
            );
          }
          for (const cumulative of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
            assert.equal(
              (yield* Effect.flip(ledger.observeTrusted(a, observation(a, "meter", 1, cumulative))))
                ._tag,
              "SchemaError",
            );
          }
          const missingProof = { ...observation(a, "completed", 1, 0), proofDigest: "" };
          assert.equal(
            (yield* Effect.flip(ledger.observeTrusted(a, missingProof)))._tag,
            "SchemaError",
          );
          assert.equal(
            (yield* Effect.flip(
              sql`INSERT INTO research_job_outbox VALUES ('orphan','no-attempt')`,
            ))._tag,
            "SqlError",
          );
          assert.equal(
            (yield* Effect.flip(sql`INSERT INTO research_job_intents
        VALUES ('foreign','project-a','authority-b','cpu_ms','t','{}','digest')`))._tag,
            "SqlError",
          );
          assert.equal(
            (yield* Effect.flip(
              sql`INSERT INTO research_job_accounts VALUES ('missing-project','a','cpu_ms',1)`,
            ))._tag,
            "SqlError",
          );
          assert.deepStrictEqual(yield* counts, {
            intents: 3,
            receipts: 3,
            attempts: 3,
            holds: 3,
            outbox: 3,
            observations: 0,
          });
          assert.deepStrictEqual(yield* ledger.balance(), {
            unit,
            capacity: Number.MAX_SAFE_INTEGER,
            held: 1,
            uncertain: Number.MAX_SAFE_INTEGER - 1,
            spent: 0,
            available: 0,
          });
          yield* ledger.observeTrusted(
            a,
            observation(a, "completed", 1, Number.MAX_SAFE_INTEGER - 1),
          );
          assert.deepStrictEqual(yield* ledger.balance(), {
            unit,
            capacity: Number.MAX_SAFE_INTEGER,
            held: 1,
            uncertain: 0,
            spent: Number.MAX_SAFE_INTEGER - 1,
            available: 0,
          });
          assert.deepStrictEqual(yield* sql`PRAGMA foreign_key_check`, []);
        }),
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect(
  "rolls back a cut before commit and replays the committed receipt across independent connections",
  () =>
    Effect.gen(function* () {
      const file = yield* fixture(100);
      const submit = Effect.gen(function* () {
        const ledger = yield* openTrustedJobLedger(scope);
        return yield* ledger.admit(key("first"), spec(60));
      });
      yield* connect(
        file,
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`CREATE TRIGGER cut_before_commit BEFORE INSERT ON research_job_outbox BEGIN SELECT RAISE(ABORT,'cut before commit'); END`;
          assert.equal((yield* Effect.flip(submit))._tag, "SqlError");
          assert.deepStrictEqual(yield* counts, {
            intents: 0,
            receipts: 0,
            attempts: 0,
            holds: 0,
            outbox: 0,
            observations: 0,
          });
          assert.equal((yield* (yield* openTrustedJobLedger(scope)).balance()).available, 100);
          yield* sql`DROP TRIGGER cut_before_commit`;
        }),
      );
      const [a, b] = yield* raceConnections(file, submit, submit);
      assert.deepStrictEqual(a, b);
      assert.deepStrictEqual(yield* connect(file, submit), a);
      yield* connect(
        file,
        Effect.gen(function* () {
          const ledger = yield* openTrustedJobLedger(scope);
          assert.deepStrictEqual(yield* ledger.pending(), [a]);
          assert.deepStrictEqual(yield* ledger.pending(a.operationKey), []);
          const original = spec(60);
          const reordered: typeof JobIntent.Type = {
            unit,
            amount: 60,
            parameters: original.parameters,
            recipeDigest: original.recipeDigest,
            targetId: original.targetId,
            version: original.version,
          };
          assert.deepStrictEqual(yield* ledger.admit(a.operationKey, reordered, a.digest), a);
          const changed = { ...spec(60), parameters: ["changed"] };
          assert.equal(
            (yield* Effect.flip(ledger.admit(key("first"), changed, a.digest)))._tag,
            "JobLedgerConflict",
          );
          assert.equal(
            (yield* Effect.flip(ledger.admit(key("first"), changed)))._tag,
            "JobLedgerConflict",
          );
          assert.equal((yield* ledger.balance()).available, 40);
          assert.deepStrictEqual(yield* counts, {
            intents: 1,
            receipts: 1,
            attempts: 1,
            holds: 1,
            outbox: 1,
            observations: 0,
          });
        }),
      );
      const compete = (id: string) =>
        Effect.gen(function* () {
          const ledger = yield* openTrustedJobLedger(scope);
          return yield* Effect.result(ledger.admit(key(id), spec(40)));
        });
      const results = yield* raceConnections(file, compete("contender-a"), compete("contender-b"));
      assert.deepStrictEqual(results.map((r) => r._tag).sort(), ["Failure", "Success"]);
      for (const result of results)
        if (result._tag === "Failure") assert.equal(result.failure._tag, "JobLedgerConflict");
      yield* connect(
        file,
        Effect.gen(function* () {
          assert.equal((yield* (yield* openTrustedJobLedger(scope)).balance()).available, 0);
          assert.deepStrictEqual(yield* counts, {
            intents: 2,
            receipts: 2,
            attempts: 2,
            holds: 2,
            outbox: 2,
            observations: 0,
          });
        }),
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect(
  "a lost send acknowledgment pins funding and target across reopen, cancellation and delayed meter delivery",
  () =>
    Effect.gen(function* () {
      const file = yield* fixture(100);
      let submits = 0;
      let lookups = 0;
      let answer: Observation | null = null;
      const port: ScriptedJobPort = {
        submit: (receipt, intent) =>
          Effect.sync(() => {
            submits++;
            assert.equal(receipt.targetId, intent.targetId);
            assert.equal(intent.recipeDigest, spec(30).recipeDigest);
            return null;
          }),
        lookup: () =>
          Effect.sync(() => {
            lookups++;
            return answer;
          }),
      };
      const receipt = yield* connect(
        file,
        Effect.gen(function* () {
          const ledger = yield* openTrustedJobLedger(scope);
          const prior = yield* ledger.admit(key("previous"), spec(25));
          yield* ledger.claim(prior);
          yield* ledger.observeTrusted(prior, observation(prior, "completed", 1, 25));
          const receipt = yield* ledger.admit(key("unacknowledged"), spec(30));
          assert.deepStrictEqual(yield* ledger.balance(), {
            unit,
            capacity: 100,
            spent: 25,
            held: 30,
            uncertain: 0,
            available: 45,
          });
          yield* stepScriptedJob(ledger, receipt, port);
          assert.deepStrictEqual(yield* ledger.balance(), {
            unit,
            capacity: 100,
            spent: 25,
            held: 0,
            uncertain: 30,
            available: 45,
          });
          return receipt;
        }),
      );
      yield* TestClock.adjust("90 days");
      yield* connect(
        file,
        Effect.gen(function* () {
          const ledger = yield* openTrustedJobLedger(scope);
          assert.equal((yield* ledger.status(receipt)).state, "unknown");
          assert.deepStrictEqual(yield* ledger.admit(receipt.operationKey, spec(30)), receipt);
          yield* stepScriptedJob(ledger, receipt, port);
          yield* ledger.cancel(receipt);
        }),
      );
      const settle = observation(receipt, "stopped", 3, 18);
      yield* connect(
        file,
        Effect.gen(function* () {
          const ledger = yield* openTrustedJobLedger(scope);
          assert.equal((yield* ledger.status(receipt)).state, "cancel_requested");
          assert.equal((yield* ledger.balance()).uncertain, 30);
          const meter = observation(receipt, "meter", 2, 10);
          answer = meter;
          yield* stepScriptedJob(ledger, receipt, port);
          yield* ledger.observeTrusted(receipt, meter);
          assert.equal((yield* ledger.status(receipt)).state, "cancel_requested");
          assert.deepStrictEqual(yield* ledger.balance(), {
            unit,
            capacity: 100,
            spent: 35,
            held: 0,
            uncertain: 20,
            available: 45,
          });
          for (const invalid of [
            observation(receipt, "running", 1, 10),
            observation(receipt, "meter", 3, 9),
            observation(receipt, "meter", 3, 31),
            observation(receipt, "never_started", 3, 0),
            { ...meter, cumulative: 11 },
            { ...settle, unit: "usd_micros" as const },
            { ...settle, binding: { ...receipt, digest: "d".repeat(64) } },
          ])
            assert.equal(
              (yield* Effect.flip(ledger.observeTrusted(receipt, invalid)))._tag,
              "JobLedgerConflict",
            );
          assert.deepStrictEqual(yield* ledger.balance(), {
            unit,
            capacity: 100,
            spent: 35,
            held: 0,
            uncertain: 20,
            available: 45,
          });
          answer = settle;
          yield* stepScriptedJob(ledger, receipt, port);
        }),
      );
      yield* connect(
        file,
        Effect.gen(function* () {
          const ledger = yield* openTrustedJobLedger(scope);
          yield* ledger.observeTrusted(receipt, settle);
          yield* stepScriptedJob(ledger, receipt, port);
          assert.equal(
            (yield* Effect.flip(
              ledger.observeTrusted(receipt, observation(receipt, "completed", 4, 18)),
            ))._tag,
            "JobLedgerConflict",
          );
          assert.equal((yield* ledger.status(receipt)).state, "stopped");
          assert.deepStrictEqual(yield* ledger.balance(), {
            unit,
            capacity: 100,
            spent: 43,
            held: 0,
            uncertain: 0,
            available: 57,
          });
          assert.deepStrictEqual(yield* ledger.pending(), []);
          assert.deepStrictEqual(yield* counts, {
            intents: 2,
            receipts: 2,
            attempts: 2,
            holds: 2,
            outbox: 2,
            observations: 3,
          });
        }),
      );
      assert.deepStrictEqual({ submits, lookups }, { submits: 1, lookups: 3 });
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect(
  "a crash after claim but before send stays unknown until a matching never-started assertion",
  () =>
    Effect.gen(function* () {
      const file = yield* fixture(10);
      const receipt = yield* connect(
        file,
        Effect.gen(function* () {
          const ledger = yield* openTrustedJobLedger(scope);
          const receipt = yield* ledger.admit(key("cut"), spec(10));
          assert.equal((yield* ledger.claim(receipt))._tag, "submit");
          return receipt;
        }),
      );
      yield* connect(
        file,
        Effect.gen(function* () {
          const ledger = yield* openTrustedJobLedger(scope);
          let submits = 0;
          let lookups = 0;
          const port: ScriptedJobPort = {
            submit: () =>
              Effect.sync(() => {
                submits++;
                return null;
              }),
            lookup: (r) =>
              Effect.sync(() => {
                lookups++;
                return observation(r, "never_started", 1, 0);
              }),
          };
          assert.equal((yield* ledger.status(receipt)).state, "unknown");
          yield* stepScriptedJob(ledger, receipt, port);
          assert.deepStrictEqual({ submits, lookups }, { submits: 0, lookups: 1 });
          assert.equal((yield* ledger.status(receipt)).state, "never_started");
          assert.deepStrictEqual(yield* ledger.balance(), {
            unit,
            capacity: 10,
            spent: 0,
            held: 0,
            uncertain: 0,
            available: 10,
          });
          const queued = yield* ledger.admit(key("cancel-before-send"), spec(10));
          yield* ledger.cancel(queued);
          assert.equal((yield* ledger.claim(queued))._tag, "lookup");
          assert.equal(
            (yield* Effect.flip(
              ledger.observeTrusted(queued, observation(queued, "completed", 1, 0)),
            ))._tag,
            "JobLedgerConflict",
          );
          yield* ledger.observeTrusted(queued, observation(queued, "never_started", 1, 0));
          assert.deepStrictEqual(yield* counts, {
            intents: 2,
            receipts: 2,
            attempts: 2,
            holds: 2,
            outbox: 2,
            observations: 2,
          });
        }),
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
it.effect(
  "claims one envelope under redelivery and rolls back a partial settlement before replay",
  () =>
    Effect.gen(function* () {
      const file = yield* fixture(30);
      const receipt = yield* connect(
        file,
        Effect.gen(function* () {
          const ledger = yield* openTrustedJobLedger(scope);
          return yield* ledger.admit(key("redelivery"), spec(30));
        }),
      );
      let submits = 0;
      let lookups = 0;
      const port: ScriptedJobPort = {
        submit: (r) =>
          Effect.sync(() => {
            submits++;
            return observation(r, "running", 1, 0);
          }),
        lookup: () =>
          Effect.sync(() => {
            lookups++;
            return null;
          }),
      };
      const step = Effect.gen(function* () {
        yield* stepScriptedJob(yield* openTrustedJobLedger(scope), receipt, port);
      });
      yield* connect(
        file,
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const result = yield* Effect.flip(
            sql.withTransaction(
              Effect.gen(function* () {
                yield* step;
                return yield* Effect.fail("outer rollback" as const);
              }),
            ),
          );
          assert.deepStrictEqual({ submits, lookups }, { submits: 0, lookups: 0 });
          assert.equal(typeof result === "string" ? result : result._tag, "JobLedgerConflict");
        }),
      );
      yield* raceConnections(file, step, step);
      assert.deepStrictEqual({ submits, lookups }, { submits: 1, lookups: 1 });
      const final = observation(receipt, "completed", 2, 18);
      yield* connect(
        file,
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const ledger = yield* openTrustedJobLedger(scope);
          assert.equal((yield* ledger.status(receipt)).state, "running");
          assert.equal(
            (yield* Effect.flip(
              ledger.observeTrusted(receipt, observation(receipt, "never_started", 2, 0)),
            ))._tag,
            "JobLedgerConflict",
          );
          yield* sql`CREATE TRIGGER cut_meter BEFORE UPDATE ON research_job_holds BEGIN SELECT RAISE(ABORT,'cut posting'); END`;
          assert.equal(
            (yield* Effect.flip(ledger.observeTrusted(receipt, final)))._tag,
            "SqlError",
          );
          assert.equal((yield* ledger.status(receipt)).sequence, 1);
          assert.deepStrictEqual(yield* ledger.balance(), {
            unit,
            capacity: 30,
            spent: 0,
            held: 30,
            uncertain: 0,
            available: 0,
          });
          assert.deepStrictEqual(yield* sql`SELECT receipt_key FROM research_job_observations`, [
            { receipt_key: "receipt-1" },
          ]);
          yield* sql`DROP TRIGGER cut_meter`;
          assert.equal(
            (yield* Effect.flip(sql`UPDATE research_job_intents SET target_id='different'`))._tag,
            "SqlError",
          );
          assert.equal(
            (yield* Effect.flip(sql`UPDATE research_job_receipts SET operation_key='different'`))
              ._tag,
            "SqlError",
          );
        }),
      );
      const post = Effect.gen(function* () {
        yield* (yield* openTrustedJobLedger(scope)).observeTrusted(receipt, final);
      });
      yield* raceConnections(file, post, post);
      yield* connect(
        file,
        Effect.gen(function* () {
          const ledger = yield* openTrustedJobLedger(scope);
          assert.equal((yield* ledger.status(receipt)).state, "completed");
          assert.deepStrictEqual(yield* ledger.balance(), {
            unit,
            capacity: 30,
            spent: 18,
            held: 0,
            uncertain: 0,
            available: 12,
          });
          assert.deepStrictEqual(yield* counts, {
            intents: 1,
            receipts: 1,
            attempts: 1,
            holds: 1,
            outbox: 1,
            observations: 2,
          });
        }),
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
