import { MasterRoute, MasterRequest, MasterModelOutput } from "./masterReview.ts";
import { StrictStudyInterviewOutput, StudyInterviewRequest } from "./studyInterview.ts";
import {
  ExperimentLogImportInput,
  ExperimentLogImportResult,
  ExperimentLogListInput,
  ExperimentLogListResult,
  ExperimentLogPutInput,
  ExperimentLogPutResult,
  ExperimentLogSetDeletedInput,
  ExperimentLogSetDeletedResult,
  ExperimentLogSettingsSetInput,
  ExperimentLogSettingsSetResult,
} from "./researchExperimentLog.ts";
import {
  ResearchStudyAutoReviewSetInput,
  ResearchStudyReviewStartInput,
} from "./researchRunReview.ts";
import { StudyRead, StudyKey } from "./researchStudy.ts";
import {
  ResearchQuestionV2AnswerInput,
  ResearchQuestionV2AnswerResult,
  ResearchStudyCoordinatorSetInput,
  ResearchStudyPolicySetInput,
  ResearchStudyRun,
  ResearchStudyRunCancelInput,
  ResearchStudySetupInput,
  ResearchStudyState,
  ResearchStudyEntryInput,
  ResearchStudyTargetPreflightInput,
  ResearchStudyTargetPreflightResult,
  ResearchStudyTickInput,
} from "./researchStudyFlow.ts";
import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";
import * as RpcGroup from "effect/rpc/RpcGroup";

