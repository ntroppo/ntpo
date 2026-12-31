import { it, expect } from "vite-plus/test";
import { verifyMasterAnalysis, type MasterBundle, masterPrompt } from "./master.ts";
const bundle: MasterBundle = {
  projectId: "p",
  versionId: "v",
  claim: { id: "c", kind: "general", quote: "4 ms", text: "not evidence 57" },
  evidence: [
    { id: "abc", file: "a.csv", locatorLabel: "2", role: "support", excerpt: "3.5% -2e3" },
  ],
  comparisons: [{ question: "general", status: "comparable", checks: [], mathSummary: "1,500" }],
  openQuestions: [],
};
const raw = {
  observations: [{ text: "4 ms 3.5% -2e3 1,500", evidenceIds: ["abc"] }],
  interpretations: [],
  counterarguments: [{ text: "대안", checkExperiment: "재검증", evidenceIds: ["abc"] }],
  questions: [{ text: "기간?" }],
};
it("retains a complete sourced analysis", () => {
  const result = verifyMasterAnalysis(bundle, JSON.stringify(raw));
  expect(result).toMatchObject({ ...raw, interrupted: false, droppedCitations: [] });
  if (!result.interrupted) expect(result.observations[0]?.unverifiedNumbers).toBeUndefined();
  expect(masterPrompt(bundle)).toContain(JSON.stringify(bundle));
});
it("drops invented citations across sections", () => {
  const item = { text: "a", evidenceIds: ["alien", "abc"] };
  expect(
    verifyMasterAnalysis(bundle, { ...raw, questions: [item], interpretations: [item] }),
  ).toMatchObject({
    droppedCitations: ["alien"],
    questions: [{ evidenceIds: ["abc"] }],
    interpretations: [{ evidenceIds: ["abc"] }],
  });
});
it("treats unsupported numeric tokens as unverified, including numbers only in paraphrases", () => {
  expect(
    verifyMasterAnalysis(bundle, {
      ...raw,
      observations: [{ text: "57 / -4.5, 3.5%", evidenceIds: [] }],
    }),
  ).toMatchObject({ observations: [{ unverifiedNumbers: ["57", "-4.5"] }] });
});
it("recovers truncated, missing and malformed fields", () => {
  for (const bad of [
    '{"observations":[',
    {},
    null,
    { ...raw, questions: undefined },
    { observations: [{}], interpretations: [], counterarguments: [{}], questions: [] },
  ])
    expect(verifyMasterAnalysis(bundle, bad)).toMatchObject({
      interrupted: true,
      rawFallback: expect.any(String),
    });
});
it("drops blank items and keeps the rest of the review", () => {
  const verdict = { judgment: "consistent", reason: "4 ms", proposal: "" };
  const blank = { text: " ", evidenceIds: [] };
  const result = verifyMasterAnalysis(bundle, {
    observations: [blank, ...raw.observations, {}, null],
    interpretations: [blank],
    counterarguments: [
      { text: "no check", checkExperiment: "", evidenceIds: [] },
      ...raw.counterarguments,
    ],
    questions: [{ text: "" }, ...raw.questions],
    planDraft: { question: "Q", controls: ["", "seed"], criterion: "" },
    verdict,
  });
  expect(result).toMatchObject({ interrupted: false, verdict, planDraft: { controls: ["seed"] } });
  if (result.interrupted) return;
  expect(result.observations.map((item) => item.text)).toEqual([raw.observations[0]?.text]);
  expect(result.interpretations).toEqual([]);
  expect(result.counterarguments.map((item) => item.text)).toEqual(["대안"]);
  expect(result.questions.map((item) => item.text)).toEqual(["기간?"]);
});
it("keeps a verdict, flags numbers it cannot trace and rejects one without a reason", () => {
  const verdict = {
    judgment: "inconsistent",
    reason: "4 ms 대신 57 ms예요",
    proposal: "다시 측정",
  };
  expect(verifyMasterAnalysis(bundle, { ...raw, verdict })).toMatchObject({
    verdict: { ...verdict, unverifiedNumbers: ["57"] },
  });
  for (const bad of [
    { ...verdict, reason: " " },
    { ...verdict, judgment: "approved" },
  ])
    expect(verifyMasterAnalysis(bundle, { ...raw, verdict: bad })).toMatchObject({
      interrupted: true,
    });
});
