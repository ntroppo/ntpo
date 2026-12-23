import { canonicalJson, sha256Hex } from "@ntpo/shared/researchDirectionContext";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { openTrustedJobLedger } from "./ResearchJobLedger.ts";
import {
  currentProposal,
  decodeProposal,
  directPerson,
  refused,
  Proposal,
} from "./ResearchPersonAdmission.ts";
import {
  clock,
  Delegation,
  independentWrite,
  latestDelegation,
  owned,
  type Browser,
  type Person,
  type Scope,
} from "./ResearchAllocationOwner.ts";
import { OperationKey, type AdmissionReceipt } from "./researchJobLedgerModel.ts";

type Terms = typeof Proposal.Type;
type Challenge = {
  id: string;
  delegation: number;
  content: string;
  digest: string;
  issued: number;
  expires: number;
  revision: number;
  decision_id: string;
  authority_id: string;
};
const readDelegation = Schema.decodeEffect(Schema.fromJsonString(Delegation));
const readProposal = Schema.decodeEffect(Schema.fromJsonString(Proposal));
const active = Effect.fn("ResearchAllocation.active")(function* (
  proposal: Terms,
  delegation: number,
) {
  yield* currentProposal(proposal);
  const sql = yield* SqlClient.SqlClient;
  const [conflict] =
    yield* sql`SELECT 1 FROM research_gate_checks g JOIN research_decisions d USING(project_id)
    WHERE d.decision_id=${proposal.decisionId} AND g.compass_revision=${proposal.directionRevision}
    AND g.verdict='conflict' AND g.state!='overridden' AND json_extract(g.subject_json,'$.type')='proposal'
    AND json_extract(g.subject_json,'$.cardId')=d.card_id
    AND json_extract(g.subject_json,'$.optionId')=json_extract(d.choice_json,'$.optionId') LIMIT 1`;
  if (conflict) return yield* refused("Proposal has an unresolved direction conflict");
  const row = yield* latestDelegation(proposal);
  const now = yield* clock;
  if (!row || row.revision !== delegation || row.revoked !== null || now < row.issued)
    return yield* refused("Inactive delegation");
  const terms = yield* readDelegation(row.terms, {
    onExcessProperty: "error",
  });
  if (
    terms.authorityId !== proposal.authorityId ||
    terms.projectId !== proposal.projectId ||
    terms.revision !== delegation ||
    terms.expires <= now ||
    terms.unit !== proposal.intent.unit ||
    terms.targetId !== proposal.intent.targetId ||
    terms.targetGeneration !== proposal.targetGeneration ||
    terms.targetEnrollmentDigest !== proposal.targetEnrollmentDigest ||
    terms.ceiling < proposal.intent.amount
  )
    return yield* refused("Proposal outside delegation");
  return terms;
});
const latestChallenge = Effect.fn("ResearchAllocation.latestChallenge")(function* (
  proposal: Terms,
) {
  const sql = yield* SqlClient.SqlClient;
  const [row] =
    yield* sql<Challenge>`SELECT * FROM research_allocation_challenges WHERE authority_id=${proposal.authorityId}
    AND decision_id=${proposal.decisionId} ORDER BY revision DESC LIMIT 1`;
  return row;
});
export const challengeProposalForSession = Effect.fn("ResearchAllocation.challengeForSession")(
  function* (session: Person, input: unknown, delegation: number) {
    const { proposal, proposalDigest } = yield* decodeProposal(input);
    const sql = yield* SqlClient.SqlClient;
    return yield* independentWrite(
      Effect.gen(function* () {
        yield* owned(proposal, session);
        const terms = yield* active(proposal, delegation);
        const now = yield* clock,
          prior = yield* latestChallenge(proposal);
        const content = canonicalJson(proposal);
        if (
          prior?.revision === proposal.revision &&
          prior.delegation === delegation &&
          prior.content === content &&
          prior.digest === proposalDigest &&
          now >= prior.issued &&
          now < prior.expires
        )
          return { id: prior.id, proposal, proposalDigest, expires: prior.expires, delegation };
        if (proposal.revision !== (prior?.revision ?? 0) + 1)
          return yield* refused("Proposal revision conflict");
        const id = yield* (yield* SecureRandom.SecureRandom).uuidV4();
        const expires = Math.min(now + 300000, terms.expires, proposal.validUntil);
        yield* sql`INSERT INTO research_allocation_challenges VALUES(${id},${proposal.authorityId},${delegation},${proposal.decisionId},${proposal.revision},${content},${proposalDigest},${now},${expires})`;
        return { id, proposal, proposalDigest, expires, delegation };
      }),
    );
  },
);

