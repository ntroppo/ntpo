import { assert, it } from "@effect/vitest";
import { ProviderInstanceId, type MasterRequest } from "@ntpo/contracts";
import {
  makeReviewCache,
  precheckAnalysis,
  precheckStudyBundle,
  reviewCacheKey,
  type VerifiedAnalysis,
} from "./researchReviewCache.ts";

const side = (value: number) => ({ metric: "median_ms", value, samples: [value] });
const comparison = (measurements: unknown, overrides: Record<string, unknown> = {}) => ({
  question: "Faster?",
  status: "compatible",
  checks: [{ key: "Control", a: "test", b: "ev", state: "passed" }],
  mathSummary: JSON.stringify(measurements),
  ...overrides,
});
const bundle: MasterRequest["bundle"] = {
  projectId: "report_a",
  versionId: "report_a@1",
  claim: { id: "report_a", kind: "study", quote: "Faster?", text: "Faster?" },
  evidence: [
    { id: "ev", file: "out", locatorLabel: "ev", role: "measurement", excerpt: "median_ms=9" },
  ],
  comparisons: [comparison({ baseline: side(12), condition: side(9) })],
  openQuestions: [],
};
const route = {
  instanceId: ProviderInstanceId.make("codex"),
  model: "fixture",
  label: "Codex",
  destination: "codex",
};
const answer = (text: string): VerifiedAnalysis => ({
  interrupted: false,
  droppedCitations: [],
  observations: [{ text, evidenceIds: [] }],
  interpretations: [],
  counterarguments: [],
  questions: [],
});
const codes = (input: Parameters<typeof precheckStudyBundle>[0]) =>
  precheckStudyBundle(input).map((finding) => finding.code);

it("keys a review by its content, so only a changed input asks again", () => {
  const key = reviewCacheKey({ bundle, route, blind: true });
  const reordered = Object.fromEntries(Object.entries(bundle).toReversed()) as typeof bundle;
  assert.match(key, /^[0-9a-f]{64}$/u);
  assert.equal(reviewCacheKey({ bundle: reordered, route, blind: true }), key);
  const changed = [
    { bundle: { ...bundle, versionId: "report_a@2" }, route, blind: true },
    { bundle: { ...bundle, evidence: [] }, route, blind: true },
    { bundle, route: { ...route, model: "other" }, blind: true },
    { bundle, route, blind: false },
  ].map(reviewCacheKey);
  assert.equal(new Set([key, ...changed]).size, 5);
});

it("drops the least recently used review at the limit", () => {
  const cache = makeReviewCache(2, 1000);
  cache.set("a", answer("a"), 0);
  cache.set("b", answer("b"), 0);
  assert.deepEqual(cache.get("a", 1), answer("a"));
  cache.set("c", answer("c"), 1);
  assert.isUndefined(cache.get("b", 1));
  assert.deepEqual(cache.get("a", 1), answer("a"));
  assert.deepEqual(cache.get("c", 1), answer("c"));
});

it("forgets a review after its lifetime even when it was read in between", () => {
  const cache = makeReviewCache(2, 1000);
  cache.set("a", answer("a"), 0);
  assert.isDefined(cache.get("a", 999));
  assert.isUndefined(cache.get("a", 1000));
  cache.set("b", answer("b"), 5000);
  assert.isUndefined(cache.get("b", 10), "the clock was set back");
});

it("keeps a stored review safe from changes its readers make", () => {
  const cache = makeReviewCache();
  const original = answer("a");
  cache.set("a", original, 0);
  original.observations.length = 0;
  cache.get("a", 0)?.observations.push({ text: "added", evidenceIds: [] });
  assert.deepEqual(cache.get("a", 0), answer("a"));
});

it("finds nothing wrong with a complete study", () => {
  assert.deepEqual(precheckStudyBundle(bundle), []);
  const sampled = { baseline: { samples: [1, 2] }, condition: { value: 3 } };
  assert.deepEqual(codes({ ...bundle, comparisons: [comparison(sampled)] }), []);
});

it("names missing measurements, pairs and checks but leaves the judgment to a model", () => {
  const cases = [
    [comparison({ baseline: null, condition: null }), ["no_measurements"]],
    [
      comparison({ baseline: { value: "12" }, condition: { samples: [null] } }),
      ["no_measurements"],
    ],
    [comparison({}, { mathSummary: "not json" }), ["no_measurements"]],
    [comparison({ baseline: null, condition: side(9) }), ["not_comparable"]],
    [
      comparison({ baseline: side(12), condition: side(9) }, { status: "incompatible" }),
      ["not_comparable"],
    ],
    [comparison({ baseline: side(12), condition: side(9) }, { checks: [] }), ["missing_checks"]],
  ] as const;
  for (const [item, expected] of cases) {
    const findings = precheckStudyBundle({ ...bundle, comparisons: [item] });
    assert.deepEqual(
      findings.map((finding) => finding.code),
      [...expected],
    );
    assert.isUndefined(precheckAnalysis(findings));
  }
  assert.deepEqual(codes({ ...bundle, comparisons: [] }), ["no_measurements", "missing_checks"]);
});

it("settles a study without readable evidence as inconclusive, the same way every time", () => {
  for (const evidence of [[], [{ ...bundle.evidence[0]!, excerpt: " \n" }]]) {
    const findings = precheckStudyBundle({ evidence, comparisons: [] });
    const analysis = precheckAnalysis(findings);
    assert.equal(analysis?.verdict?.judgment, "inconclusive");
    assert.include(analysis?.verdict?.reason, "No model was called.");
    assert.lengthOf(analysis?.counterarguments ?? [], 3);
    assert.deepEqual(precheckAnalysis(findings), analysis);
  }
});
