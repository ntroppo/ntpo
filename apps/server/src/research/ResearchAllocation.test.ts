import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import * as Redacted from "effect/Redacted";
import * as SqlClient from "effect/sql/SqlClient";
import { EnvironmentId, ProjectId, ResearchCardId } from "@ntpo/contracts";
import * as Auth from "../auth/EnvironmentAuth.ts";
import * as Sessions from "../auth/SessionStore.ts";
import * as Env from "../environment/ServerEnvironment.ts";
import * as Research from "./ResearchService.ts";
import { openTrustedJobLedger } from "./ResearchJobLedger.ts";
import { raceConnections, scope as legacyScope, observation } from "./ResearchJobLedger.testkit.ts";
import {
  challengeProposal,
  confirmProposal,
  reserveGrant,
  revokeGrant,
} from "./ResearchAllocationConsent.ts";
import {
  delegateToSelf,
  issueLocalEnrollment,
  redeemEnrollment,
  revokeDelegation,
} from "./ResearchAllocationOwner.ts";
import {
  app,
  dbFile,
  host,
  http,
  newOffer,
  paired,
  project,
  provision,
  proposalFor,
  newDecision,
  pack,
  grantFor,
  rows,
} from "./ResearchAllocation.testkit.ts";

it.effect(
  "single-use installation enrollment cannot adopt legacy funding, impersonate a session or transfer its owner",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      yield* Effect.gen(function* () {
        yield* project;
        const first = yield* paired,
          second = yield* paired,
          offer = yield* newOffer();
        const legacy = { ...legacyScope, projectId: offer.scope.projectId };
        yield* (yield* openTrustedJobLedger(legacy)).fund({ unit: "cpu_ms", capacity: 30 });
        const forgedOffer = { ...legacy, capacity: 500, unit: "cpu_ms" } as const;
        assert.isTrue(yield* Effect.isFailure(issueLocalEnrollment(forgedOffer)));
        const claim = (req: typeof first.request, scope = offer.scope, token = offer.secret) =>
          redeemEnrollment(req, scope, token);
        const operator = yield* (yield* Auth.EnvironmentAuth).issueSession({
          scopes: ["orchestration:operate"],
        });
        const mcp = yield* (yield* Sessions.SessionStore).issue({
          subject: "mcp-client",
          method: "bearer-access-token",
          scopes: ["orchestration:operate"],
        });
        for (const token of [operator.token, mcp.token])
          assert.isTrue(yield* Effect.isFailure(claim(http({ authorization: "Bearer " + token }))));
        assert.isTrue(yield* Effect.isFailure(claim(first.request, legacy)));
        assert.isTrue(
          yield* Effect.isFailure(
            claim(first.request, { ...offer.scope, projectId: ProjectId.make("foreign") }),
          ),
        );
        assert.isTrue(
          yield* Effect.isFailure(claim(first.request, offer.scope, Redacted.make("0".repeat(64)))),
        );
        assert.isTrue(
          yield* Effect.isFailure(
            claim(first.request).pipe(
              Effect.provideService(Env.ServerEnvironmentIdentity, {
                getEnvironmentId: Effect.succeed(EnvironmentId.make("other")),
              }),
            ),
          ),
        );
        const outcomes = yield* raceConnections(
          file,
          Effect.isSuccess(claim(first.request)),
          Effect.isSuccess(claim(second.request)),
        );
        assert.equal(outcomes.filter(Boolean).length, 1);
        assert.isTrue(yield* Effect.isFailure(claim(first.request)));
        assert.isTrue(yield* Effect.isFailure(claim(second.request)));
        const winner = outcomes[0] ? first : second,
          loser = outcomes[0] ? second : first;
        const proposal = yield* proposalFor(offer.scope, yield* newDecision, 10);
        const terms = {
          ...offer.scope,
          targetId: proposal.intent.targetId,
          targetGeneration: 1,
          targetEnrollmentDigest: proposal.targetEnrollmentDigest,
          revision: 1,
          expires: 20000,
          unit: "cpu_ms",
          ceiling: 30,
        } as const;
        assert.equal(yield* delegateToSelf(winner.request, terms), 1);
        assert.equal(yield* delegateToSelf(loser.request, terms), 1);
        const expired = yield* newOffer();
        yield* TestClock.adjust("5 minutes");
        assert.isTrue(
          yield* Effect.isFailure(redeemEnrollment(winner.request, expired.scope, expired.secret)),
        );
        assert.deepEqual(yield* rows, {
          accounts: 2,
          owners: 1,
          grants: 0,
          links: 0,
          holds: 0,
          claimed: 0,
        });
        const sql = yield* SqlClient.SqlClient;
        const [owner] = yield* sql<{
          subject: string;
          session_id: string;
        }>`SELECT subject,session_id FROM research_allocation_owners WHERE authority_id=${offer.scope.authorityId}`;
        assert.equal(owner?.session_id, winner.id);
        const authenticated = yield* (yield* Auth.EnvironmentAuth).authenticateBrowserSession(
          winner.request,
        );
        assert.equal(owner?.subject, authenticated.subject);
        yield* sql`UPDATE research_job_accounts SET capacity=101 WHERE authority_id=${offer.scope.authorityId}`;
        assert.isTrue(yield* Effect.isFailure(revokeDelegation(winner.request, offer.scope, 1)));
        assert.isTrue(yield* Effect.isFailure(claim(loser.request)));
      }).pipe(Effect.provide(app(file)));
    }).pipe(Effect.scoped, Effect.provide(host)),
);