export const challengeProposal = Effect.fn("ResearchAllocation.challenge")(function* (
  request: Browser,
  input: unknown,
  delegation: number,
) {
  return yield* challengeProposalForSession(yield* directPerson(request), input, delegation);
});
export const matchChallenge = Effect.fn("ResearchAllocation.match")(function* (
  id: string,
  scope: Scope,
) {
  const sql = yield* SqlClient.SqlClient;
  const [row] =
    yield* sql<Challenge>`SELECT * FROM research_allocation_challenges WHERE id=${id} AND authority_id=${scope.authorityId}`;
  if (!row) return yield* refused("Unknown challenge");
  const proposal = yield* readProposal(row.content, {
    onExcessProperty: "error",
  });
  if (
    proposal.authorityId !== scope.authorityId ||
    proposal.projectId !== scope.projectId ||
    proposal.revision !== row.revision ||
    proposal.decisionId !== row.decision_id ||
    canonicalJson(proposal) !== row.content ||
    sha256Hex(row.content) !== row.digest
  )
    return yield* refused("Inconsistent stored proposal");
  return { row, proposal };
});
const requiredResponse = (proposal: Terms) =>
  proposal.purpose === "replication" ? "explicitly-request-replication" : "authorize-exploration";
const liveGrantTerms = Effect.fn("ResearchAllocation.liveTerms")(function* (
  row: Challenge,
  proposal: Terms,
) {
  const terms = yield* active(proposal, row.delegation);
  if ((yield* latestChallenge(proposal))?.id !== row.id)
    return yield* refused("Superseded proposal");
  const sql = yield* SqlClient.SqlClient;
  const [revoked] =
    yield* sql`SELECT 1 FROM research_allocation_grant_revocations WHERE challenge=${row.id}`;
  if (revoked) return yield* refused("Grant revoked");
  return terms;
});
export const confirmProposalForSession = Effect.fn("ResearchAllocation.confirmForSession")(
  function* (
    session: Person,
    id: string,
    input: unknown,
    response: "explicitly-request-replication" | "authorize-exploration",
  ) {
    const { proposal, proposalDigest } = yield* decodeProposal(input);
    const sql = yield* SqlClient.SqlClient;
    return yield* independentWrite(
      Effect.gen(function* () {
        const { ownerId } = yield* owned(proposal, session);
        const { row } = yield* matchChallenge(id, proposal);
        if (
          row.content !== canonicalJson(proposal) ||
          row.digest !== proposalDigest ||
          requiredResponse(proposal) !== response
        )
          return yield* refused("Response does not confirm these exact terms");
        yield* liveGrantTerms(row, proposal);
        const now = yield* clock;
        const [prior] = yield* sql<{
          responder: string;
          response: string;
          confirmed: number;
        }>`SELECT responder,response,confirmed FROM research_allocation_grants WHERE challenge=${id}`;
        if (prior) {
          if (
            prior.responder !== ownerId ||
            prior.response !== response ||
            prior.confirmed < row.issued ||
            prior.confirmed >= row.expires ||
            now < prior.confirmed
          )
            return yield* refused("Conflicting grant");
        } else {
          if (now < row.issued || now >= row.expires)
            return yield* refused("Challenge outside validity");
          yield* sql`INSERT INTO research_allocation_grants VALUES(${id},${proposal.authorityId},${ownerId},${now},${response})`;
        }
        return { grant: id, proposalDigest };
      }),
    );
  },
);

export const confirmProposal = Effect.fn("ResearchAllocation.confirm")(function* (
  request: Browser,
  id: string,
  input: unknown,
  response: "explicitly-request-replication" | "authorize-exploration",
) {
  return yield* confirmProposalForSession(yield* directPerson(request), id, input, response);
});
export const revokeGrant = Effect.fn("ResearchAllocation.revokeGrant")(function* (
  request: Browser,
  scope: Scope,
  id: string,
) {
  const session = yield* directPerson(request),
    sql = yield* SqlClient.SqlClient;
  return yield* independentWrite(
    Effect.gen(function* () {
      const { ownerId } = yield* owned(scope, session);
      const [row] =
        yield* sql`SELECT 1 FROM research_allocation_grants WHERE challenge=${id} AND authority_id=${scope.authorityId} AND responder=${ownerId}`;
      if (!row) return yield* refused("No matching grant");
      yield* sql`INSERT INTO research_allocation_grant_revocations VALUES(${id},${yield* clock}) ON CONFLICT DO NOTHING`;
    }),
  );
});
const confirmed = Effect.fn("ResearchAllocation.confirmed")(function* (
  ownerId: string,
  scope: Scope,
  id: string,
  row: Challenge,
  proposal: Terms,
) {
  const sql = yield* SqlClient.SqlClient;
  const [grant] = yield* sql<{
    job_id: string | null;
    response: string;
    responder: string;
    confirmed: number;
  }>`
      SELECT l.job_id,g.response,g.responder,g.confirmed FROM research_allocation_grants g LEFT JOIN research_allocation_links l USING(challenge,authority_id)
      WHERE g.challenge=${id} AND g.authority_id=${scope.authorityId}`;
  if (
    !grant ||
    grant.responder !== ownerId ||
    grant.response !== requiredResponse(proposal) ||
    grant.confirmed < row.issued ||
    grant.confirmed >= row.expires
  )
    return yield* refused("Exact person grant required");
  return grant;
});
const operationFor = (proposal: Terms) =>
  OperationKey.make("decision:" + sha256Hex(proposal.decisionId));