import { EnvironmentAuthorizationError } from "./auth.ts";
import {
  MessageId,
  NonNegativeInt,
  PositiveInt,
  ProjectId,
  RunId,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";
import {
  RESEARCH_MAX_CONSTRAINTS,
  ResearchAgentProposal,
  ResearchCardId,
  ResearchCardKind,
  ResearchCompass,
  ResearchDecisionCard,
  ResearchDecisionId,
  ResearchDecisionOptions,
  ResearchDirectionPayload,
  ResearchDirectionPreview,
  ResearchError,
  ResearchInboxState,
  ResearchLockRules,
  ResearchLockedDecision,
  ResearchObservedEvidence,
  ResearchOptionId,
  ResearchReportId,
} from "./research.ts";
import { ResearchGateCheck, ResearchGateCheckId, ResearchGateSubject } from "./researchGate.ts";
import {
  ResearchFeedbackHistoryInput,
  ResearchFeedbackProvenance,
  ResearchFeedbackTarget,
  ResearchFeedbackDispatchInput,
  ResearchDirectionHistoryInput,
  ResearchApprovalGateInput,
  ResearchDirectionInjection,
  ResearchFeedbackPreview,
  ResearchFeedbackDispatch,
  ResearchCommentId,
  ResearchCommentState,
  ResearchReportDocument,
  ResearchReportVersion,
  ResearchReview,
  ResearchIndependentReviewInput,
  ResearchIndependentReviewResult,
} from "./researchReview.ts";

export const EXPERIMENT_LOG_WS_METHODS = {
  researchExperimentLogList: "research.experimentLogList",
  researchExperimentLogPut: "research.experimentLogPut",
  researchExperimentLogSetDeleted: "research.experimentLogSetDeleted",
  researchExperimentLogSettingsSet: "research.experimentLogSettingsSet",
  researchExperimentLogImport: "research.experimentLogImport",
} as const;

export const RESEARCH_WS_METHODS = {
  compassGet: "research.compassGet",
  compassUpdate: "research.compassUpdate",
  directionContextSet: "research.directionContextSet",
  directionContextPreview: "research.directionContextPreview",
  decisionLock: "research.decisionLock",
  decisionWithdraw: "research.decisionWithdraw",
  cardCreate: "research.cardCreate",
  cardFromAgentMessage: "research.cardFromAgentMessage",
  cardSelect: "research.cardSelect",
  inboxList: "research.inboxList",
  inboxSetState: "research.inboxSetState",
  evidenceLinkRun: "research.evidenceLinkRun",
  evidenceList: "research.evidenceList",
  threadContext: "research.threadContext",
  reportPublish: "research.reportPublish",
  reportList: "research.reportList",
  reportRead: "research.reportRead",
  memorySearch: "research.memorySearch",
  reportSearch: "research.reportSearch",
  reviewFeedbackPreview: "research.reviewFeedbackPreview",
  reviewFeedbackDispatch: "research.reviewFeedbackDispatch",
  reviewFeedbackHistory: "research.reviewFeedbackHistory",
  directionInjectionHistory: "research.directionInjectionHistory",
  approvalGateGet: "research.approvalGateGet",
  reviewGet: "research.reviewGet",
  reviewCommentAdd: "research.reviewCommentAdd",
  reviewCommentSetState: "research.reviewCommentSetState",
  reviewRoundStart: "research.reviewRoundStart",
  gateCheck: "research.gateCheck",
  gateOverrideRequest: "research.gateOverrideRequest",
  gateOverrideConfirm: "research.gateOverrideConfirm",
  studyConfigure: "research.studyConfigure",
  masterModels: "research.masterModels",
  masterReview: "research.masterReview",
  independentReviewRun: "research.independentReviewRun",
  masterFollowup: "research.masterFollowup",
  studyInterviewStep: "research.studyInterviewStep",
  studyStateGet: "research.studyStateGet",
  studyEntryAdd: "research.studyEntryAdd",
  studyReviewStart: "research.studyReviewStart",
  studyAutoReviewSet: "research.studyAutoReviewSet",
  questionV2Answer: "research.questionV2Answer",
  studyPolicySet: "research.studyPolicySet",
  studyCoordinatorSet: "research.studyCoordinatorSet",
  studyRunCancel: "research.studyRunCancel",
  studyTick: "research.studyTick",
  studyTargetPreflight: "research.studyTargetPreflight",
  workspaceStateGet: "research.workspaceStateGet",
  workspaceStateSet: "research.workspaceStateSet",
} as const;

export const ResearchProjectInput = Schema.Struct({ projectId: ProjectId });
export type ResearchProjectInput = typeof ResearchProjectInput.Type;

export const ResearchCompassUpdateInput = Schema.Struct({
  projectId: ProjectId,
  expectedRevision: NonNegativeInt,
  goal: Schema.String.check(Schema.isMaxLength(2000)),
  constraints: Schema.Array(TrimmedNonEmptyString.check(Schema.isMaxLength(500))).check(
    Schema.isMaxLength(RESEARCH_MAX_CONSTRAINTS),
  ),
});
export type ResearchCompassUpdateInput = typeof ResearchCompassUpdateInput.Type;

export const ResearchDirectionContextSetInput = Schema.Struct({
  projectId: ProjectId,
  expectedRevision: NonNegativeInt,
  enabled: Schema.Boolean,
});
export type ResearchDirectionContextSetInput = typeof ResearchDirectionContextSetInput.Type;

export const ResearchDecisionLockInput = Schema.Struct({
  projectId: ProjectId,
  threadId: Schema.optionalKey(ThreadId),
  question: TrimmedNonEmptyString.check(Schema.isMaxLength(500)),
  label: TrimmedNonEmptyString.check(Schema.isMaxLength(120)),
  rationale: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(1000))),
  rules: Schema.optionalKey(ResearchLockRules),
});
export type ResearchDecisionLockInput = typeof ResearchDecisionLockInput.Type;

export const ResearchDecisionWithdrawInput = Schema.Struct({
  decisionId: ResearchDecisionId,
  confirm: Schema.Literal(true),
});
export type ResearchDecisionWithdrawInput = typeof ResearchDecisionWithdrawInput.Type;

export const ResearchCardCreateInput = Schema.Struct({
  projectId: ProjectId,
  threadId: Schema.optionalKey(ThreadId),
  kind: ResearchCardKind,
  question: TrimmedNonEmptyString.check(Schema.isMaxLength(500)),
  options: ResearchDecisionOptions,
});
export type ResearchCardCreateInput = typeof ResearchCardCreateInput.Type;

export const ResearchCardFromAgentMessageInput = Schema.Struct({
  threadId: ThreadId,
  messageId: MessageId,
});
export type ResearchCardFromAgentMessageInput = typeof ResearchCardFromAgentMessageInput.Type;

export const ResearchCardFromAgentMessageResult = Schema.Union([
  Schema.Struct({ type: Schema.Literal("card"), card: ResearchAgentProposal }),
  Schema.Struct({
    type: Schema.Literal("plain_text"),
    text: Schema.String,
    reason: Schema.Literals([
      "no_block",
      "multiple_blocks",
      "too_large",
      "invalid_json",
      "invalid",
    ]),
  }),
]);
export type ResearchCardFromAgentMessageResult = typeof ResearchCardFromAgentMessageResult.Type;

