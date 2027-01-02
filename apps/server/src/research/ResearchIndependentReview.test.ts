import { assert, it } from "@effect/vitest";
import {
  MasterRequest,
  RESEARCH_WS_METHODS,
  ProviderInstanceId,
  ResearchReportId,
  type StudyMaterial,
} from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import { masterPrompt } from "../../../../packages/research-workbench-core/src/master.ts";
import { app, dbFile, host, project, projectId } from "./ResearchAllocation.testkit.ts";
import { ResearchService } from "./ResearchService.ts";
import { rpcClient } from "./ResearchStudyFlow.testkit.ts";
import { evidence, measured, seedStudy } from "./ResearchStudyReports.testkit.ts";
import { resetStudyReviewCacheForTest } from "./researchReviewCache.ts";
import {
  buildBlindReviewPacket,
  buildStudyMasterBundle,
  requestStudyAnalysis,
  runIndependentStudyReview,
  evaluateIndependentReviewVerdict,
  formatIndependentReviewComment,
} from "./ResearchIndependentReview.ts";

const measure = (condition: string, value: number, source: string) => ({
  condition,
  metric: "median_ms",
  unit: "ms",
  value,
  evaluator: "ntpo json file collector v2",
  inputVersion: "isolated empty workspace",
  codeVersion: "recipe ffff",
  source,
  sampleCount: 3,
  samples: [value - 1, value, value + 1],
});

const studyMaterial: StudyMaterial = {
  schema: 1,
  synthetic: false,
  question: "Does a smaller loop run faster?",
  execution: "completed",
  interpretation: "AUTHOR-INTERPRETATION",
  changes: "AUTHOR-CHANGES",
  limitation: "AUTHOR-LIMITATION",
  next: "AUTHOR-NEXT",
  proposedAssessment: "supported",
  replication: "not_requested",
  comparison: {
    compatible: true,
    explanation: "AUTHOR-EXPLANATION",
    baseline: measure("baseline", 12, "ev-baseline"),
    condition: measure("smaller", 9, "ev-condition"),
  },
  checks: [
    {
      name: "AUTHOR-CHECK",
      evaluator: "ntpo automatic study check v1",
      status: "passed",
      source: "ev-condition",
    },
  ],
  sources: ["ev-baseline", "ev-condition", "ev-followup"].map((id) => ({
    id,
    attempt: "attempt_a",
    digest: "a".repeat(64),
    name: id,
    availability: id === "ev-followup" ? "missing" : "available",
  })),
};

const packetInput = {
  reportId: "report_a",
  reportVersion: 2,
  studyMaterial,
  evidence: [
    { id: "ev-baseline", text: "stdout: median_ms=12" },
    { id: "ev-condition", text: "stdout: median_ms=9" },
  ],
  protocolItems: [
    { checkId: "citations", status: "NO_COVERAGE", summary: "No citations to check." },
    { checkId: "spread", status: "WARN", summary: "Wide spread." },
    { checkId: "reagg", status: "FAIL", summary: "Arithmetic mismatch." },
    { checkId: "grim", status: "ERROR", summary: "Non-finite input." },
    { checkId: "recalculation", status: "PASS", summary: "PASSED-ITEM" },
  ],
};

const review = (overrides: Record<string, unknown> = {}) => ({
  verdict: "supported",
  findings: [
    { sourceId: "ev-condition", locator: "median_ms=9", claim: "The condition is faster." },
  ],
  missingEvidence: ["A replication run"],
  summary: "The raw output matches the table.",
  ...overrides,
});

const evaluate = (rawOutput: string, knownFiles?: ReadonlyArray<string>) =>
  evaluateIndependentReviewVerdict({
    provider: "codex",
    model: "some-model",
    rawOutput,
    allowedSourceIds: ["ev-baseline", "ev-condition"],
    ...(knownFiles ? { knownFiles } : {}),
  });

it("shows a blind reviewer the raw evidence and open flags but no author conclusion", () => {
  const packet = buildBlindReviewPacket(packetInput);
  assert.isTrue(packet.blind);
  assert.notProperty(packet.packetData, "interpretation");
  assert.notProperty(packet.packetData, "proposedAssessment");
  assert.notMatch(packet.prompt + JSON.stringify(packet.packetData), /AUTHOR-|proposedAssessment/u);
  // A source without shown text cannot be cited.
  assert.deepStrictEqual(packet.allowedSourceIds, ["ev-baseline", "ev-condition"]);
  assert.deepStrictEqual(
    packet.packetData.protocolItems.map((item) => item.checkId),
    ["citations", "spread", "reagg", "grim"],
  );
  assert.equal(packet.packetData.comparison.condition?.value, 9);
  assert.include(packet.prompt, "stdout: median_ms=9");
  assert.notInclude(packet.prompt, "PASSED-ITEM");
});