export const inspectConfirmedGrant = Effect.fn("ResearchAllocation.inspectConfirmedGrant")(
  function* (session: Person, scope: Scope, id: string) {
    const { ownerId } = yield* owned(scope, session);
    const { row, proposal } = yield* matchChallenge(id, scope);
    const grant = yield* confirmed(ownerId, scope, id, row, proposal);
    const sql = yield* SqlClient.SqlClient;
    const [reserved] =
      yield* sql`SELECT 1 FROM research_job_receipts WHERE project_id=${scope.projectId} AND authority_id=${scope.authorityId} AND operation_key=${operationFor(proposal)}`;
    if (grant.job_id !== null || reserved) return yield* refused("already_reserved");
    const delegation = yield* liveGrantTerms(row, proposal);
    if ((yield* clock) < grant.confirmed) return yield* refused("Clock precedes consent");
    const balance = yield* (yield* openTrustedJobLedger(scope)).balance();
    if (
      proposal.intent.amount >
      Math.min(delegation.ceiling, balance.capacity) - (balance.capacity - balance.available)
    )
      return yield* refused("accounting_ceiling_exhausted");
    return {
      digest: row.digest,
      target: proposal.intent.targetId,
      generation: proposal.targetGeneration,
      enrollment: proposal.targetEnrollmentDigest,
      amount: proposal.intent.amount,
      unit: proposal.intent.unit,
    };
  },
);
export const reserveGrantForSession = Effect.fn("ResearchAllocation.reserveForSession")(function* <
  E = never,
  R = never,
>(
  session: Person,
  scope: Scope,
  id: string,
  plan?: {
    check: (prior: AdmissionReceipt | undefined) => Effect.Effect<void, E, R>;
    linked: (r: AdmissionReceipt) => Effect.Effect<void, E, R>;
  },
) {
  const sql = yield* SqlClient.SqlClient;
  const { row, proposal } = yield* matchChallenge(id, scope);
  const ledger = yield* openTrustedJobLedger(scope);
  const key = operationFor(proposal);
  const receipt = yield* ledger.admitAuthorized(
    key,
    proposal.intent,
    (prior) =>
      Effect.gen(function* () {
        const account = yield* owned(scope, session);
        const grant = yield* confirmed(account.ownerId, scope, id, row, proposal);
        if (plan) yield* plan.check(prior);
        if (prior || grant.job_id !== null) {
          if (!prior || grant.job_id !== prior.jobId)
            return yield* refused("Reservation link conflict");
          return account.capacity;
        }
        const terms = yield* liveGrantTerms(row, proposal);
        if ((yield* clock) < grant.confirmed) return yield* refused("Clock precedes consent");
        return terms.ceiling;
      }),
    (r) =>
      sql`INSERT INTO research_allocation_links VALUES(${id},${scope.projectId},${scope.authorityId},${r.jobId})`.pipe(
        Effect.andThen(plan ? plan.linked(r) : Effect.void),
      ),
  );
  return {
    kind: "accounting_reservation_receipt",
    grant: id,
    receipt,
    execution: "disabled",
    eligibility: ["external_capacity_unverified", "hard_limits_unenforced", "runner_inactive"],
  } as const;
});

export const reserveGrant = Effect.fn("ResearchAllocation.reserve")(function* <
  E = never,
  R = never,
>(
  request: Browser,
  scope: Scope,
  id: string,
  plan?: {
    check: (prior: AdmissionReceipt | undefined) => Effect.Effect<void, E, R>;
    linked: (r: AdmissionReceipt) => Effect.Effect<void, E, R>;
  },
) {
  return yield* reserveGrantForSession(yield* directPerson(request), scope, id, plan);
});