export const ResearchCardSelectInput = Schema.Struct({
  cardId: ResearchCardId,
  optionId: ResearchOptionId,
  rules: Schema.optionalKey(ResearchLockRules),
});
export type ResearchCardSelectInput = typeof ResearchCardSelectInput.Type;

export const ResearchCardSelectResult = Schema.Struct({
  card: ResearchDecisionCard,
  decision: ResearchLockedDecision,
});
export type ResearchCardSelectResult = typeof ResearchCardSelectResult.Type;

export const ResearchInboxListInput = Schema.Struct({
  projectId: ProjectId,
  states: Schema.optionalKey(Schema.Array(ResearchInboxState).check(Schema.isMinLength(1))),
});
export type ResearchInboxListInput = typeof ResearchInboxListInput.Type;

export const ResearchInboxListResult = Schema.Struct({
  cards: Schema.Array(ResearchDecisionCard),
});
export type ResearchInboxListResult = typeof ResearchInboxListResult.Type;

export const ResearchInboxSetStateInput = Schema.Struct({
  cardId: ResearchCardId,
  state: ResearchInboxState,
});
export type ResearchInboxSetStateInput = typeof ResearchInboxSetStateInput.Type;

export const ResearchEvidenceLinkRunInput = Schema.Struct({
  projectId: ProjectId,
  threadId: ThreadId,
  runId: Schema.optionalKey(RunId),
  note: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(2000))),
});
export type ResearchEvidenceLinkRunInput = typeof ResearchEvidenceLinkRunInput.Type;

export const ResearchEvidenceListInput = Schema.Struct({
  projectId: ProjectId,
  threadId: Schema.optionalKey(ThreadId),
});
export type ResearchEvidenceListInput = typeof ResearchEvidenceListInput.Type;

export const ResearchEvidenceListResult = Schema.Struct({
  evidence: Schema.Array(ResearchObservedEvidence),
});
export type ResearchEvidenceListResult = typeof ResearchEvidenceListResult.Type;

export const ResearchThreadContextInput = Schema.Struct({ threadId: ThreadId });
export type ResearchThreadContextInput = typeof ResearchThreadContextInput.Type;

export const ResearchThreadContext = Schema.Struct({
  threadId: ThreadId,
  projectId: ProjectId,
  compassRevision: NonNegativeInt,
  directionContext: Schema.Struct({
    enabled: Schema.Boolean,
    payload: Schema.NullOr(ResearchDirectionPayload),
  }),
  lockedDecisions: Schema.Array(ResearchLockedDecision),
  cards: Schema.Array(ResearchDecisionCard),
  evidence: Schema.Array(ResearchObservedEvidence),
});
export type ResearchThreadContext = typeof ResearchThreadContext.Type;

export const ResearchReportPublishInput = Schema.Struct({
  projectId: ProjectId,
  reportId: Schema.optionalKey(ResearchReportId),
  title: TrimmedNonEmptyString.check(Schema.isMaxLength(200)),
  markdown: Schema.String,
  threadId: Schema.optionalKey(ThreadId),
  runId: Schema.optionalKey(RunId),
});
export type ResearchReportPublishInput = typeof ResearchReportPublishInput.Type;

export const ResearchReportListResult = Schema.Struct({
  reports: Schema.Array(ResearchReportVersion),
});
export type ResearchReportListResult = typeof ResearchReportListResult.Type;

export const ResearchReportReadInput = Schema.Struct({
  study: Schema.optionalKey(StudyRead),
  reportId: ResearchReportId,
  version: Schema.optionalKey(PositiveInt),
});
export type ResearchReportReadInput = typeof ResearchReportReadInput.Type;

export const ResearchMemorySearchInput = Schema.Struct({
  query: TrimmedNonEmptyString.check(Schema.isMaxLength(500)),
  limit: Schema.optionalKey(PositiveInt),
  factsOnly: Schema.optionalKey(Schema.Boolean),
});
export type ResearchMemorySearchInput = typeof ResearchMemorySearchInput.Type;

