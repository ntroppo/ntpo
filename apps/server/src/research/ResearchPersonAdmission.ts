import {
  AuthOrchestrationReadScope,
  AuthOrchestrationOperateScope,
  ResearchDecisionId,
  Sha256Hex,
} from "@ntpo/contracts";
import { canonicalJson, sha256Hex } from "@ntpo/shared/researchDirectionContext";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as SqlClient from "effect/sql/SqlClient";
import { DESKTOP_BOOTSTRAP_SUBJECT } from "../auth/PairingGrantStore.ts";
import { EnvironmentAuth, type AuthenticatedSession } from "../auth/EnvironmentAuth.ts";
import { sessionResolver, canResolveHumanStep } from "../handoffs/HumanStepAuthority.ts";
import { JobIntent, LedgerScope, Quantity } from "./researchJobLedgerModel.ts";
import { makeResearchRuntimeStore } from "./ResearchRuntimeStore.ts";

const revision = Quantity.check(Schema.isGreaterThan(0));
export const Proposal = Schema.Struct({
  version: Schema.Literal(1),
  ...LedgerScope.fields,
  decisionId: ResearchDecisionId,
  revision,
  targetGeneration: revision,
  targetEnrollmentDigest: Sha256Hex,
  intent: JobIntent,
  directionRevision: Quantity,
  directionDigest: Sha256Hex,
  evaluation: Schema.Struct({
    revision,
    criteria: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1024)),
  }),
  purpose: Schema.Literals(["exploration", "replication"]),
  validFrom: Quantity,
  validUntil: Quantity,
});
const requestSchema = Schema.Struct({ proposal: Proposal, expectedDigest: Sha256Hex });
class ResearchAdmissionRefused extends Schema.TaggedError<ResearchAdmissionRefused>()(
  "ResearchAdmissionRefused",
  { reason: Schema.String },
) {}
export const refused = (reason: string) => new ResearchAdmissionRefused({ reason });

export const directPersonSession = Effect.fn("ResearchAdmission.directPersonSession")(function* (
  session: AuthenticatedSession | null,
) {
  if (
    !session ||
    (session.method !== "browser-session-cookie" &&
      !(
        session.method === "bearer-access-token" &&
        session.subject === DESKTOP_BOOTSTRAP_SUBJECT &&
        !session.penBinding &&
        session.connectAccessGeneration === undefined &&
        session.scopes.includes(AuthOrchestrationReadScope)
      )) ||
    !canResolveHumanStep(sessionResolver(session), "person_only") ||
    !session.scopes.includes(AuthOrchestrationOperateScope) ||
    session.subject === "reusable-dev-token" ||
    session.subject === "reusable-dev-token-child"
  ) {
    return yield* refused("Direct paired person with orchestration:operate required");
  }
  return session;
});

export const directPerson = Effect.fn("ResearchAdmission.directPerson")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const auth = yield* EnvironmentAuth;
  const session = yield* auth.authenticateBrowserSession(request);
  if (session.method !== "browser-session-cookie")
    return yield* refused("Browser session required");
  return yield* directPersonSession(session);
});
export const decodeProposal = Effect.fn("ResearchAdmission.decode")(function* (input: unknown) {
  const { proposal, expectedDigest } = yield* Schema.decodeUnknownEffect(requestSchema)(input, {
    onExcessProperty: "error",
  });
  const proposalDigest = sha256Hex(canonicalJson(proposal));
  if (proposalDigest !== expectedDigest || proposal.intent.amount === 0)
    return yield* refused("Proposal content or ceiling differs");
  return { proposal, proposalDigest };
});
export const currentProposal = Effect.fn("ResearchAdmission.currentProposal")(function* (
  proposal: typeof Proposal.Type,
) {
  const now = (yield* DateTime.now).epochMilliseconds;
  if (now < proposal.validFrom || now >= proposal.validUntil)
    return yield* refused("Proposal outside validity");
  const sql = yield* SqlClient.SqlClient;
  const [decision] =
    yield* sql`SELECT 1 FROM research_decisions d JOIN projection_projects p USING(project_id)
      WHERE d.project_id=${proposal.projectId} AND d.decision_id=${proposal.decisionId}
      AND d.status='locked' AND p.deleted_at IS NULL`;
  if (!decision) return yield* refused("No current decision in the requested project");
  const direction = yield* makeResearchRuntimeStore(sql).directionContextPreview({
    projectId: proposal.projectId,
  });
  if (
    direction.compassRevision !== proposal.directionRevision ||
    direction.payload.sha256 !== proposal.directionDigest
  )
    return yield* refused("Project direction changed");
});
