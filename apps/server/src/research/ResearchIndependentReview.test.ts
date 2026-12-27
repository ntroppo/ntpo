import { assert, it } from "@effect/vitest";
import type { StudyMaterial } from "@ntpo/contracts";
import {
  buildBlindReviewPacket,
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
    ["citations", "spread"],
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