export const ResearchMemoryHit = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals(["result", "decision", "report"]),
  text: Schema.String,
  projectId: ProjectId,
  projectTitle: Schema.String,
  threadId: Schema.NullOr(ThreadId),
  studyId: Schema.NullOr(Schema.String),
  reportId: Schema.NullOr(Schema.String),
  version: Schema.NullOr(PositiveInt),
  runId: Schema.NullOr(Schema.String),
  recordedAt: Schema.String,
  store: Schema.Literals(["research", "archive"]),
  visibility: Schema.Literal("personal"),
  rules: Schema.optionalKey(ResearchLockRules),
});
export type ResearchMemoryHit = typeof ResearchMemoryHit.Type;
export const ResearchMemorySearchResult = Schema.Struct({
  hits: Schema.Array(ResearchMemoryHit),
  localOnly: Schema.Literal(true),
});
export type ResearchMemorySearchResult = typeof ResearchMemorySearchResult.Type;

export const ResearchReportSearchInput = Schema.Struct({
  projectId: ProjectId,
  reportId: ResearchReportId,
  query: TrimmedNonEmptyString.check(Schema.isMaxLength(160)),
  limit: Schema.optionalKey(PositiveInt),
});
export type ResearchReportSearchInput = typeof ResearchReportSearchInput.Type;

export const ResearchReportSearchHit = Schema.Struct({
  round: PositiveInt,
  version: PositiveInt,
  digest: Schema.String,
  line: PositiveInt,
  section: Schema.Boolean,
  excerpt: Schema.String,
});
export type ResearchReportSearchHit = typeof ResearchReportSearchHit.Type;

export const ResearchReportSearchResult = Schema.Struct({
  hits: Schema.Array(ResearchReportSearchHit),
  truncated: Schema.Boolean,
});
export type ResearchReportSearchResult = typeof ResearchReportSearchResult.Type;

export const ResearchReviewGetInput = Schema.Struct({ reportId: ResearchReportId });
export type ResearchReviewGetInput = typeof ResearchReviewGetInput.Type;

export const ResearchReviewCommentAddInput = Schema.Struct({
  reportId: ResearchReportId,
  expectedRound: PositiveInt,
  lineStart: PositiveInt,
  lineEnd: PositiveInt,
  quote: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(2000))),
  body: TrimmedNonEmptyString.check(Schema.isMaxLength(4000)),
});
export type ResearchReviewCommentAddInput = typeof ResearchReviewCommentAddInput.Type;

export const ResearchReviewCommentSetStateInput = Schema.Struct({
  commentId: ResearchCommentId,
  state: ResearchCommentState,
});
export type ResearchReviewCommentSetStateInput = typeof ResearchReviewCommentSetStateInput.Type;

export const ResearchReviewRoundStartInput = Schema.Struct({
  reportId: ResearchReportId,
  expectedRound: PositiveInt,
});
export type ResearchReviewRoundStartInput = typeof ResearchReviewRoundStartInput.Type;

export const ResearchGateCheckInput = Schema.Struct({
  projectId: ProjectId,
  threadId: Schema.optionalKey(ThreadId),
  subject: ResearchGateSubject,
});
export type ResearchGateCheckInput = typeof ResearchGateCheckInput.Type;

export const ResearchGateOverrideRequestInput = Schema.Struct({
  checkId: ResearchGateCheckId,
  approval: Schema.optionalKey(ResearchApprovalGateInput),
});
export type ResearchGateOverrideRequestInput = typeof ResearchGateOverrideRequestInput.Type;

export const ResearchGateOverrideConfirmInput = Schema.Struct({
  approval: Schema.optionalKey(ResearchApprovalGateInput),
  checkId: ResearchGateCheckId,
  confirmationId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  reason: TrimmedNonEmptyString.check(Schema.isMaxLength(2000)),
});
export type ResearchGateOverrideConfirmInput = typeof ResearchGateOverrideConfirmInput.Type;

const error = Schema.Union([ResearchError, EnvironmentAuthorizationError]);
const method = <Tag extends string, Payload extends Schema.Top, Success extends Schema.Top>(
  tag: Tag,
  payload: Payload,
  success: Success,
) => Rpc.make(tag, { payload, success, error });

export const ResearchWorkspaceStateKind = Schema.Literals([
  "setup_draft",
  "study_team",
  "study_stages",
  "project_shortcuts",
]);
export type ResearchWorkspaceStateKind = typeof ResearchWorkspaceStateKind.Type;

export const ResearchWorkspaceStateGetInput = Schema.Struct({
  projectId: ProjectId,
  kind: ResearchWorkspaceStateKind,
  scopeKey: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(256))),
});
export type ResearchWorkspaceStateGetInput = typeof ResearchWorkspaceStateGetInput.Type;

