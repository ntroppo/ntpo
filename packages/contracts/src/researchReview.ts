import { MasterRoute, ResearchReviewVerdict } from "./masterReview.ts";
import { StudyView } from "./researchStudy.ts";
import * as Schema from "effect/Schema";

import {
  IsoDateTime,
  MessageId,
  RunAttemptId,
  RuntimeRequestId,
  NonNegativeInt,
  PositiveInt,
  ProjectId,
  RunId,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";
import { ResearchReportId, Sha256Hex } from "./research.ts";

export const RESEARCH_REPORT_MAX_BYTES = 2 * 1024 * 1024;
export const RESEARCH_REVIEW_MAX_COMMENTS = 512;
export const RESEARCH_ANCHOR_TEXT_MAX_CHARS = 16_000;

export const ResearchCommentId = TrimmedNonEmptyString.check(Schema.isMaxLength(128)).pipe(
  Schema.brand("ResearchCommentId"),
);
export type ResearchCommentId = typeof ResearchCommentId.Type;

export const ResearchReportVersion = Schema.Struct({
  reportId: ResearchReportId,
  projectId: ProjectId,
  title: TrimmedNonEmptyString.check(Schema.isMaxLength(200)),
  version: PositiveInt,
  sha256: Sha256Hex,
  byteLength: NonNegativeInt,
  threadId: Schema.NullOr(ThreadId),
  runId: Schema.NullOr(RunId),
  createdAt: IsoDateTime,
});
export type ResearchReportVersion = typeof ResearchReportVersion.Type;

export const ResearchReportDocument = Schema.Struct({
  version: ResearchReportVersion,
  markdown: Schema.String,
  study: Schema.optionalKey(StudyView),
  studyAvailable: Schema.optionalKey(Schema.Literal(true)),
});
export type ResearchReportDocument = typeof ResearchReportDocument.Type;

export const ResearchIndependentReviewInput = Schema.Struct({
  reportId: ResearchReportId,
  version: Schema.optionalKey(PositiveInt),
  route: MasterRoute,
  blind: Schema.optionalKey(Schema.Boolean),
  recordComment: Schema.optionalKey(Schema.Boolean),
});
export type ResearchIndependentReviewInput = typeof ResearchIndependentReviewInput.Type;

export const ResearchIndependentReviewPoint = Schema.Struct({
  text: Schema.String,
  evidenceIds: Schema.Array(Schema.String),
  unverifiedNumbers: Schema.optionalKey(Schema.Array(Schema.String)),
});
export type ResearchIndependentReviewPoint = typeof ResearchIndependentReviewPoint.Type;

export const ResearchIndependentReviewResult = Schema.Struct({
  reportId: ResearchReportId,
  version: PositiveInt,
  blind: Schema.Boolean,
  provider: Schema.String,
  model: Schema.String,
  canAutoApprove: Schema.Literal(false),
  observations: Schema.Array(ResearchIndependentReviewPoint),
  interpretations: Schema.Array(ResearchIndependentReviewPoint),
  counterarguments: Schema.Array(
    Schema.Struct({
      ...ResearchIndependentReviewPoint.fields,
      checkExperiment: Schema.String,
    }),
  ),
  questions: Schema.Array(
    Schema.Struct({
      ...ResearchIndependentReviewPoint.fields,
      missingControl: Schema.optionalKey(Schema.String),
    }),
  ),
  droppedCitations: Schema.Array(Schema.String),
  unverifiedNumberCount: NonNegativeInt,
  verdict: Schema.optionalKey(ResearchReviewVerdict),
  summaryComment: Schema.String,
  commentRecorded: Schema.Boolean,
});
export type ResearchIndependentReviewResult = typeof ResearchIndependentReviewResult.Type;

export const ResearchCommentAnchor = Schema.Struct({
  version: PositiveInt,
  lineStart: PositiveInt,
  lineEnd: PositiveInt,
  text: Schema.String.check(Schema.isMaxLength(RESEARCH_ANCHOR_TEXT_MAX_CHARS)),
  quote: Schema.NullOr(Schema.String.check(Schema.isMaxLength(2000))),
});
export type ResearchCommentAnchor = typeof ResearchCommentAnchor.Type;

export const ResearchPlacementStatus = Schema.Literals(["resolved", "edited", "drifted"]);
export type ResearchPlacementStatus = typeof ResearchPlacementStatus.Type;

export const ResearchCommentPlacement = Schema.Union([
  Schema.Struct({
    status: Schema.Literal("resolved"),
    reason: Schema.Literals(["created", "in_place", "relocated"]),
    round: PositiveInt,
    version: PositiveInt,
    lineStart: PositiveInt,
    lineEnd: PositiveInt,
    start: NonNegativeInt,
    end: NonNegativeInt,
  }),
  Schema.Struct({
    status: Schema.Literal("edited"),
    reason: Schema.Literal("similar"),
    round: PositiveInt,
    version: PositiveInt,
    lineStart: PositiveInt,
    lineEnd: PositiveInt,
    start: NonNegativeInt,
    end: NonNegativeInt,
  }),
  Schema.Struct({
    status: Schema.Literal("drifted"),
    reason: Schema.Literals(["not_found", "quote_missing", "limit_exceeded"]),
    round: PositiveInt,
    version: PositiveInt,
    predicted: Schema.NullOr(Schema.Struct({ lineStart: PositiveInt, lineEnd: PositiveInt })),
  }),
]);
export type ResearchCommentPlacement = typeof ResearchCommentPlacement.Type;

export const ResearchCommentState = Schema.Literals(["open", "resolved"]);
export type ResearchCommentState = typeof ResearchCommentState.Type;

export const ResearchReviewComment = Schema.Struct({
  id: ResearchCommentId,
  reportId: ResearchReportId,
  roundOpened: PositiveInt,
  body: TrimmedNonEmptyString.check(Schema.isMaxLength(4000)),
  state: ResearchCommentState,
  anchor: ResearchCommentAnchor,
  placement: ResearchCommentPlacement,
  carriedForward: Schema.Boolean,
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type ResearchReviewComment = typeof ResearchReviewComment.Type;

export const ResearchReviewRound = Schema.Struct({
  round: PositiveInt,
  label: Schema.String.check(Schema.isPattern(/^R[1-9][0-9]*$/)),
  version: PositiveInt,
  state: Schema.Literals(["open", "closed"]),
  openedAt: IsoDateTime,
  closedAt: Schema.NullOr(IsoDateTime),
});
export type ResearchReviewRound = typeof ResearchReviewRound.Type;

export const ResearchReview = Schema.Struct({
  reportId: ResearchReportId,
  projectId: ProjectId,
  latestVersion: PositiveInt,
  currentRound: PositiveInt,
  rounds: Schema.Array(ResearchReviewRound),
  comments: Schema.Array(ResearchReviewComment),
});
export type ResearchReview = typeof ResearchReview.Type;

export const researchRoundLabel = (round: number) => `R${round}`;

export const ResearchFeedbackTarget = Schema.Struct({
  projectId: ProjectId,
  reportId: ResearchReportId,
});
export const ResearchFeedbackPreview = Schema.Struct({
  ...ResearchFeedbackTarget.fields,
  threadId: ThreadId,
  round: PositiveInt,
  version: PositiveInt,
  sha256: Sha256Hex,
  markdown: Schema.String,
  expectedDirectionSha256: Schema.NullOr(Sha256Hex),
  byteLength: NonNegativeInt,
  commentIds: Schema.Array(ResearchCommentId),
});
export type ResearchFeedbackPreview = typeof ResearchFeedbackPreview.Type;
export const ResearchFeedbackDispatchInput = Schema.Struct({
  ...ResearchFeedbackTarget.fields,
  threadId: ThreadId,
  round: PositiveInt,
  version: PositiveInt,
  sha256: Sha256Hex,
  expectedDirectionSha256: Schema.optionalKey(Schema.NullOr(Sha256Hex)),
  requestId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
});
export const ResearchFeedbackDispatch = Schema.Struct({
  ...ResearchFeedbackPreview.fields,
  requestId: TrimmedNonEmptyString,
  messageId: MessageId,
  runId: Schema.NullOr(RunId),
  dispatchedAt: IsoDateTime,
  outcome: Schema.Literals(["unknown", "dispatched", "not_submitted"]),
});
export type ResearchFeedbackDispatch = typeof ResearchFeedbackDispatch.Type;
export const ResearchFeedbackHistoryInput = Schema.Struct({
  ...ResearchFeedbackTarget.fields,
  after: Schema.optionalKey(MessageId),
  limit: Schema.optionalKey(PositiveInt.check(Schema.isLessThanOrEqualTo(100))),
});
export const ResearchFeedbackProvenance = Schema.Struct({
  ...ResearchFeedbackDispatch.fields,
  latestVersion: PositiveInt,
  currentRound: PositiveInt,
  answerVersion: Schema.NullOr(PositiveInt),
});
export const ResearchDirectionHistoryInput = Schema.Struct({
  projectId: ProjectId,
  threadId: ThreadId,
  runId: RunId,
});
export const ResearchDirectionInjection = Schema.Struct({
  ...ResearchDirectionHistoryInput.fields,
  messageId: MessageId,
  attemptId: RunAttemptId,
  compassRevision: NonNegativeInt,
  sha256: Sha256Hex,
  byteLength: NonNegativeInt,
  payload: Schema.String,
  injectedAt: IsoDateTime,
});
export const ResearchApprovalGateInput = Schema.Struct({
  projectId: ProjectId,
  threadId: ThreadId,
  requestId: RuntimeRequestId,
});
