import { type StudyMaterial, type ProjectId } from "@ntpo/contracts";
import { sha256Hex } from "@ntpo/shared/researchDirectionContext";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { EnvironmentAuth } from "../auth/EnvironmentAuth.ts";
import { SessionStore } from "../auth/SessionStore.ts";
import { onMainListenerAuth } from "../auth/connectionContext.testkit.ts";
import {
  issueLocalEnrollment,
  redeemEnrollment,
  delegateToSelf,
} from "./ResearchAllocationOwner.ts";
import { challengeProposal, confirmProposal, reserveGrant } from "./ResearchAllocationConsent.ts";
import { http, pack } from "./ResearchAllocation.testkit.ts";
import { spec } from "./ResearchJobLedger.testkit.ts";
import { ResearchService } from "./ResearchService.ts";
import { publishStudyRevision } from "./ResearchStudyReports.ts";

export const evidence = [
  { id: "baseline", text: "DEMO aggregate: baseline median 18 ms, input set A." },
  { id: "condition", text: "DEMO aggregate: indexed median 12 ms, input set A." },
];
const measure = {
  condition: "Linear scan",
  metric: "Median lookup time",
  unit: "ms",
  value: 18,
  evaluator: "median-v1",
  inputVersion: "input-A-v1",
  codeVersion: "lookup-v1",
  source: "baseline",
};
export const measured: StudyMaterial = {
  schema: 1,
  synthetic: true,
  question: "Does indexing shorten lookup time?",
  execution: "completed",
  interpretation:
    "The indexed condition took 12 ms versus 18 ms for the baseline in this synthetic example.",
  changes:
    "Recovered the baseline and its original unit. The earlier revision could not support a comparison.",
  limitation:
    "Two fixture summaries describe this input only. Sampling uncertainty was not measured.",
  next: "Review the input manifest before considering another condition.",
  proposedAssessment: "supported",
  replication: "not_requested",
  comparison: {
    compatible: true,
    explanation:
      "Only the lookup strategy changed. Both summaries use the same input and evaluator.",
    baseline: measure,
    condition: { ...measure, condition: "Indexed lookup", value: 12, source: "condition" },
  },
  checks: [
    {
      name: "Input manifest match",
      evaluator: "manifest-check-v1",
      status: "passed",
      source: "condition",
    },
  ],
  sources: evidence.map((e) => ({
    id: e.id,
    name: e.id === "baseline" ? "Baseline summary" : "Indexed summary",
    attempt: "fixture-" + e.id,
    digest: sha256Hex(e.text),
    availability: "available",
  })),
};
export const missing: StudyMaterial = {
  ...measured,
  interpretation:
    "The process ended. The baseline summary is missing, so the result is inconclusive.",
  changes: "The process supplied one summary.",
  comparison: {
    ...measured.comparison,
    compatible: false,
    baseline: null,
    explanation: "Original baseline unavailable.",
  },
  sources: measured.sources.map((s) =>
    s.id === "baseline" ? { ...s, availability: "missing" } : s,
  ),
  checks: [
    {
      name: "Baseline manifest",
      evaluator: "manifest-check-v1",
      status: "missing",
      source: "baseline",
    },
  ],
};
export const pairReader = Effect.gen(function* () {
  const auth = onMainListenerAuth(yield* EnvironmentAuth),
    sessions = yield* SessionStore;
  const pair = yield* auth.issuePairingCredential({
    scopes: ["orchestration:operate", "orchestration:read"],
  });
  const browser = yield* auth.createBrowserSession(pair.credential, { deviceType: "desktop" });
  const request = http({ cookie: sessions.cookieName + "=" + browser.sessionToken });
  const person = yield* auth.authenticateBrowserSession(request);
  return { request, person, cookie: { name: sessions.cookieName, value: browser.sessionToken } };
});
export const seedStudy = Effect.fn("StudyTest.seed")(function* (projectId: ProjectId) {
  const { request, person, cookie } = yield* pairReader;
  const offer = yield* issueLocalEnrollment({ projectId, unit: "cpu_ms", capacity: 100 });
  const scope = yield* redeemEnrollment(request, offer.scope, offer.secret);
  const now = (yield* DateTime.now).epochMilliseconds,
    expires = now + 3600000;
  yield* delegateToSelf(request, {
    ...scope,
    revision: 1,
    targetId: spec(5).targetId,
    targetGeneration: 1,
    targetEnrollmentDigest: "d".repeat(64),
    unit: "cpu_ms",
    ceiling: 80,
    expires,
  });
  const research = yield* ResearchService;
  const card = yield* research.cardCreate({
    projectId,
    kind: "proposal",
    question: "DEMO: compare lookups?",
    options: [
      { id: "a", label: "Compare", rationale: "", cost: "", recommended: false, evidenceRef: null },
    ],
  });
  const { decision } = yield* research.cardSelect({ cardId: card.id, optionId: "a" });
  const direction = yield* research.directionContextPreview({ projectId });
  const proposal = pack({
    version: 1,
    ...scope,
    decisionId: decision.id,
    revision: 1,
    targetGeneration: 1,
    targetEnrollmentDigest: "d".repeat(64),
    intent: spec(30),
    directionRevision: direction.compassRevision,
    directionDigest: direction.payload.sha256,
    evaluation: { revision: 1, criteria: "Compare median lookup time on input A." },
    purpose: "exploration",
    validFrom: now,
    validUntil: expires,
  });
  const challenge = yield* challengeProposal(request, proposal, 1);
  const first = yield* publishStudyRevision(
    scope,
    challenge.id,
    missing,
    evidence.filter((s) => s.id === "condition"),
  );
  yield* confirmProposal(request, challenge.id, proposal, "authorize-exploration");
  yield* reserveGrant(request, scope, challenge.id);
  const append = (previous: typeof first, body: StudyMaterial, entries: typeof evidence) =>
    publishStudyRevision(scope, challenge.id, body, entries, {
      reportId: previous.shell.reportId,
      version: previous.shell.version,
      digest: previous.digest,
    });
  const blocked = yield* append(
    first,
    {
      ...missing,
      execution: "not_started",
      interpretation: "This proposed condition has no experiment result.",
      changes: "Added an unexecuted proposal for review.",
      sources: [],
      checks: [],
      comparison: {
        compatible: false,
        explanation: "No measurements were collected.",
        baseline: null,
        condition: null,
      },
    },
    [],
  );
  const failed = yield* append(
    blocked,
    {
      ...missing,
      interpretation:
        "The input manifest check failed. The measurements cannot support a conclusion.",
      changes: "Added a failed check to the record.",
      checks: [
        {
          name: "Input manifest match",
          evaluator: "manifest-check-v1",
          status: "failed",
          source: "condition",
        },
      ],
    },
    evidence.filter((s) => s.id === "condition"),
  );
  const condition = measured.comparison.condition;
  if (!condition) throw Error("Missing demo condition");
  const incomparable = yield* append(
    failed,
    {
      ...measured,
      interpretation: "The reported units disagree, so a shared comparison is unavailable.",
      changes: "Recovered an incompatible baseline.",
      comparison: {
        ...measured.comparison,
        compatible: false,
        explanation: "Units disagree in this revision.",
        condition: { ...condition, unit: "steps" },
      },
    },
    evidence,
  );
  const latest = yield* publishStudyRevision(scope, challenge.id, measured, evidence, {
    reportId: first.shell.reportId,
    version: incomparable.shell.version,
    digest: incomparable.digest,
  });
  return {
    person,
    cookie,
    scope,
    challenge,
    first,
    latest,
  };
});