export const ResearchWorkspaceStateSetInput = Schema.Struct({
  projectId: ProjectId,
  kind: ResearchWorkspaceStateKind,
  scopeKey: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(256))),
  payloadJson: Schema.NullOr(Schema.String.check(Schema.isMaxLength(65536))),
});
export type ResearchWorkspaceStateSetInput = typeof ResearchWorkspaceStateSetInput.Type;

export const ResearchWorkspaceStateResult = Schema.Struct({
  payloadJson: Schema.NullOr(Schema.String),
  updatedAt: Schema.NullOr(Schema.Int),
});
export type ResearchWorkspaceStateResult = typeof ResearchWorkspaceStateResult.Type;

export const ExperimentLogRpcs = RpcGroup.make(
  method(
    EXPERIMENT_LOG_WS_METHODS.researchExperimentLogList,
    ExperimentLogListInput,
    ExperimentLogListResult,
  ),
  method(
    EXPERIMENT_LOG_WS_METHODS.researchExperimentLogPut,
    ExperimentLogPutInput,
    ExperimentLogPutResult,
  ),
  method(
    EXPERIMENT_LOG_WS_METHODS.researchExperimentLogSetDeleted,
    ExperimentLogSetDeletedInput,
    ExperimentLogSetDeletedResult,
  ),
  method(
    EXPERIMENT_LOG_WS_METHODS.researchExperimentLogSettingsSet,
    ExperimentLogSettingsSetInput,
    ExperimentLogSettingsSetResult,
  ),
  method(
    EXPERIMENT_LOG_WS_METHODS.researchExperimentLogImport,
    ExperimentLogImportInput,
    ExperimentLogImportResult,
  ),
);

