import * as Schema from "effect/Schema";
import { ProjectId } from "./baseSchemas.ts";
import { MasterRoute, ResearchReviewVerdict } from "./masterReview.ts";
import { ProviderInstanceId } from "./providerInstance.ts";
import type { ResearchReviewStart } from "./researchReviewSettings.ts";
import { StudyKey } from "./researchStudy.ts";

export const ResearchRunReviewFailure = Schema.Literals([
  "no_model",
  "model_failed",
  "too_large",
  "interrupted",
]);
export type ResearchRunReviewFailure = typeof ResearchRunReviewFailure.Type;

export const ResearchRunReview = Schema.Struct({
  reviewId: StudyKey,
  runId: StudyKey,
  trigger: Schema.Literals(["person", "auto"]),
  status: Schema.Literals(["running", "completed", "failed"]),
  reviewer: Schema.NullOr(Schema.Struct({ instanceId: ProviderInstanceId, model: Schema.String })),
  blind: Schema.Boolean,
  startedAt: Schema.Int,
  finishedAt: Schema.NullOr(Schema.Int),
  verdict: Schema.NullOr(ResearchReviewVerdict),
  concerns: Schema.Array(Schema.Struct({ text: Schema.String, check: Schema.String })),
  failure: Schema.NullOr(ResearchRunReviewFailure),
});
export type ResearchRunReview = typeof ResearchRunReview.Type;

export const ResearchStudyReviewStartInput = Schema.Struct({
  projectId: ProjectId,
  studyId: StudyKey,
  runId: StudyKey,
  route: MasterRoute,
  blind: Schema.Boolean,
});
export type ResearchStudyReviewStartInput = typeof ResearchStudyReviewStartInput.Type;

export const ResearchStudyAutoReviewSetInput = Schema.Struct({
  projectId: ProjectId,
  studyId: StudyKey,
  enabled: Schema.Boolean,
});
export type ResearchStudyAutoReviewSetInput = typeof ResearchStudyAutoReviewSetInput.Type;

/** Turning automatic review on must not send every old experiment to a paid model. */
export const RESEARCH_AUTO_REVIEW_WINDOW_MS = 10 * 60_000;

export const autoReviewApplies = (start: ResearchReviewStart, studyAutoReview: boolean) =>
  start === "auto" || (start === "per_study" && studyAutoReview);

/** The journal entry that records what a person decided about a review. */
export const reviewDecisionEntryId = (reviewId: string) => `decision_${reviewId}`;
