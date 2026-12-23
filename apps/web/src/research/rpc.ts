import { createEnvironmentRpcCommand } from "@ntpo/client-runtime/state/runtime";
import { RESEARCH_WS_METHODS } from "@ntpo/contracts";

import { connectionAtomRuntime } from "../connection/runtime";
import type { ResearchMethod } from "./client";

const command = <const Tag extends (typeof RESEARCH_WS_METHODS)[keyof typeof RESEARCH_WS_METHODS]>(
  tag: Tag,
) => createEnvironmentRpcCommand(connectionAtomRuntime, { label: tag, tag });

export const researchRpc = {
  compassGet: command(RESEARCH_WS_METHODS.compassGet),
  compassUpdate: command(RESEARCH_WS_METHODS.compassUpdate),
  directionContextSet: command(RESEARCH_WS_METHODS.directionContextSet),
  directionContextPreview: command(RESEARCH_WS_METHODS.directionContextPreview),
  decisionLock: command(RESEARCH_WS_METHODS.decisionLock),
  decisionWithdraw: command(RESEARCH_WS_METHODS.decisionWithdraw),
  cardCreate: command(RESEARCH_WS_METHODS.cardCreate),
  cardFromAgentMessage: command(RESEARCH_WS_METHODS.cardFromAgentMessage),
  cardSelect: command(RESEARCH_WS_METHODS.cardSelect),
  inboxList: command(RESEARCH_WS_METHODS.inboxList),
  inboxSetState: command(RESEARCH_WS_METHODS.inboxSetState),
  evidenceLinkRun: command(RESEARCH_WS_METHODS.evidenceLinkRun),
  evidenceList: command(RESEARCH_WS_METHODS.evidenceList),
  threadContext: command(RESEARCH_WS_METHODS.threadContext),
  reportPublish: command(RESEARCH_WS_METHODS.reportPublish),
  reportList: command(RESEARCH_WS_METHODS.reportList),
  reportRead: command(RESEARCH_WS_METHODS.reportRead),
  memorySearch: command(RESEARCH_WS_METHODS.memorySearch),
  reportSearch: command(RESEARCH_WS_METHODS.reportSearch),
  reviewFeedbackPreview: command(RESEARCH_WS_METHODS.reviewFeedbackPreview),
  reviewFeedbackDispatch: command(RESEARCH_WS_METHODS.reviewFeedbackDispatch),
  reviewFeedbackHistory: command(RESEARCH_WS_METHODS.reviewFeedbackHistory),
  directionInjectionHistory: command(RESEARCH_WS_METHODS.directionInjectionHistory),
  approvalGateGet: command(RESEARCH_WS_METHODS.approvalGateGet),
  reviewGet: command(RESEARCH_WS_METHODS.reviewGet),
  reviewCommentAdd: command(RESEARCH_WS_METHODS.reviewCommentAdd),
  reviewCommentSetState: command(RESEARCH_WS_METHODS.reviewCommentSetState),
  reviewRoundStart: command(RESEARCH_WS_METHODS.reviewRoundStart),
  gateCheck: command(RESEARCH_WS_METHODS.gateCheck),
  gateOverrideRequest: command(RESEARCH_WS_METHODS.gateOverrideRequest),
  gateOverrideConfirm: command(RESEARCH_WS_METHODS.gateOverrideConfirm),
  studyConfigure: command(RESEARCH_WS_METHODS.studyConfigure),
  studyEntryAdd: command(RESEARCH_WS_METHODS.studyEntryAdd),
  masterModels: command(RESEARCH_WS_METHODS.masterModels),
  masterReview: command(RESEARCH_WS_METHODS.masterReview),
  masterFollowup: command(RESEARCH_WS_METHODS.masterFollowup),
  studyInterviewStep: command(RESEARCH_WS_METHODS.studyInterviewStep),
  studyStateGet: command(RESEARCH_WS_METHODS.studyStateGet),
  questionV2Answer: command(RESEARCH_WS_METHODS.questionV2Answer),
  studyPolicySet: command(RESEARCH_WS_METHODS.studyPolicySet),
  studyCoordinatorSet: command(RESEARCH_WS_METHODS.studyCoordinatorSet),
  studyRunCancel: command(RESEARCH_WS_METHODS.studyRunCancel),
  studyTick: command(RESEARCH_WS_METHODS.studyTick),
  studyTargetPreflight: command(RESEARCH_WS_METHODS.studyTargetPreflight),
  workspaceStateGet: command(RESEARCH_WS_METHODS.workspaceStateGet),
  workspaceStateSet: command(RESEARCH_WS_METHODS.workspaceStateSet),
} as const satisfies Record<ResearchMethod, unknown>;

export const RESEARCH_METHODS = Object.keys(researchRpc) as ReadonlyArray<ResearchMethod>;