it.effect(
  "confirms exact terms once, atomically reserves and replays the same receipt after reopening and revocation",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      const context = yield* Effect.gen(function* () {
        const s = yield* provision,
          decision = yield* newDecision;
        const proposal = yield* proposalFor(s.scope, decision, 30),
          input = pack(proposal);
        const c = yield* challengeProposal(s.person.request, input, 1);
        assert.deepEqual(yield* challengeProposal(s.person.request, input, 1), c);
        for (const changed of [
          { ...proposal, purpose: "replication" },
          { ...proposal, evaluation: { revision: 2, criteria: "changed" } },
          { ...proposal, intent: { ...proposal.intent, amount: 29 } },
        ]) {
          assert.isTrue(
            yield* Effect.isFailure(
              confirmProposal(s.person.request, c.id, pack(changed), "authorize-exploration"),
            ),
          );
        }
        assert.isTrue(
          yield* Effect.isFailure(
            confirmProposal(s.person.request, c.id, input, "explicitly-request-replication"),
          ),
        );
        assert.isTrue(yield* Effect.isFailure(reserveGrant(s.person.request, s.scope, c.id)));
        const granted = yield* confirmProposal(
          s.person.request,
          c.id,
          input,
          "authorize-exploration",
        );
        assert.deepEqual(
          yield* confirmProposal(s.person.request, c.id, input, "authorize-exploration"),
          granted,
        );
        assert.equal((yield* rows).holds, 0);
        return { s, id: c.id };
      }).pipe(Effect.provide(app(file)));
      const { s, id } = context;
      const reserve = reserveGrant(s.person.request, s.scope, id);
      const r = yield* reserve.pipe(Effect.provide(app(file)));
      assert.equal(r.execution, "disabled");
      yield* Effect.gen(function* () {
        assert.deepEqual(yield* reserve, r);
        yield* revokeGrant(s.person.request, s.scope, id);
        yield* revokeGrant(s.person.request, s.scope, id);
        yield* revokeDelegation(s.person.request, s.scope, 1);
        assert.deepEqual(yield* reserve, r);
        assert.deepEqual(yield* rows, {
          accounts: 1,
          owners: 1,
          grants: 1,
          holds: 1,
          links: 1,
          claimed: 0,
        });
        assert.equal((yield* (yield* openTrustedJobLedger(s.scope)).balance()).available, 70);
        yield* (yield* Sessions.SessionStore).revoke(s.person.id);
        assert.isTrue(yield* Effect.isFailure(reserve));
      }).pipe(Effect.provide(app(file)));
    }).pipe(Effect.scoped, Effect.provide(host)),
);

