import * as Schema from "effect/Schema";
import { ProviderInstanceId } from "./providerInstance.ts";
const text = Schema.String.check(Schema.isMaxLength(16384));
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(256));
const record = Schema.Struct({ text, evidenceIds: Schema.Array(id) });
/** Whether the recorded comparison and checks hold up against the evidence, not whether the idea won. */
export const ResearchReviewJudgment = Schema.Literals([
  "consistent",
  "inconsistent",
  "inconclusive",
]);
export type ResearchReviewJudgment = typeof ResearchReviewJudgment.Type;

export const ResearchReviewVerdict = Schema.Struct({
  judgment: ResearchReviewJudgment,
  reason: Schema.String,
  proposal: Schema.String,
  unverifiedNumbers: Schema.optionalKey(Schema.Array(Schema.String)),
});
export type ResearchReviewVerdict = typeof ResearchReviewVerdict.Type;

const verdict = Schema.Struct({ judgment: ResearchReviewJudgment, reason: text, proposal: text });
export const MasterModelOutput = Schema.Struct({
  observations: Schema.Array(record),
  interpretations: Schema.Array(record),
  counterarguments: Schema.Array(Schema.Struct({ ...record.fields, checkExperiment: text })),
  questions: Schema.Array(
    Schema.Struct({
      text,
      missingControl: Schema.optionalKey(text),
      evidenceIds: Schema.optionalKey(Schema.Array(id)),
    }),
  ),
  planDraft: Schema.optionalKey(
    Schema.Struct({
      question: text,
      baseline: Schema.optionalKey(text),
      candidate: Schema.optionalKey(text),
      controls: Schema.Array(text),
      criterion: text,
    }),
  ),
  userNoteComparison: Schema.optionalKey(text),
  verdict: Schema.optionalKey(verdict),
});
export type MasterModelOutput = typeof MasterModelOutput.Type;
export const MasterRoute = Schema.Struct({
  instanceId: ProviderInstanceId,
  model: id,
  label: text,
  destination: text,
});
export type MasterRoute = typeof MasterRoute.Type;
export const MasterRequest = Schema.Struct({
  route: MasterRoute,
  bundle: Schema.Struct({
    projectId: id,
    versionId: id,
    claim: Schema.Struct({ id, kind: id, quote: text, text }),
    evidence: Schema.Array(
      Schema.Struct({ id, file: text, locatorLabel: text, role: id, excerpt: text }),
    ).check(Schema.isMaxLength(100)),
    comparisons: Schema.Array(
      Schema.Struct({
        question: text,
        status: id,
        checks: Schema.Array(Schema.Struct({ key: id, a: text, b: text, state: id })).check(
          Schema.isMaxLength(64),
        ),
        mathSummary: Schema.optionalKey(text),
      }),
    ).check(Schema.isMaxLength(100)),
    openQuestions: Schema.Array(Schema.Struct({ id, body: text })).check(Schema.isMaxLength(100)),
    userHypothesis: Schema.optionalKey(text),
    history: Schema.optionalKey(
      Schema.Array(Schema.Struct({ role: Schema.Literals(["user", "assistant"]), text })).check(
        Schema.isMaxLength(6),
      ),
    ),
  }),
  confirmedBytes: Schema.Int.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(131072)),
});
export type MasterRequest = typeof MasterRequest.Type;

// Strict CLI schemas require every key. Empty strings represent unused proposal fields.
export const StrictMasterOutput = Schema.Struct({
  ...MasterModelOutput.fields,
  questions: Schema.Array(Schema.Struct({ ...record.fields, missingControl: text })),
  planDraft: Schema.Struct({
    question: text,
    baseline: text,
    candidate: text,
    controls: Schema.Array(text),
    criterion: text,
  }),
  userNoteComparison: text,
  verdict,
});
