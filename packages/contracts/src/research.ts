import * as Schema from "effect/Schema";

import {
  IsoDateTime,
  MessageId,
  NonNegativeInt,
  PositiveInt,
  ProjectId,
  RunId,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";
import { OrchestrationV2RunStatus } from "./orchestrationV2.ts";
import { ThreadResultOutcome } from "./threadResultEvidence.ts";

export const RESEARCH_MAX_OPTIONS = 3;
export const RESEARCH_MAX_CONSTRAINTS = 32;
export const RESEARCH_MAX_RULES = 16;
export const RESEARCH_DECISION_BLOCK_MAX_BYTES = 8 * 1024;
export const RESEARCH_DIRECTION_FORMAT = "ntpo-direction-v1";

const boundedText = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const boundedNonEmpty = (max: number) => TrimmedNonEmptyString.check(Schema.isMaxLength(max));
const ResearchIdText = boundedNonEmpty(128);

export const Sha256Hex = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/));
export type Sha256Hex = typeof Sha256Hex.Type;

export const ResearchEvidenceId = ResearchIdText.pipe(Schema.brand("ResearchEvidenceId"));
export type ResearchEvidenceId = typeof ResearchEvidenceId.Type;
export const ResearchCardId = ResearchIdText.pipe(Schema.brand("ResearchCardId"));
export type ResearchCardId = typeof ResearchCardId.Type;
export const ResearchDecisionId = ResearchIdText.pipe(Schema.brand("ResearchDecisionId"));
export type ResearchDecisionId = typeof ResearchDecisionId.Type;
export const ResearchReportId = ResearchIdText.pipe(Schema.brand("ResearchReportId"));
export type ResearchReportId = typeof ResearchReportId.Type;
export const ResearchOptionId = boundedNonEmpty(40);

export const ResearchEvidenceSource = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("thread_run"),
    threadId: ThreadId,
    runId: RunId,
    runStatus: OrchestrationV2RunStatus,
    outcome: Schema.NullOr(ThreadResultOutcome),
    reportedAt: Schema.NullOr(IsoDateTime),
    summary: Schema.NullOr(Schema.String),
    commits: Schema.Array(Schema.String),
    branch: Schema.NullOr(Schema.String),
  }),
  Schema.Struct({
    type: Schema.Literal("report_version"),
    reportId: ResearchReportId,
    version: PositiveInt,
    sha256: Sha256Hex,
  }),
]);
export type ResearchEvidenceSource = typeof ResearchEvidenceSource.Type;

export const ResearchObservedEvidence = Schema.Struct({
  kind: Schema.Literal("observed"),
  id: ResearchEvidenceId,
  projectId: ProjectId,
  threadId: Schema.NullOr(ThreadId),
  source: ResearchEvidenceSource,
  note: boundedText(2000),
  recordedAt: IsoDateTime,
});
export type ResearchObservedEvidence = typeof ResearchObservedEvidence.Type;

export const ResearchEvidenceRef = Schema.Union([
  Schema.Struct({ type: Schema.Literal("evidence"), evidenceId: ResearchEvidenceId }),
  Schema.Struct({ type: Schema.Literal("thread_run"), threadId: ThreadId, runId: RunId }),
  Schema.Struct({
    type: Schema.Literal("report_lines"),
    reportId: ResearchReportId,
    version: PositiveInt,
    lineStart: PositiveInt,
    lineEnd: PositiveInt,
  }),
]);
export type ResearchEvidenceRef = typeof ResearchEvidenceRef.Type;

export const ResearchDecisionOption = Schema.Struct({
  id: ResearchOptionId,
  label: boundedNonEmpty(120),
  rationale: boundedText(1000),
  cost: boundedText(120),
  recommended: Schema.Boolean,
  evidenceRef: Schema.NullOr(ResearchEvidenceRef),
});
export type ResearchDecisionOption = typeof ResearchDecisionOption.Type;

const optionSetProblem = (
  options: ReadonlyArray<{ readonly id: string; readonly recommended?: boolean }>,
) =>
  new Set(options.map((option) => option.id)).size !== options.length
    ? "Option ids must be unique."
    : options.filter((option) => option.recommended === true).length > 1
      ? "At most one option may be recommended."
      : undefined;

export const ResearchDecisionOptions = Schema.Array(ResearchDecisionOption).check(
  Schema.isMinLength(1),
  Schema.isMaxLength(RESEARCH_MAX_OPTIONS),
  Schema.makeFilter(optionSetProblem),
);

export const ResearchCardKind = Schema.Literals(["question", "proposal"]);
export type ResearchCardKind = typeof ResearchCardKind.Type;
export const ResearchCardStatus = Schema.Literals(["open", "locked"]);
export type ResearchCardStatus = typeof ResearchCardStatus.Type;
export const ResearchInboxState = Schema.Literals(["active", "hold", "read"]);
export type ResearchInboxState = typeof ResearchInboxState.Type;

const cardFields = {
  id: ResearchCardId,
  projectId: ProjectId,
  threadId: Schema.NullOr(ThreadId),
  kind: ResearchCardKind,
  question: boundedNonEmpty(500),
  options: ResearchDecisionOptions,
  status: ResearchCardStatus,
  inbox: ResearchInboxState,
  lockedDecisionId: Schema.NullOr(ResearchDecisionId),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
};

export const ResearchAgentProposal = Schema.Struct({
  ...cardFields,
  author: Schema.Literal("agent"),
  source: Schema.Struct({ threadId: ThreadId, messageId: MessageId, blockSha256: Sha256Hex }),
});
export type ResearchAgentProposal = typeof ResearchAgentProposal.Type;

