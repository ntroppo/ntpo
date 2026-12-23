import * as Schema from "effect/Schema";
import { ProjectId } from "./baseSchemas.ts";
import { MasterRoute } from "./masterReview.ts";

const shortText = Schema.String.check(Schema.isMaxLength(2048));
const bodyText = Schema.String.check(Schema.isMaxLength(8192));

export const StudyInterviewClarifiedItem = Schema.Struct({
  label: shortText,
  value: shortText,
});
export type StudyInterviewClarifiedItem = typeof StudyInterviewClarifiedItem.Type;

export const StudyInterviewOption = Schema.Struct({
  id: shortText,
  title: shortText,
  detail: shortText,
  recommended: Schema.Boolean,
});
export type StudyInterviewOption = typeof StudyInterviewOption.Type;

export const StudyInterviewQuestion = Schema.Struct({
  focus: shortText,
  prompt: shortText,
  reason: shortText,
  options: Schema.Array(StudyInterviewOption),
});
export type StudyInterviewQuestion = typeof StudyInterviewQuestion.Type;

export const StudyInterviewTurn = Schema.Struct({
  focus: shortText,
  question: shortText,
  answer: shortText,
});
export type StudyInterviewTurn = typeof StudyInterviewTurn.Type;

export const StudyInterviewRequest = Schema.Struct({
  route: Schema.optionalKey(MasterRoute),
  // Only the choice crosses the wire. The server resolves its option id from the selected model.
  effort: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(256))),
  projectId: Schema.optionalKey(ProjectId),
  topic: bodyText,
  locale: Schema.Literals(["ko", "en"]),
  history: Schema.Array(StudyInterviewTurn).check(Schema.isMaxLength(12)),
  finalize: Schema.optionalKey(Schema.Boolean),
});
export type StudyInterviewRequest = typeof StudyInterviewRequest.Type;

// Strict CLI schemas require every key. Empty strings / empty arrays represent unused fields.
export const StrictStudyInterviewOutput = Schema.Struct({
  status: Schema.Literals(["question", "ready"]),
  understood: shortText,
  refinedHypothesis: shortText,
  clarified: Schema.Array(StudyInterviewClarifiedItem),
  question: StudyInterviewQuestion,
  handoffPrompt: bodyText,
});
export type StudyInterviewOutput = typeof StrictStudyInterviewOutput.Type;
