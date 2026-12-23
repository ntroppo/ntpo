import { assert, it } from "@effect/vitest";
import * as NodeDiagnosticsChannel from "node:diagnostics_channel";
import * as Effect from "effect/Effect";
import * as Deferred from "effect/Deferred";
import * as SqlClient from "effect/sql/SqlClient";
import * as TestClock from "effect/testing/TestClock";
import * as Sessions from "../auth/SessionStore.ts";
import { connect } from "./ResearchJobLedger.testkit.ts";
import { openTrustedJobLedger } from "./ResearchJobLedger.ts";
import { delegateToSelf, redeemEnrollment, revokeDelegation } from "./ResearchAllocationOwner.ts";
import { challengeProposal, confirmProposal, reserveGrant } from "./ResearchAllocationConsent.ts";
import {
  app,
  dbFile,
  host,
  paired,
  project,
  newOffer,
  newDecision,
  proposalFor,
  pack,
  rows,
  provision,
  grantFor,
} from "./ResearchAllocation.testkit.ts";

const abortInsertion = Effect.fn("AllocationTest.abortInsertion")(function* (
  table: "research_allocation_owners" | "research_allocation_grants" | "research_allocation_links",
) {
  const sql = yield* SqlClient.SqlClient;
  yield* sql.unsafe(
    `CREATE TRIGGER fixture_abort AFTER INSERT ON ${table} BEGIN SELECT RAISE(ABORT,'injected write cut'); END`,
  );
});
const removeFault = Effect.flatMap(SqlClient.SqlClient, (sql) => sql`DROP TRIGGER fixture_abort`);

it.effect(
  "rollback at the owner, grant and final link writes preserves the previous durable cut and successful retries survive lost acknowledgments",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      let births = 0;
      const channel = NodeDiagnosticsChannel.channel("child_process"),
        started = () => {
          births++;
        };
      yield* Effect.acquireRelease(
        Effect.sync(() => channel.subscribe(started)),
        () => Effect.sync(() => channel.unsubscribe(started)),
      );
      const { person, offer } = yield* Effect.gen(function* () {
        yield* project;
        const person = yield* paired,
          offer = yield* newOffer();
        yield* abortInsertion("research_allocation_owners");
        assert.isTrue(
          yield* Effect.isFailure(redeemEnrollment(person.request, offer.scope, offer.secret)),
        );
        return { person, offer };
      }).pipe(Effect.provide(app(file)));
      const scope = offer.scope;
      yield* Effect.gen(function* () {
        assert.equal((yield* rows).accounts, 0);
        yield* removeFault;
        yield* redeemEnrollment(person.request, scope, offer.secret);
      }).pipe(Effect.provide(app(file)));
      const { input, id } = yield* Effect.gen(function* () {
        assert.isTrue(
          yield* Effect.isFailure(redeemEnrollment(person.request, scope, offer.secret)),
        );
        assert.equal((yield* rows).owners, 1);
        const input = pack(yield* proposalFor(scope, yield* newDecision, 30)),
          p = input.proposal;
        yield* delegateToSelf(person.request, {
          ...scope,
          revision: 1,
          targetId: p.intent.targetId,
          targetGeneration: 1,
          targetEnrollmentDigest: p.targetEnrollmentDigest,
          unit: "cpu_ms",
          ceiling: 100,
          expires: 86400000,
        });
        const c = yield* challengeProposal(person.request, input, 1);
        yield* abortInsertion("research_allocation_grants");
        assert.isTrue(
          yield* Effect.isFailure(
            confirmProposal(person.request, c.id, input, "authorize-exploration"),
          ),
        );
        return { input, id: c.id };
      }).pipe(Effect.provide(app(file)));
      yield* Effect.gen(function* () {
        assert.equal((yield* rows).grants, 0);
        assert.isTrue(yield* Effect.isFailure(reserveGrant(person.request, scope, id)));
        yield* removeFault;
        yield* confirmProposal(person.request, id, input, "authorize-exploration");
      }).pipe(Effect.provide(app(file)));
      const reserve = reserveGrant(person.request, scope, id);
      yield* Effect.gen(function* () {
        assert.equal((yield* rows).grants, 1);
        assert.equal(
          (yield* confirmProposal(person.request, id, input, "authorize-exploration")).grant,
          id,
        );
        yield* abortInsertion("research_allocation_links");
        assert.isTrue(yield* Effect.isFailure(reserve));
      }).pipe(Effect.provide(app(file)));
      const first = yield* Effect.gen(function* () {
        assert.deepEqual(yield* rows, {
          accounts: 1,
          owners: 1,
          grants: 1,
          links: 0,
          holds: 0,
          claimed: 0,
        });
        yield* removeFault;
        const sql = yield* SqlClient.SqlClient;
        assert.isTrue(yield* Effect.isFailure(sql.withTransaction(reserve)));
        assert.equal((yield* rows).holds, 0);
        return yield* reserve;
      }).pipe(Effect.provide(app(file)));
      yield* Effect.gen(function* () {
        yield* revokeDelegation(person.request, scope, 1);
        assert.deepEqual(yield* reserve, first);
        assert.deepEqual(yield* rows, {
          accounts: 1,
          owners: 1,
          grants: 1,
          links: 1,
          holds: 1,
          claimed: 0,
        });
        assert.equal((yield* (yield* openTrustedJobLedger(scope)).balance()).available, 70);
        assert.equal(births, 0);
      }).pipe(Effect.provide(app(file)));
    }).pipe(Effect.scoped, Effect.provide(host)),
);