it.effect(
  "competing funded grants cannot exceed shared capacity or recharge a previous uncertain attempt on renewal",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      yield* Effect.gen(function* () {
        const s = yield* provision,
          a = yield* newDecision,
          b = yield* newDecision;
        const left = yield* grantFor(s, a, 70),
          right = yield* grantFor(s, b, 70);
        const reserve = (id: string) => reserveGrant(s.person.request, s.scope, id);
        const outcomes = yield* raceConnections(
          file,
          Effect.result(reserve(left.id)),
          Effect.result(reserve(right.id)),
        );
        const winners = outcomes.flatMap((r) => (r._tag === "Success" ? [r.success] : []));
        assert.equal(winners.length, 1);
        const receipt = winners[0]!.receipt;
        const ledger = yield* openTrustedJobLedger(s.scope);
        yield* ledger.claim(receipt);
        assert.equal((yield* ledger.balance()).uncertain, 70);
        yield* delegateToSelf(s.person.request, { ...s.terms, revision: 2, ceiling: 90 });
        const losing = winners[0]!.grant === left.id ? right : left;
        assert.isTrue(yield* Effect.isFailure(reserve(losing.id)));
        const next = pack({
          ...losing.input.proposal,
          revision: 2,
          purpose: "replication",
          intent: { ...losing.input.proposal.intent, amount: 25 },
        });
        const c = yield* challengeProposal(s.person.request, next, 2);
        assert.isTrue(
          yield* Effect.isFailure(
            confirmProposal(s.person.request, c.id, next, "authorize-exploration"),
          ),
        );
        yield* confirmProposal(s.person.request, c.id, next, "explicitly-request-replication");
        assert.isTrue(yield* Effect.isFailure(reserve(c.id)));
        yield* ledger.observeTrusted(receipt, observation(receipt, "completed", 1, 45));
        assert.equal((yield* ledger.balance()).spent, 45);
        yield* reserve(c.id);
        const balance = yield* ledger.balance();
        assert.equal(balance.capacity, 100);
        assert.equal(balance.spent, 45);
        assert.equal(balance.available, 30);
        assert.isTrue(
          yield* Effect.isFailure(
            delegateToSelf(s.person.request, { ...s.terms, revision: 3, ceiling: 101 }),
          ),
        );
        assert.isTrue(
          yield* Effect.isFailure(
            delegateToSelf(s.person.request, { ...s.terms, revision: 3, unit: "usd_micros" }),
          ),
        );
      }).pipe(Effect.provide(app(file)));
    }).pipe(Effect.scoped, Effect.provide(host)),
);

it.effect(
  "expired consent windows, withdrawn decisions, stale direction and revoked sessions refuse fresh grants or reservations",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      yield* Effect.gen(function* () {
        const s = yield* provision,
          a = yield* newDecision,
          b = yield* newDecision;
        const grant = yield* grantFor(s, a, 10);
        const p = pack(yield* proposalFor(s.scope, b, 10));
        const c = yield* challengeProposal(s.person.request, p, 1);
        yield* TestClock.adjust("5 minutes");
        assert.equal(
          (yield* confirmProposal(s.person.request, grant.id, grant.input, "authorize-exploration"))
            .grant,
          grant.id,
        );
        assert.isTrue(
          yield* Effect.isFailure(
            confirmProposal(s.person.request, c.id, p, "authorize-exploration"),
          ),
        );
        const research = yield* Research.ResearchService;
        yield* research.decisionWithdraw({ decisionId: b, confirm: true });
        assert.isTrue(
          yield* Effect.isFailure(
            challengeProposal(s.person.request, pack({ ...p.proposal, revision: 2 }), 1),
          ),
        );
        assert.isTrue(yield* Effect.isFailure(reserveGrant(s.person.request, s.scope, grant.id)));
        assert.equal((yield* rows).holds, 0);
      }).pipe(Effect.provide(app(file)));
    }).pipe(Effect.scoped, Effect.provide(host)),
);

it.effect(
  "a withdrawn grant and a matching recorded direction conflict each block a fresh reservation",
  () =>
    Effect.gen(function* () {
      const file = yield* dbFile;
      yield* Effect.gen(function* () {
        const s = yield* provision,
          a = yield* newDecision,
          b = yield* newDecision;
        const left = yield* grantFor(s, a, 9),
          right = yield* grantFor(s, b, 15);
        yield* revokeGrant(s.person.request, s.scope, left.id);
        assert.isTrue(yield* Effect.isFailure(reserveGrant(s.person.request, s.scope, left.id)));
        const sql = yield* SqlClient.SqlClient;
        const [source] = yield* sql<{
          card_id: string;
        }>`SELECT card_id FROM research_decisions WHERE decision_id=${b}`;
        const gate = yield* (yield* Research.ResearchService).gateCheck({
          projectId: s.scope.projectId,
          subject: {
            type: "proposal",
            cardId: ResearchCardId.make(source!.card_id),
            optionId: "a",
          },
        });
        assert.equal(gate.verdict, "unverified");
        yield* sql`UPDATE research_gate_checks SET verdict='conflict' WHERE check_id=${gate.id}`;
        assert.isTrue(yield* Effect.isFailure(reserveGrant(s.person.request, s.scope, right.id)));
        assert.equal((yield* rows).holds, 0);
      }).pipe(Effect.provide(app(file)));
    }).pipe(Effect.scoped, Effect.provide(host)),
);