export const ResearchRpcs = RpcGroup.make(
  method(RESEARCH_WS_METHODS.compassGet, ResearchProjectInput, ResearchCompass),
  method(RESEARCH_WS_METHODS.compassUpdate, ResearchCompassUpdateInput, ResearchCompass),
  method(
    RESEARCH_WS_METHODS.directionContextSet,
    ResearchDirectionContextSetInput,
    ResearchCompass,
  ),
  method(
    RESEARCH_WS_METHODS.directionContextPreview,
    ResearchProjectInput,
    ResearchDirectionPreview,
  ),
  method(RESEARCH_WS_METHODS.decisionLock, ResearchDecisionLockInput, ResearchLockedDecision),
  method(
    RESEARCH_WS_METHODS.decisionWithdraw,
    ResearchDecisionWithdrawInput,
    ResearchLockedDecision,
  ),
  method(RESEARCH_WS_METHODS.cardCreate, ResearchCardCreateInput, ResearchDecisionCard),
  method(
    RESEARCH_WS_METHODS.cardFromAgentMessage,
    ResearchCardFromAgentMessageInput,
    ResearchCardFromAgentMessageResult,
  ),
  method(RESEARCH_WS_METHODS.cardSelect, ResearchCardSelectInput, ResearchCardSelectResult),
  method(RESEARCH_WS_METHODS.inboxList, ResearchInboxListInput, ResearchInboxListResult),
  method(RESEARCH_WS_METHODS.inboxSetState, ResearchInboxSetStateInput, ResearchDecisionCard),
  method(
    RESEARCH_WS_METHODS.evidenceLinkRun,
    ResearchEvidenceLinkRunInput,
    ResearchObservedEvidence,
  ),
  method(RESEARCH_WS_METHODS.evidenceList, ResearchEvidenceListInput, ResearchEvidenceListResult),
  method(RESEARCH_WS_METHODS.threadContext, ResearchThreadContextInput, ResearchThreadContext),
  method(RESEARCH_WS_METHODS.reportPublish, ResearchReportPublishInput, ResearchReportVersion),
  method(RESEARCH_WS_METHODS.reportList, ResearchProjectInput, ResearchReportListResult),
  method(RESEARCH_WS_METHODS.reportRead, ResearchReportReadInput, ResearchReportDocument),
  method(RESEARCH_WS_METHODS.memorySearch, ResearchMemorySearchInput, ResearchMemorySearchResult),
  method(RESEARCH_WS_METHODS.reportSearch, ResearchReportSearchInput, ResearchReportSearchResult),
  method(
    RESEARCH_WS_METHODS.reviewFeedbackPreview,
    ResearchFeedbackTarget,
    ResearchFeedbackPreview,
  ),
  method(
    RESEARCH_WS_METHODS.reviewFeedbackDispatch,
    ResearchFeedbackDispatchInput,
    ResearchFeedbackDispatch,
  ),
  method(
    RESEARCH_WS_METHODS.reviewFeedbackHistory,
    ResearchFeedbackHistoryInput,
    Schema.Array(ResearchFeedbackProvenance),
  ),
  method(
    RESEARCH_WS_METHODS.directionInjectionHistory,
    ResearchDirectionHistoryInput,
    Schema.Array(ResearchDirectionInjection),
  ),
  method(
    RESEARCH_WS_METHODS.approvalGateGet,
    ResearchApprovalGateInput,
    Schema.NullOr(ResearchGateCheck),
  ),
  method(RESEARCH_WS_METHODS.reviewGet, ResearchReviewGetInput, ResearchReview),
  method(RESEARCH_WS_METHODS.reviewCommentAdd, ResearchReviewCommentAddInput, ResearchReview),
  method(
    RESEARCH_WS_METHODS.reviewCommentSetState,
    ResearchReviewCommentSetStateInput,
    ResearchReview,
  ),
  method(RESEARCH_WS_METHODS.reviewRoundStart, ResearchReviewRoundStartInput, ResearchReview),
  method(RESEARCH_WS_METHODS.gateCheck, ResearchGateCheckInput, ResearchGateCheck),
  method(
    RESEARCH_WS_METHODS.gateOverrideRequest,
    ResearchGateOverrideRequestInput,
    ResearchGateCheck,
  ),
  method(
    RESEARCH_WS_METHODS.gateOverrideConfirm,
    ResearchGateOverrideConfirmInput,
    ResearchGateCheck,
  ),
  method(RESEARCH_WS_METHODS.masterModels, Schema.Struct({}), Schema.Array(MasterRoute)),
  method(RESEARCH_WS_METHODS.masterReview, MasterRequest, MasterModelOutput),
  method(
    RESEARCH_WS_METHODS.independentReviewRun,
    ResearchIndependentReviewInput,
    ResearchIndependentReviewResult,
  ),
  method(RESEARCH_WS_METHODS.masterFollowup, MasterRequest, MasterModelOutput),
  method(RESEARCH_WS_METHODS.studyInterviewStep, StudyInterviewRequest, StrictStudyInterviewOutput),
  method(RESEARCH_WS_METHODS.studyConfigure, ResearchStudySetupInput, ResearchStudyState),
  method(
    RESEARCH_WS_METHODS.studyStateGet,
    Schema.Struct({ projectId: ProjectId, studyId: Schema.optionalKey(StudyKey) }),
    ResearchStudyState,
  ),
  method(RESEARCH_WS_METHODS.studyEntryAdd, ResearchStudyEntryInput, ResearchStudyState),
  method(RESEARCH_WS_METHODS.studyReviewStart, ResearchStudyReviewStartInput, ResearchStudyState),
  method(
    RESEARCH_WS_METHODS.studyAutoReviewSet,
    ResearchStudyAutoReviewSetInput,
    ResearchStudyState,
  ),
  method(
    RESEARCH_WS_METHODS.questionV2Answer,
    ResearchQuestionV2AnswerInput,
    ResearchQuestionV2AnswerResult,
  ),
  method(RESEARCH_WS_METHODS.studyPolicySet, ResearchStudyPolicySetInput, ResearchStudyState),
  method(
    RESEARCH_WS_METHODS.studyCoordinatorSet,
    ResearchStudyCoordinatorSetInput,
    ResearchStudyState,
  ),
  method(RESEARCH_WS_METHODS.studyRunCancel, ResearchStudyRunCancelInput, ResearchStudyRun),
  method(RESEARCH_WS_METHODS.studyTick, ResearchStudyTickInput, ResearchStudyState),
  method(
    RESEARCH_WS_METHODS.studyTargetPreflight,
    ResearchStudyTargetPreflightInput,
    ResearchStudyTargetPreflightResult,
  ),
  method(
    RESEARCH_WS_METHODS.workspaceStateGet,
    ResearchWorkspaceStateGetInput,
    ResearchWorkspaceStateResult,
  ),
  method(
    RESEARCH_WS_METHODS.workspaceStateSet,
    ResearchWorkspaceStateSetInput,
    ResearchWorkspaceStateResult,
  ),
);
