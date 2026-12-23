import { ProjectId, Sha256Hex } from "@ntpo/contracts";
import { canonicalJson, sha256Hex } from "@ntpo/shared/researchDirectionContext";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { ServerEnvironmentIdentity } from "../environment/ServerEnvironment.ts";
import { directPerson, refused } from "./ResearchPersonAdmission.ts";
import { Funding, JobIntent, LedgerScope, Quantity } from "./researchJobLedgerModel.ts";

export type Person = Effect.Success<ReturnType<typeof directPerson>>;
export type Browser = HttpServerRequest.HttpServerRequest;
export type Scope = typeof LedgerScope.Type;
const strict = { onExcessProperty: "error" } as const;
const install = Effect.flatMap(ServerEnvironmentIdentity, (env) => env.getEnvironmentId);
export const clock = DateTime.now.pipe(Effect.map((t) => t.epochMilliseconds));
export const independentWrite = Effect.fn("ResearchAllocation.write")(function* <A, E, R>(
  work: Effect.Effect<A, E, R>,
) {
  const sql = yield* SqlClient.SqlClient;
  if (Option.isSome(yield* Effect.serviceOption(sql.transactionService)))
    return yield* refused("Independent allocation commit required");
  const [fk] = yield* sql<{ foreign_keys: number }>`PRAGMA foreign_keys`;
  if (fk?.foreign_keys !== 1) return yield* refused("Foreign keys required");
  return yield* sql.withTransaction(work);
});
export const localPerson = Effect.fn("ResearchAllocation.localPerson")(function* (session: Person) {
  const sql = yield* SqlClient.SqlClient;
  const now = yield* DateTime.now;
  const [live] = yield* sql`SELECT 1 FROM auth_sessions s WHERE session_id=${session.sessionId}
    AND subject=${session.subject} AND principal_kind='person' AND method=${session.method}
    AND (method='browser-session-cookie' OR (method='bearer-access-token' AND subject='desktop-bootstrap'
      AND EXISTS(SELECT 1 FROM json_each(s.scopes) WHERE value='orchestration:read')))
    AND revoked_at IS NULL AND issued_at<=${DateTime.formatIso(now)} AND expires_at>${DateTime.formatIso(now)}
    AND pen_member_node IS NULL AND pen_mesh_id IS NULL AND connect_access_generation IS NULL
    AND EXISTS(SELECT 1 FROM json_each(s.scopes) WHERE value='orchestration:operate')`;
  if (
    !live ||
    session.subject === "cloud-connect" ||
    session.penBinding ||
    session.connectAccessGeneration !== undefined
  )
    return yield* refused("Local session authority unavailable");
});
const allocation = Schema.Struct({ projectId: ProjectId, ...Funding.fields });
const decodeScope = Schema.decodeEffect(LedgerScope);
const decodeAllocation = Schema.decodeEffect(allocation);
const envelope = (
  installation: string,
  scope: Scope,
  unit: typeof Funding.Type.unit,
  capacity: number,
  issued: number,
  expires: number,
  secret: string,
) =>
  sha256Hex(
    canonicalJson({
      purpose: "local-allocation-enrollment-v1",
      installation,
      ...scope,
      unit,
      capacity,
      issued,
      expires,
      secret,
    }),
  );
export const issueLocalEnrollment = Effect.fn("ResearchAllocation.issueLocalEnrollment")(function* (
  input: typeof allocation.Type,
) {
  const { projectId, unit, capacity } = yield* decodeAllocation(input, strict);
  if (capacity === 0) return yield* refused("Positive accounting capacity required");
  const sql = yield* SqlClient.SqlClient;
  const installation = yield* install;
  const rand = yield* SecureRandom.SecureRandom;
  const authorityId = LedgerScope.fields.authorityId.make("allocation:" + (yield* rand.uuidV4()));
  const scope = { projectId, authorityId };
  const secret = Redacted.make(Buffer.from(yield* rand.randomBytes(32)).toString("hex"));
  const issued = yield* clock,
    expires = issued + 300000;
  const verifier = envelope(
    installation,
    scope,
    unit,
    capacity,
    issued,
    expires,
    Redacted.value(secret),
  );
  const [project] =
    yield* sql`SELECT 1 FROM projection_projects WHERE project_id=${projectId} AND deleted_at IS NULL`;
  if (!project) return yield* refused("Project unavailable");
  const [existing] =
    yield* sql`SELECT 1 FROM research_job_accounts WHERE authority_id=${authorityId}`;
  if (existing) return yield* refused("New allocation required");
  yield* sql`INSERT INTO research_allocation_offers VALUES(${authorityId},${installation},${projectId},${unit},${capacity},${issued},${expires},${verifier},NULL,NULL)`;
  return { scope, installation, unit, capacity, expires, secret };
}, independentWrite);

