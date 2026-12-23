import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { ProjectId } from "@ntpo/contracts";
import { canonicalJson, sha256Hex } from "@ntpo/shared/researchDirectionContext";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as FileSystem from "effect/FileSystem";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as SqlClient from "effect/sql/SqlClient";
import * as Auth from "../auth/EnvironmentAuth.ts";
import * as Sessions from "../auth/SessionStore.ts";
import * as Secrets from "../auth/ServerSecretStore.ts";
import { onMainListener, onMainListenerAuth } from "../auth/connectionContext.testkit.ts";
import * as Config from "../config.ts";
import * as Env from "../environment/ServerEnvironment.ts";
import * as Threads from "../orchestration-v2/ThreadManagementService.ts";
import * as Results from "../threadResults/ThreadResultService.ts";
import * as Sqlite from "../persistence/Sqlite.ts";
import * as SqliteTestkit from "../persistence/Sqlite.testkit.ts";
import * as Research from "./ResearchService.ts";
import {
  issueLocalEnrollment,
  redeemEnrollment,
  delegateToSelf,
  type Scope,
} from "./ResearchAllocationOwner.ts";
import { challengeProposal, confirmProposal } from "./ResearchAllocationConsent.ts";
import { spec } from "./ResearchJobLedger.testkit.ts";

export const host = Config.layerTest(process.cwd(), { prefix: "ntpo-local-allocation-" }).pipe(
  Layer.provideMerge(Layer.mergeAll(NodeCrypto.layer, NodeServices.layer)),
);
export const dbFile = Effect.gen(function* () {
  const filename =
    (yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped()) + "/allocation.sqlite";
  yield* SqliteTestkit.copyTo(filename);
  return filename;
});
const researchLayer = Research.layer.pipe(
  Layer.provide(Results.layer),
  Layer.provide(Layer.mock(Threads.ThreadManagementService)({})),
);
export const app = (file: string) =>
  Layer.merge(Auth.layer, researchLayer).pipe(
    Layer.provideMerge(Sqlite.layerFromPath(file)),
    Layer.provide(Secrets.layer),
    Layer.provideMerge(Env.layerIdentity),
  );
export const http = (headers: Record<string, string>) =>
  onMainListener(HttpServerRequest.fromWeb(new Request("http://127.0.0.1/", { headers })));
export const paired = Effect.gen(function* () {
  const auth = onMainListenerAuth(yield* Auth.EnvironmentAuth),
    sessions = yield* Sessions.SessionStore;
  const pairing = yield* auth.issuePairingCredential({ scopes: ["orchestration:operate"] });
  const exchanged = yield* auth.createBrowserSession(pairing.credential, { deviceType: "desktop" });
  const request = http({ cookie: sessions.cookieName + "=" + exchanged.sessionToken });
  const session = yield* auth.authenticateBrowserSession(request);
  return { request, id: session.sessionId };
});
export const projectId = ProjectId.make("p-local");
export const project = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`INSERT INTO projection_projects(project_id,title,workspace_root,scripts_json,created_at,updated_at) VALUES(${projectId},'p','/fixture','[]','t','t')`;
});
export const newOffer = () => issueLocalEnrollment({ projectId, unit: "cpu_ms", capacity: 100 });
export const newDecision = Effect.gen(function* () {
  const research = yield* Research.ResearchService;
  const card = yield* research.cardCreate({
    projectId,
    kind: "proposal",
    question: "Compare condition?",
    options: [
      { id: "a", label: "Compare", rationale: "", cost: "", recommended: false, evidenceRef: null },
    ],
  });
  const { decision } = yield* research.cardSelect({ cardId: card.id, optionId: "a" });
  return decision.id;
});
export const provision = Effect.gen(function* () {
  yield* project;
  const person = yield* paired;
  const offer = yield* newOffer();
  const scope = yield* redeemEnrollment(person.request, offer.scope, offer.secret);
  const terms = {
    ...scope,
    revision: 1,
    targetId: spec(1).targetId,
    targetGeneration: 1,
    targetEnrollmentDigest: "d".repeat(64),
    unit: "cpu_ms",
    ceiling: 100,
    expires: 86400000,
  } as const;
  yield* delegateToSelf(person.request, terms);
  return { person, scope, terms };
});
export const proposalFor = Effect.fn("AllocationTest.proposal")(function* (
  scope: Scope,
  decisionId: Effect.Success<typeof newDecision>,
  amount: number,
) {
  const direction = yield* (yield* Research.ResearchService).directionContextPreview({ projectId });
  return {
    version: 1,
    ...scope,
    decisionId,
    revision: 1,
    targetGeneration: 1,
    targetEnrollmentDigest: "d".repeat(64),
    intent: spec(amount),
    directionRevision: direction.compassRevision,
    directionDigest: direction.payload.sha256,
    evaluation: { revision: 1, criteria: "Compare baseline" },
    purpose: "exploration",
    validFrom: 0,
    validUntil: 86400000,
  } as const;
});
export const pack = <P extends Parameters<typeof canonicalJson>[0]>(proposal: P) => ({
  proposal,
  expectedDigest: sha256Hex(canonicalJson(proposal)),
});
export const grantFor = Effect.fn("AllocationTest.grant")(function* (
  setup: Effect.Success<typeof provision>,
  decision: Effect.Success<typeof newDecision>,
  amount: number,
) {
  const input = pack(yield* proposalFor(setup.scope, decision, amount));
  const challenge = yield* challengeProposal(setup.person.request, input, 1);
  yield* confirmProposal(setup.person.request, challenge.id, input, "authorize-exploration");
  return { input, id: challenge.id };
});
export const rows = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const [row] = yield* sql<{
    owners: number;
    grants: number;
    links: number;
    holds: number;
    claimed: number;
    accounts: number;
  }>`SELECT
  (SELECT COUNT(*) FROM research_allocation_owners) owners,(SELECT COUNT(*) FROM research_allocation_grants) grants,
  (SELECT COUNT(*) FROM research_allocation_links) links,(SELECT COUNT(*) FROM research_job_holds) holds,
  (SELECT COUNT(*) FROM research_job_outbox WHERE claimed=1) claimed,(SELECT COUNT(*) FROM research_job_accounts) accounts`;
  if (!row) throw Error("Missing count");
  return row;
});