it.effect(
  "a consumed capability cannot bootstrap missing owner state even after its accounting row is lost",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      yield* Effect.gen(function* () {
        yield* project;
        const owner = yield* paired,
          replacement = yield* paired,
          offer = yield* newOffer();
        yield* redeemEnrollment(owner.request, offer.scope, offer.secret);
        const sql = yield* SqlClient.SqlClient;
        assert.isTrue(yield* Effect.isFailure(sql`DELETE FROM research_allocation_owners`));
        yield* sql`DROP TRIGGER research_allocation_owners_no_DELETE`;
        yield* sql`DELETE FROM research_allocation_owners`;
        yield* sql`DELETE FROM research_job_accounts`;
        assert.isTrue(
          yield* Effect.isFailure(redeemEnrollment(replacement.request, offer.scope, offer.secret)),
        );
        assert.isTrue(
          yield* Effect.isFailure(sql`UPDATE research_allocation_offers SET consumed=NULL`),
        );
        assert.equal((yield* rows).accounts, 0);
      }).pipe(Effect.provide(app(file)));
    }).pipe(Effect.scoped, Effect.provide(host)),
);

function orderedWrites<A, E, R, B, F, S>(
  file: string,
  first: Effect.Effect<A, E, R>,
  second: Effect.Effect<B, F, S>,
) {
  return Effect.gen(function* () {
    const firstLocked = yield* Deferred.make<void>(),
      secondReady = yield* Deferred.make<void>();
    const onConnection = <T, X, Y>(work: Effect.Effect<T, X, Y>, leader: boolean) =>
      connect(
        file,
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const hooked = new Proxy(sql, {
            get(target, property, receiver) {
              if (property !== "withTransaction") return Reflect.get(target, property, receiver);
              return <V, G, H>(body: Effect.Effect<V, G, H>) =>
                leader
                  ? target.withTransaction(
                      Effect.andThen(
                        Deferred.succeed(firstLocked, undefined),
                        Effect.andThen(Deferred.await(secondReady), body),
                      ),
                    )
                  : Effect.andThen(
                      Deferred.await(firstLocked),
                      Effect.andThen(
                        Deferred.succeed(secondReady, undefined),
                        target.withTransaction(body),
                      ),
                    );
            },
          });
          return yield* work.pipe(
            Effect.provideService(SqlClient.SqlClient, hooked),
            Effect.result,
          );
        }),
      );
    return yield* Effect.all([onConnection(first, true), onConnection(second, false)] as const, {
      concurrency: "unbounded",
    });
  });
}
it.effect.each([true, false])(
  "two independent writers serialize revocation first = %s",
  (revokeFirst) =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      yield* Effect.gen(function* () {
        const s = yield* provision,
          g = yield* grantFor(s, yield* newDecision, 40);
        const reserve = reserveGrant(s.person.request, s.scope, g.id),
          revoke = revokeDelegation(s.person.request, s.scope, 1);
        const result = revokeFirst
          ? yield* orderedWrites(file, revoke, reserve)
          : yield* orderedWrites(file, reserve, revoke);
        assert.equal(result[0]._tag, "Success");
        assert.equal(result[1]._tag, revokeFirst ? "Failure" : "Success");
        assert.equal((yield* rows).links, revokeFirst ? 0 : 1);
        assert.equal((yield* rows).holds, revokeFirst ? 0 : 1);
        assert.equal((yield* rows).claimed, 0);
        assert.equal(yield* Effect.isSuccess(reserve), !revokeFirst);
      }).pipe(Effect.provide(app(file)));
    }).pipe(Effect.scoped, Effect.provide(host)),
);
it.effect(
  "an expired delegation and a session revoked on an independent database writer block confirmed work",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      yield* Effect.gen(function* () {
        const s = yield* provision,
          a = yield* newDecision;
        yield* delegateToSelf(s.person.request, { ...s.terms, revision: 2, expires: 1000 });
        const input = pack(yield* proposalFor(s.scope, a, 5));
        const c = yield* challengeProposal(s.person.request, input, 2);
        yield* confirmProposal(s.person.request, c.id, input, "authorize-exploration");
        yield* TestClock.adjust("1 second");
        assert.isTrue(yield* Effect.isFailure(reserveGrant(s.person.request, s.scope, c.id)));
        yield* delegateToSelf(s.person.request, { ...s.terms, revision: 3 });
        const renewed = pack({ ...input.proposal, revision: 2 });
        const n = yield* challengeProposal(s.person.request, renewed, 3);
        yield* confirmProposal(s.person.request, n.id, renewed, "authorize-exploration");
        yield* (yield* Sessions.SessionStore).revoke(s.person.id).pipe(Effect.provide(app(file)));
        assert.isTrue(yield* Effect.isFailure(reserveGrant(s.person.request, s.scope, n.id)));
        assert.equal((yield* rows).holds, 0);
      }).pipe(Effect.provide(app(file)));
    }).pipe(Effect.scoped, Effect.provide(host)),
);