export const redeemEnrollmentForSession = Effect.fn("ResearchAllocation.redeemForSession")(
  function* (session: Person, input: Scope, secret: Redacted.Redacted<string>) {
    const scope = yield* decodeScope(input, strict);
    const installation = yield* install;
    const sql = yield* SqlClient.SqlClient;
    return yield* independentWrite(
      Effect.gen(function* () {
        yield* localPerson(session);
        const now = yield* clock;
        const [row] = yield* sql<{
          unit: typeof Funding.Type.unit;
          capacity: number;
          issued: number;
          expires: number;
          verifier: string;
        }>`
        SELECT f.unit,f.capacity,f.issued,f.expires,f.verifier FROM research_allocation_offers f JOIN projection_projects p USING(project_id)
        WHERE f.installation=${installation} AND f.project_id=${scope.projectId} AND f.authority_id=${scope.authorityId}
        AND f.consumed IS NULL AND p.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM research_allocation_owners WHERE authority_id=f.authority_id)
        AND NOT EXISTS(SELECT 1 FROM research_job_accounts WHERE authority_id=f.authority_id)`;
        if (
          !row ||
          now < row.issued ||
          now >= row.expires ||
          !Redacted.isRedacted(secret) ||
          !/^[0-9a-f]{64}$/u.test(Redacted.value(secret)) ||
          row.verifier !==
            envelope(
              installation,
              scope,
              row.unit,
              row.capacity,
              row.issued,
              row.expires,
              Redacted.value(secret),
            )
        )
          return yield* refused("Enrollment unavailable");
        yield* sql`UPDATE research_allocation_offers SET consumed=${now},redeemed_by=${session.sessionId} WHERE authority_id=${scope.authorityId} AND consumed IS NULL`;
        yield* sql`INSERT INTO research_job_accounts VALUES(${scope.projectId},${scope.authorityId},${row.unit},${row.capacity})`;
        yield* sql`INSERT INTO research_allocation_owners VALUES(${scope.authorityId},${scope.projectId},${row.unit},${session.sessionId},${session.subject},${now})`;
        return scope;
      }),
    );
  },
);

export const redeemEnrollment = Effect.fn("ResearchAllocation.redeem")(function* (
  request: Browser,
  input: Scope,
  secret: Redacted.Redacted<string>,
) {
  return yield* redeemEnrollmentForSession(yield* directPerson(request), input, secret);
});
export const owned = Effect.fn("ResearchAllocation.owned")(function* (
  scope: Scope,
  session: Person,
) {
  yield* localPerson(session);
  const sql = yield* SqlClient.SqlClient,
    installation = yield* install;
  const [row] = yield* sql<{ unit: typeof Funding.Type.unit; capacity: number; ownerId: string }>`
    SELECT a.unit,a.capacity,o.session_id AS ownerId FROM research_allocation_owners o JOIN research_allocation_offers f USING(authority_id,project_id,unit)
    JOIN research_job_accounts a USING(authority_id,project_id,unit) JOIN projection_projects p USING(project_id)
    WHERE o.authority_id=${scope.authorityId} AND o.project_id=${scope.projectId}
    AND f.installation=${installation} AND a.capacity=f.capacity AND o.redeemed=f.consumed AND f.redeemed_by=o.session_id AND p.deleted_at IS NULL`;
  if (!row) return yield* refused("Owned accounting allocation unavailable");
  return row;
});
const positive = Quantity.check(Schema.isGreaterThan(0));
export const Delegation = Schema.Struct({
  ...LedgerScope.fields,
  revision: positive,
  targetId: JobIntent.fields.targetId,
  targetGeneration: positive,
  targetEnrollmentDigest: Sha256Hex,
  unit: Funding.fields.unit,
  ceiling: positive,
  expires: positive,
});
const decodeDelegation = Schema.decodeEffect(Delegation);
export const latestDelegation = Effect.fn("ResearchAllocation.latestDelegation")(function* (
  scope: Scope,
) {
  const sql = yield* SqlClient.SqlClient;
  const [row] = yield* sql<{
    revision: number;
    terms: string;
    issued: number;
    revoked: number | null;
  }>`
    SELECT d.revision,d.terms,d.issued,r.revoked FROM research_allocation_delegations d LEFT JOIN research_allocation_revocations r USING(authority_id,revision)
    WHERE d.authority_id=${scope.authorityId} ORDER BY d.revision DESC LIMIT 1`;
  return row;
});
export const delegateToSelfForSession = Effect.fn("ResearchAllocation.delegateForSession")(
  function* (session: Person, input: typeof Delegation.Type) {
    const terms = yield* decodeDelegation(input, strict);
    const sql = yield* SqlClient.SqlClient;
    return yield* independentWrite(
      Effect.gen(function* () {
        const allocation = yield* owned(terms, session);
        const now = yield* clock,
          content = canonicalJson(terms),
          prior = yield* latestDelegation(terms);
        if (
          terms.unit !== allocation.unit ||
          terms.ceiling > allocation.capacity ||
          terms.expires <= now
        )
          return yield* refused("Incompatible delegation terms");
        if (prior?.revision === terms.revision && prior.terms === content && prior.revoked === null)
          return terms.revision;
        if (terms.revision !== (prior?.revision ?? 0) + 1)
          return yield* refused("Delegation revision conflict");
        yield* sql`INSERT INTO research_allocation_delegations VALUES(${terms.authorityId},${terms.revision},${allocation.ownerId},${content},${now})`;
        return terms.revision;
      }),
    );
  },
);

export const delegateToSelf = Effect.fn("ResearchAllocation.delegate")(function* (
  request: Browser,
  input: typeof Delegation.Type,
) {
  return yield* delegateToSelfForSession(yield* directPerson(request), input);
});
export const revokeDelegation = Effect.fn("ResearchAllocation.revoke")(function* (
  request: Browser,
  scope: Scope,
  revision: number,
) {
  const session = yield* directPerson(request),
    sql = yield* SqlClient.SqlClient;
  return yield* independentWrite(
    Effect.gen(function* () {
      yield* owned(scope, session);
      const current = yield* latestDelegation(scope);
      if (!current || current.revision !== revision) return yield* refused("Stale delegation");
      if (current.revoked === null) {
        const now = yield* clock;
        yield* sql`INSERT INTO research_allocation_revocations VALUES(${scope.authorityId},${revision},${now})`;
      }
    }),
  );
});