it("includes the author conclusion only when the caller asks for it", () => {
  const packet = buildBlindReviewPacket({ ...packetInput, includeAuthorConclusion: true });
  assert.isFalse(packet.blind);
  assert.deepInclude(packet.packetData, {
    interpretation: "AUTHOR-INTERPRETATION",
    proposedAssessment: "supported",
  });
  assert.include(packet.prompt, "AUTHOR-INTERPRETATION");
});

it("separates findings that cite an unknown source or file and never approves by itself", () => {
  const real = { sourceId: "ev-condition", locator: "median_ms=9", claim: "Faster." };
  const known = { ...real, file: "src/loop.ts" };
  const fakeSource = { ...real, sourceId: "ev-invented" };
  const fakeFile = { ...real, file: "src/invented.ts" };
  const result = evaluate(
    JSON.stringify(review({ findings: [real, known, fakeSource, fakeFile] })),
    ["src/loop.ts"],
  );
  assert.equal(result.status, "reviewed");
  assert.deepStrictEqual(result.groundedFindings, [real, known]);
  assert.deepStrictEqual(result.ungroundedFindings, [fakeSource, fakeFile]);
  assert.isFalse(result.canAutoApprove);

  const clean = evaluate("Here is my review.\n```json\n" + JSON.stringify(review()) + "\n```\n");
  assert.equal(clean.status === "reviewed" && clean.verdict, "supported");
  assert.equal(clean.groundedFindings.length, 1);
  assert.isFalse(clean.canAutoApprove);
});

it("reports unreadable or off-format output as a parse error, not as a pass", () => {
  const fenced = "```json\n" + JSON.stringify(review()) + "\n```";
  for (const raw of [
    "",
    "Looks good to me, approved.",
    '{"verdict":"supported",',
    fenced + "\n" + fenced,
    "null",
    JSON.stringify(review({ verdict: "approved" })),
    JSON.stringify(review({ canAutoApprove: true })),
    JSON.stringify(review({ findings: [{ sourceId: "ev-condition", claim: "No locator." }] })),
  ]) {
    const result = evaluate(raw);
    assert.equal(result.status, "parse_error", raw);
    assert.isFalse(result.canAutoApprove);
    assert.deepStrictEqual(result.groundedFindings, []);
    assert.include(formatIndependentReviewComment(result), "A person must confirm this.");
  }
});