export const ResearchUserCard = Schema.Struct({
  ...cardFields,
  author: Schema.Literal("user"),
});
export type ResearchUserCard = typeof ResearchUserCard.Type;

export const ResearchDecisionCard = Schema.Union([ResearchAgentProposal, ResearchUserCard]);
export type ResearchDecisionCard = typeof ResearchDecisionCard.Type;

export const ResearchApprovalChoice = Schema.Literals(["allow", "deny"]);
export type ResearchApprovalChoice = typeof ResearchApprovalChoice.Type;
export const RESEARCH_APPROVAL_KEYS = [
  { key: 1, choice: "allow" },
  { key: 2, choice: "deny" },
] as const satisfies ReadonlyArray<{ key: number; choice: ResearchApprovalChoice }>;
export const researchApprovalChoiceForKey = (key: number): ResearchApprovalChoice | null =>
  RESEARCH_APPROVAL_KEYS.find((entry) => entry.key === key)?.choice ?? null;

export const ResearchGlob = boundedNonEmpty(256);

export const ResearchLockRule = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("statement"),
    text: Schema.optionalKey(boundedNonEmpty(500)),
  }),
  Schema.Struct({
    kind: Schema.Literal("protected_path"),
    glob: ResearchGlob,
    forbid: Schema.Array(Schema.Literals(["write", "delete"])).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(2),
    ),
  }),
  Schema.Struct({
    kind: Schema.Literal("command_forbid"),
    contains: boundedNonEmpty(200),
  }),
  Schema.Struct({
    kind: Schema.Literal("parameter"),
    flag: TrimmedNonEmptyString.check(Schema.isPattern(/^--?[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/)),
    equals: boundedNonEmpty(200),
  }),
]);
export type ResearchLockRule = typeof ResearchLockRule.Type;

export const ResearchLockRules = Schema.Array(ResearchLockRule).check(
  Schema.isMaxLength(RESEARCH_MAX_RULES),
);

export const ResearchDecisionStatus = Schema.Literals(["locked", "withdrawn"]);
export type ResearchDecisionStatus = typeof ResearchDecisionStatus.Type;

export const ResearchLockedDecision = Schema.Struct({
  kind: Schema.Literal("user_decision"),
  id: ResearchDecisionId,
  projectId: ProjectId,
  cardId: Schema.NullOr(ResearchCardId),
  threadId: Schema.NullOr(ThreadId),
  question: boundedNonEmpty(500),
  choice: Schema.Struct({
    optionId: Schema.NullOr(ResearchOptionId),
    label: boundedNonEmpty(120),
    rationale: boundedText(1000),
    proposedBy: Schema.Literals(["agent", "user"]),
  }),
  rules: ResearchLockRules,
  status: ResearchDecisionStatus,
  lockedAt: IsoDateTime,
  withdrawnAt: Schema.NullOr(IsoDateTime),
});
export type ResearchLockedDecision = typeof ResearchLockedDecision.Type;

export const ResearchDirectionPayload = Schema.Struct({
  format: Schema.Literal(RESEARCH_DIRECTION_FORMAT),
  text: Schema.String,
  byteLength: NonNegativeInt,
  sha256: Sha256Hex,
});
export type ResearchDirectionPayload = typeof ResearchDirectionPayload.Type;

export const ResearchCompass = Schema.Struct({
  projectId: ProjectId,
  revision: NonNegativeInt,
  goal: boundedText(2000),
  constraints: Schema.Array(boundedNonEmpty(500)).check(
    Schema.isMaxLength(RESEARCH_MAX_CONSTRAINTS),
  ),
  lockedDecisions: Schema.Array(ResearchLockedDecision),
  directionContextEnabled: Schema.Boolean,
  updatedAt: Schema.NullOr(IsoDateTime),
});
export type ResearchCompass = typeof ResearchCompass.Type;

export const ResearchDirectionPreview = Schema.Struct({
  projectId: ProjectId,
  compassRevision: NonNegativeInt,
  enabled: Schema.Boolean,
  payload: ResearchDirectionPayload,
});
export type ResearchDirectionPreview = typeof ResearchDirectionPreview.Type;

export const ResearchDecisionBlockBody = Schema.Struct({
  version: Schema.Literal(1),
  kind: ResearchCardKind,
  question: boundedNonEmpty(500),
  options: Schema.Array(
    Schema.Struct({
      id: ResearchOptionId,
      label: boundedNonEmpty(120),
      rationale: Schema.optionalKey(boundedText(1000)),
      cost: Schema.optionalKey(boundedText(120)),
      recommended: Schema.optionalKey(Schema.Boolean),
      evidenceRef: Schema.optionalKey(ResearchEvidenceRef),
    }),
  ).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(RESEARCH_MAX_OPTIONS),
    Schema.makeFilter(optionSetProblem),
  ),
});
export type ResearchDecisionBlockBody = typeof ResearchDecisionBlockBody.Type;

export const ResearchDecisionBlockParse = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("decision"),
    body: ResearchDecisionBlockBody,
    blockText: Schema.String,
  }),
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
export type ResearchDecisionBlockParse = typeof ResearchDecisionBlockParse.Type;

export const ResearchErrorReason = Schema.Literals([
  "not_found",
  "invalid",
  "too_large",
  "revision_conflict",
  "state_conflict",
  "confirmation_required",
  "worker_failed",
  "storage",
]);
export type ResearchErrorReason = typeof ResearchErrorReason.Type;

export class ResearchError extends Schema.TaggedError<ResearchError>()("ResearchError", {
  reason: ResearchErrorReason,
  message: Schema.String,
}) {}