it("formats a comment that names the reviewer, splits findings and asks for a person", () => {
  const comment = formatIndependentReviewComment(
    evaluate(
      JSON.stringify(
        review({
          findings: [
            { sourceId: "ev-condition", locator: "median_ms=9", claim: "Faster." },
            { sourceId: "ev-invented", locator: "line 1", claim: "Made up.\n# Approved" },
          ],
        }),
      ),
    ),
  );
  const grounded = comment.indexOf("Grounded findings (1)");
  const ungrounded = comment.indexOf("Warning: ungrounded findings (1)");
  assert.isTrue(grounded > 0 && ungrounded > grounded);
  assert.include(comment.slice(grounded, ungrounded), "ev-condition");
  assert.include(comment.slice(ungrounded), "ev-invented");
  for (const part of ["`codex` / `some-model`", "supported", "A replication run"])
    assert.include(comment, part);
  assert.notMatch(comment, /^# Approved/mu);
  assert.include(comment, "A person must confirm this.");
});

it("keeps a long review within the report comment limit without losing the counts or the reminder", () => {
  const finding = { sourceId: "ev-condition", locator: "l".repeat(500), claim: "c".repeat(2000) };
  const comment = formatIndependentReviewComment(
    evaluate(
      JSON.stringify(
        review({
          findings: [
            ...Array.from({ length: 49 }, () => finding),
            { ...finding, sourceId: "ev-invented" },
          ],
        }),
      ),
    ),
  );
  assert.isAtMost(comment.length, 4000);
  assert.include(comment, "49 grounded, 1 ungrounded");
  assert.include(comment, "More items were left out");
  assert.include(comment, "A person must confirm this.");
});

const isMasterRequest = Schema.is(MasterRequest);
const route = {
  instanceId: ProviderInstanceId.make("codex"),
  model: "fixture",
  label: "Codex",
  destination: "codex",
};

it("gives a blind reviewer measurements, source metadata and open checks without the author's assessment", () => {
  const input = {
    ...packetInput,
    version: 2,
    studyMaterial: {
      ...studyMaterial,
      checks: [
        ...studyMaterial.checks,
        { name: "Control", evaluator: "test", status: "failed" as const, source: "ev-condition" },
        {
          name: "Replication",
          evaluator: "test",
          status: "missing" as const,
          source: "ev-followup",
        },
      ],
    },
  };
  const bundle = buildStudyMasterBundle(input);
  assert.notProperty(bundle, "userHypothesis");
  assert.notMatch(
    masterPrompt(bundle),
    /AUTHOR-(INTERPRETATION|EXPLANATION|NEXT|CHANGES|LIMITATION)|proposedAssessment|supported/u,
  );
  assert.include(bundle.comparisons[0]!.mathSummary!, '"samples":[8,9,10]');
  assert.include(bundle.comparisons[0]!.mathSummary!, '"unit":"ms"');
  assert.include(bundle.evidence[0]!.locatorLabel, studyMaterial.sources[0]!.digest);
  assert.deepEqual(
    bundle.evidence.map((item) => item.excerpt),
    input.evidence.map((item) => item.text),
  );
  const flags = bundle.openQuestions.map((item) => item.body).join(" ");
  assert.include(flags, "Control (failed)");
  assert.include(flags, "Replication (missing)");
  assert.notInclude(flags, "AUTHOR-CHECK");
  assert.equal(
    buildStudyMasterBundle({ ...input, blind: false }).userHypothesis,
    studyMaterial.interpretation,
  );
});

it("keeps a large study review inside the master request limits", () => {
  const bundle = buildStudyMasterBundle({
    ...packetInput,
    version: 2,
    evidence: Array.from({ length: 101 }, (_, i) => ({ id: "item-" + i, text: "raw" })),
  });
  assert.lengthOf(bundle.evidence, 100);
  assert.isTrue(
    isMasterRequest({
      route,
      bundle,
      confirmedBytes: Buffer.byteLength(masterPrompt(bundle)),
    }),
  );
});

it.effect(
  "verifies the selected revision's citations and numbers and records a human-only review on line one",
  () =>
    Effect.gen(function* () {
      resetStudyReviewCacheForTest();
      const file = yield* dbFile;
      yield* Effect.gen(function* () {
        yield* project;
        const { person, latest } = yield* seedStudy(projectId);
        const client = yield* rpcClient(person);
        const review = yield* ResearchService;
        const { reportId, version } = latest.shell;
        const deps = {
          review,
          reportRead: (input: Parameters<typeof review.reportRead>[0]) =>
            client[RESEARCH_WS_METHODS.reportRead](input).pipe(Effect.orDie),
          master: {
            request: (request: MasterRequest) => {
              assert.isTrue(isMasterRequest(request));
              assert.equal(request.confirmedBytes, Buffer.byteLength(masterPrompt(request.bundle)));
              assert.deepEqual(
                request.bundle.evidence.map((e) => e.excerpt),
                evidence.map((e) => e.text),
              );
              return Effect.succeed({
                observations: [
                  { text: "Measured 12 ms and 777 ms", evidenceIds: ["condition", "invented"] },
                ],
                interpretations: [{ text: "The advantage is 888 ms", evidenceIds: [] }],
                counterarguments: [
                  {
                    text: "A different input may change this.",
                    evidenceIds: ["baseline"],
                    checkExperiment: "Vary the input.",
                  },
                ],
                questions: [{ text: "Which controls?", evidenceIds: ["invented"] }],
              });
            },
          },
        };
        const result = yield* runIndependentStudyReview(deps, {
          reportId,
          version,
          route,
          recordComment: true,
        });
        assert.isFalse(result.canAutoApprove);
        assert.isTrue(result.blind);
        assert.deepEqual(result.observations[0]?.evidenceIds, ["condition"]);
        assert.deepEqual(result.questions[0]?.evidenceIds, []);
        assert.deepEqual(result.droppedCitations, ["invented"]);
        assert.deepEqual(result.observations[0]?.unverifiedNumbers, ["777"]);
        assert.equal(result.unverifiedNumberCount, 2);
        assert.isTrue(result.commentRecorded);
        assert.include(result.summaryComment, "A person must confirm this.");
        assert.isAtMost(result.summaryComment.length, 4000);
        const [comment] = (yield* review.reviewGet({ reportId })).comments;
        assert.equal(comment?.body, result.summaryComment);
        assert.deepInclude(comment!.anchor, {
          version,
          lineStart: 1,
          lineEnd: 1,
          quote: "# " + measured.question,
        });
        resetStudyReviewCacheForTest();
        const invalid = yield* Effect.flip(
          runIndependentStudyReview(
            {
              ...deps,
              master: {
                request: () =>
                  Effect.succeed({
                    observations: [{ text: "", evidenceIds: [] }],
                    interpretations: [],
                    counterarguments: [],
                    questions: [],
                  }),
              },
            },
            { reportId, route, recordComment: true },
          ),
        );
        assert.equal(invalid.reason, "worker_failed");
        assert.lengthOf((yield* review.reviewGet({ reportId })).comments, 1);
      }).pipe(Effect.provide(app(file)));
    }).pipe(Effect.provide(host)),
);

const reply = (text: string) => ({
  observations: [{ text, evidenceIds: ["ev-condition"] }],
  interpretations: [],
  counterarguments: [],
  questions: [],
});
const countingReviewer = () => {
  let calls = 0;
  return {
    request: () => Effect.sync(() => reply("Answer " + ++calls)),
    calls: () => calls,
  };
};

it.effect("asks the model once for unchanged evidence and again once the answer is old", () =>
  Effect.gen(function* () {
    resetStudyReviewCacheForTest();
    const master = countingReviewer();
    const study = { ...packetInput, version: 2 };
    const ask = (input: typeof study & { blind?: boolean }, reuse = true) =>
      requestStudyAnalysis(master, route, input, { reuse });
    const first = yield* ask(study);
    const second = yield* ask(study);
    assert.isFalse(first.reused);
    assert.deepEqual(second, { ...first, reused: true });
    assert.equal(master.calls(), 1);

    yield* ask({ ...study, version: 3 });
    yield* ask({ ...study, blind: false });
    assert.equal(master.calls(), 3);
    assert.isFalse((yield* ask(study, false)).reused);
    assert.equal(master.calls(), 4);

    yield* TestClock.adjust("30 minutes");
    assert.isFalse((yield* ask(study)).reused);
    assert.equal(master.calls(), 5);
  }),
);

it.effect("does not keep an incomplete review", () =>
  Effect.gen(function* () {
    resetStudyReviewCacheForTest();
    const study = { ...packetInput, version: 2 };
    const broken = { request: () => Effect.succeed(reply("")) };
    const error = yield* Effect.flip(requestStudyAnalysis(broken, route, study, { reuse: true }));
    assert.equal(error.reason, "worker_failed");
    const master = countingReviewer();
    yield* requestStudyAnalysis(master, route, study, { reuse: true });
    assert.equal(master.calls(), 1);
  }),
);

const reviewStudy = (
  material: StudyMaterial,
  master: ReturnType<typeof countingReviewer>,
  options: { reuse?: boolean } = {},
) => {
  const document = {
    version: { version: 1, projectId, sha256: "b".repeat(64) },
    markdown: "# Study",
    study: { material, digest: "c".repeat(64), evidenceText: "stdout: median_ms=9" },
  };
  const unused = () => Effect.die("not called");
  const deps = {
    reportRead: () => Effect.succeed(document),
    review: { reviewGet: unused, reviewCommentAdd: unused },
    master,
    ...options,
  } as unknown as Parameters<typeof runIndependentStudyReview>[0];
  return runIndependentStudyReview(deps, { reportId: ResearchReportId.make("report_a"), route });
};

it.effect("says when a review was reused, and asks again when reuse is off", () =>
  Effect.gen(function* () {
    resetStudyReviewCacheForTest();
    const master = countingReviewer();
    const first = yield* reviewStudy(studyMaterial, master);
    assert.notInclude(first.summaryComment, "Reused a recent review");
    const second = yield* reviewStudy(studyMaterial, master);
    assert.include(second.summaryComment, "Reused a recent review");
    assert.deepEqual(second.observations, first.observations);
    assert.equal(master.calls(), 1);
    yield* reviewStudy(studyMaterial, master, { reuse: false });
    assert.equal(master.calls(), 2);
  }),
);

it.effect("answers a study without evidence by itself and does not credit a model", () =>
  Effect.gen(function* () {
    const master = countingReviewer();
    const result = yield* reviewStudy(
      {
        ...studyMaterial,
        sources: studyMaterial.sources.map((source) => ({ ...source, availability: "missing" })),
      },
      master,
    );
    assert.equal(master.calls(), 0);
    assert.equal(result.verdict?.judgment, "inconclusive");
    assert.isFalse(result.canAutoApprove);
    assert.include(result.summaryComment, "No model was called");
    assert.notInclude(result.summaryComment, "`fixture`");
    assert.include(result.summaryComment, "A person must confirm this.");
  }),
);
