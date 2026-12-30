import * as Schema from "effect/Schema";
import {
  NonNegativeInt,
  PositiveInt,
  ProjectId,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";
import { ResearchEvidenceRef, ResearchOptionId, ResearchReportId, Sha256Hex } from "./research.ts";
import { ResearchRunReview } from "./researchRunReview.ts";
import { StudyKey } from "./researchStudy.ts";

export const RESEARCH_V2_MIN_OPTIONS = 2;
export const RESEARCH_V2_MAX_OPTIONS = 4;

export const ResearchTargetMode = Schema.Literals(["local", "ssh"]);
export type ResearchTargetMode = typeof ResearchTargetMode.Type;

export const ResearchWorkspaceMode = Schema.Literals([
  "worktree",
  "project_cwd",
  "sandbox",
  "ssh_remote",
]);
export type ResearchWorkspaceMode = typeof ResearchWorkspaceMode.Type;

export const ResearchPlacementPolicy = Schema.Literals([
  "fast-result",
  "throughput-fairness",
  "resource-saving",
]);
export type ResearchPlacementPolicy = typeof ResearchPlacementPolicy.Type;

export const ResearchCoordinatorMode = Schema.Literals(["local", "ssh", "absent"]);
export type ResearchCoordinatorMode = typeof ResearchCoordinatorMode.Type;

export const ResearchCoordinatorStatus = Schema.Literals([
  "active",
  "ssh_active",
  "paused_no_coordinator",
  "reconciling",
]);
export type ResearchCoordinatorStatus = typeof ResearchCoordinatorStatus.Type;

export const ResearchBudgetUnit = Schema.Literals(["cpu_ms", "usd_micros", "eur_micros"]);
export type ResearchBudgetUnit = typeof ResearchBudgetUnit.Type;

export const ResearchStudyLocale = Schema.Literals(["ko", "en"]);
export type ResearchStudyLocale = typeof ResearchStudyLocale.Type;

export const ResearchRunTransportState = Schema.Literals([
  "queued",
  "dispatched",
  "start_unconfirmed",
  "running",
  "disconnected",
  "supervisor_gone",
  "workspace_absent",
  "checked",
  "checked_remote",
  "checked_after_remote",
  "cancelled_before_start",
  "stop_requested",
  "stop_not_delivered",
]);
export type ResearchRunTransportState = typeof ResearchRunTransportState.Type;

export const ResearchMetricDirection = Schema.Literals(["lower_is_better", "higher_is_better"]);
export type ResearchMetricDirection = typeof ResearchMetricDirection.Type;

export const ResearchQuestionV2Kind = Schema.Literals([
  "plan_approval",
  "direction_change",
  "budget_overrun",
  "replication_request",
  "next_step",
]);
export type ResearchQuestionV2Kind = typeof ResearchQuestionV2Kind.Type;

export const ResearchQuestionV2Purpose = Schema.Literals([
  "exploration",
  "replication",
  "direction_change",
  "budget_overrun",
]);
export type ResearchQuestionV2Purpose = typeof ResearchQuestionV2Purpose.Type;

export const ResearchQuestionV2Status = Schema.Literals([
  "open",
  "confirmed",
  "declined",
  "hold",
  "superseded",
]);
export type ResearchQuestionV2Status = typeof ResearchQuestionV2Status.Type;

const boundedText = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const boundedNonEmpty = (max: number) => TrimmedNonEmptyString.check(Schema.isMaxLength(max));

export const ResearchQuestionV2Option = Schema.Struct({
  id: ResearchOptionId,
  label: boundedNonEmpty(140),
  rationale: boundedText(1000),
  resourceImpact: boundedNonEmpty(160),
  uncertainty: boundedText(400),
  recommended: Schema.Boolean,
  evidenceRef: Schema.NullOr(ResearchEvidenceRef),
  purpose: ResearchQuestionV2Purpose,
  amount: NonNegativeInt,
  targetId: StudyKey,
  commandOverride: Schema.NullOr(boundedNonEmpty(2000)),
  conditionLabel: boundedNonEmpty(140),
  samplesOverride: Schema.optionalKey(
    Schema.NullOr(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 }))),
  ),
  skipFollowUp: Schema.optionalKey(Schema.Boolean),
});
export type ResearchQuestionV2Option = typeof ResearchQuestionV2Option.Type;

const v2OptionSetProblem = (
  options: ReadonlyArray<{ readonly id: string; readonly recommended?: boolean }>,
) =>
  new Set(options.map((option) => option.id)).size !== options.length
    ? "Option ids must be unique."
    : options.filter((option) => option.recommended === true).length > 1
      ? "At most one option may be recommended."
      : undefined;

export const ResearchQuestionV2Options = Schema.Array(ResearchQuestionV2Option).check(
  Schema.isMinLength(RESEARCH_V2_MIN_OPTIONS),
  Schema.isMaxLength(RESEARCH_V2_MAX_OPTIONS),
  Schema.makeFilter(v2OptionSetProblem),
);

export const ResearchQuestionV2 = Schema.Struct({
  id: StudyKey,
  studyId: StudyKey,
  projectId: ProjectId,
  authorityId: StudyKey,
  kind: ResearchQuestionV2Kind,
  question: boundedNonEmpty(500),
  summary: boundedText(1500),
  options: ResearchQuestionV2Options,
  status: ResearchQuestionV2Status,
  chosenOptionId: Schema.NullOr(ResearchOptionId),
  freeTextAnswer: Schema.NullOr(boundedText(1000)),
  challengeId: Schema.NullOr(Schema.String),
  proposalDigest: Schema.NullOr(Sha256Hex),
  grantId: Schema.NullOr(Schema.String),
  reservedAmount: Schema.NullOr(NonNegativeInt),
  createdAt: Schema.Int,
  updatedAt: Schema.Int,
});
export type ResearchQuestionV2 = typeof ResearchQuestionV2.Type;

export const ResearchStudyTargetSpec = Schema.Struct({
  targetId: StudyKey,
  label: boundedNonEmpty(120),
  mode: ResearchTargetMode,
  allowed: Schema.Boolean,
  runtimes: Schema.Array(StudyKey).check(Schema.isMaxLength(16)),
  data: Schema.Array(StudyKey).check(Schema.isMaxLength(16)),
  slots: PositiveInt,
  cpuMilli: PositiveInt,
  ramBytes: PositiveInt,
  wallMs: PositiveInt,
  tier: PositiveInt,
  estimateMs: Schema.NullOr(NonNegativeInt),
  sshHost: Schema.NullOr(boundedNonEmpty(200)),
  sshPort: Schema.NullOr(PositiveInt),
  sshConfigFile: Schema.optionalKey(Schema.NullOr(boundedNonEmpty(300))),
  enrollmentGeneration: PositiveInt,
  enrollmentDigest: Sha256Hex,
});
export type ResearchStudyTargetSpec = typeof ResearchStudyTargetSpec.Type;

export const ResearchStudyTargetInput = Schema.Struct({
  targetId: StudyKey,
  label: boundedNonEmpty(120),
  mode: ResearchTargetMode,
  allowed: Schema.Boolean,
  slots: Schema.optionalKey(PositiveInt),
  cpuMilli: Schema.optionalKey(PositiveInt),
  ramBytes: Schema.optionalKey(PositiveInt),
  wallMs: Schema.optionalKey(PositiveInt),
  tier: Schema.optionalKey(PositiveInt),
  estimateMs: Schema.optionalKey(Schema.NullOr(NonNegativeInt)),
  sshHost: Schema.optionalKey(Schema.NullOr(boundedNonEmpty(200))),
  sshPort: Schema.optionalKey(Schema.NullOr(PositiveInt)),
  sshConfigFile: Schema.optionalKey(Schema.NullOr(boundedNonEmpty(300))),
});
export type ResearchStudyTargetInput = typeof ResearchStudyTargetInput.Type;

export const ResearchStudySetupInput = Schema.Struct({
  initialQuestion: Schema.optionalKey(boundedNonEmpty(2000)),
  parentStudyId: Schema.optionalKey(StudyKey),
  branchReason: Schema.optionalKey(boundedNonEmpty(1000)),
  projectId: ProjectId,
  threadId: Schema.optionalKey(ThreadId),
  hypothesis: boundedNonEmpty(500),
  metric: boundedNonEmpty(120),
  metricUnit: boundedNonEmpty(40),
  metricDirection: ResearchMetricDirection,
  baselineCommand: boundedNonEmpty(2000),
  experimentCommand: boundedNonEmpty(2000),
  followUpCommand: Schema.optionalKey(Schema.NullOr(boundedNonEmpty(2000))),
  targets: Schema.Array(ResearchStudyTargetInput).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(8),
  ),
  budgetUnit: ResearchBudgetUnit,
  budgetCeiling: PositiveInt,
  expiryMinutes: PositiveInt,
  policy: ResearchPlacementPolicy,
  coordinatorMode: ResearchCoordinatorMode,
  workspaceMode: Schema.optionalKey(ResearchWorkspaceMode),
  samples: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 }))),
  locale: Schema.optionalKey(ResearchStudyLocale),
});
export type ResearchStudySetupInput = typeof ResearchStudySetupInput.Type;

export const ResearchStudyRecord = Schema.Struct({
  studyId: StudyKey,
  projectId: ProjectId,
  threadId: Schema.NullOr(ThreadId),
  authorityId: StudyKey,
  hypothesis: boundedNonEmpty(500),
  metric: boundedNonEmpty(120),
  metricUnit: boundedNonEmpty(40),
  metricDirection: ResearchMetricDirection,
  baselineCommand: boundedNonEmpty(2000),
  experimentCommand: boundedNonEmpty(2000),
  followUpCommand: Schema.NullOr(boundedNonEmpty(2000)),
  budgetUnit: ResearchBudgetUnit,
  budgetCeiling: PositiveInt,
  expiresAt: Schema.Int,
  policy: ResearchPlacementPolicy,
  coordinatorMode: ResearchCoordinatorMode,
  coordinatorStatus: ResearchCoordinatorStatus,
  coordinatorEpoch: PositiveInt,
  workspaceMode: Schema.optionalKey(ResearchWorkspaceMode),
  samples: Schema.optionalKey(PositiveInt),
  reportId: Schema.NullOr(ResearchReportId),
  directionRevision: NonNegativeInt,
  status: Schema.Literals(["awaiting_plan", "running", "paused", "completed", "declined"]),
  autoReview: Schema.optionalKey(Schema.Boolean),
  locale: Schema.optionalKey(ResearchStudyLocale),
  createdAt: Schema.Int,
  updatedAt: Schema.Int,
});
export type ResearchStudyRecord = typeof ResearchStudyRecord.Type;

export const ResearchStudyAccountSummary = Schema.Struct({
  authorityId: StudyKey,
  unit: ResearchBudgetUnit,
  capacity: NonNegativeInt,
  spent: NonNegativeInt,
  held: NonNegativeInt,
  uncertain: NonNegativeInt,
  available: NonNegativeInt,
  enforcementNote: TrimmedNonEmptyString,
});
export type ResearchStudyAccountSummary = typeof ResearchStudyAccountSummary.Type;

export const ResearchStudyRunStatus = Schema.Literals([
  "queued",
  "running",
  "unknown",
  "cancel_requested",
  "completed",
  "failed",
  "stopped",
  "never_started",
]);
export type ResearchStudyRunStatus = typeof ResearchStudyRunStatus.Type;

export const ResearchLiveProgress = Schema.Struct({
  currentStep: Schema.Literals([1, 2, 3]),
  completedSamples: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 20 })),
  totalSamples: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 })),
  stepStartedAt: NonNegativeInt,
  stepElapsedMs: Schema.optionalKey(NonNegativeInt),
  hasFollowUp: Schema.optionalKey(Schema.Boolean),
  reviewing: Schema.optionalKey(Schema.Boolean),
  partialBaseline: Schema.NullOr(Schema.Finite),
  partialCondition: Schema.NullOr(Schema.Finite),
  baselineSamples: Schema.optionalKey(Schema.Array(Schema.Finite).check(Schema.isMaxLength(20))),
  conditionSamples: Schema.optionalKey(Schema.Array(Schema.Finite).check(Schema.isMaxLength(20))),
}).check(Schema.makeFilter((value) => value.completedSamples <= value.totalSamples));
export type ResearchLiveProgress = typeof ResearchLiveProgress.Type;

export const ResearchStudyRun = Schema.Struct({
  liveProgress: Schema.optionalKey(ResearchLiveProgress),
  runId: StudyKey,
  studyId: StudyKey,
  questionId: StudyKey,
  jobId: Schema.String,
  attemptId: Schema.String,
  dispatchId: Schema.String,
  operationKey: Schema.String,
  targetId: StudyKey,
  targetMode: ResearchTargetMode,
  policy: ResearchPlacementPolicy,
  placementReason: boundedText(500),
  conditionLabel: boundedNonEmpty(140),
  status: ResearchStudyRunStatus,
  execution: Schema.Literals(["not_started", "running", "completed", "failed", "unknown"]),
  exitCode: Schema.NullOr(Schema.Int),
  baselineValue: Schema.NullOr(Schema.Finite),
  conditionValue: Schema.NullOr(Schema.Finite),
  unit: Schema.NullOr(Schema.String),
  stdoutTail: boundedText(4096),
  stderrTail: boundedText(4096),
  startedAt: Schema.Int,
  finishedAt: Schema.NullOr(Schema.Int),
  followUpValue: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  reserved: Schema.optionalKey(NonNegativeInt),
  spent: Schema.optionalKey(NonNegativeInt),
  checks: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        name: boundedNonEmpty(140),
        status: Schema.Literals(["passed", "failed", "missing"]),
      }),
    ).check(Schema.isMaxLength(12)),
  ),
  transportState: Schema.optionalKey(ResearchRunTransportState),
  transportDetail: Schema.optionalKey(boundedText(300)),
  workspace: Schema.optionalKey(Schema.NullOr(boundedText(500))),
});
export type ResearchStudyRun = typeof ResearchStudyRun.Type;

const entryFields = {
  kind: Schema.Literals([
    "question",
    "branch",
    "observation",
    "keep",
    "revise",
    "defer",
    "finish",
    "note",
    "title",
    "pin",
    "unpin",
    "archive",
    "restore",
    "checkpoint",
  ]),
  text: boundedNonEmpty(2000),
  source: Schema.optionalKey(boundedNonEmpty(500)),
  runId: Schema.optionalKey(StudyKey),
};
export const ResearchStudyEntryInput = Schema.Struct({
  projectId: ProjectId,
  studyId: StudyKey,
  entryId: StudyKey,
  ...entryFields,
});
export type ResearchStudyEntryInput = typeof ResearchStudyEntryInput.Type;
export const ResearchStudyEntry = Schema.Struct({
  entryId: StudyKey,
  createdAt: Schema.Int,
  ...entryFields,
});
export type ResearchStudyEntry = typeof ResearchStudyEntry.Type;
export const ResearchStudyState = Schema.Struct({
  stageSettings: Schema.optionalKey(
    Schema.Struct({ project: Schema.NullOr(Schema.String), own: Schema.NullOr(Schema.String) }),
  ),
  journal: Schema.optionalKey(Schema.Array(ResearchStudyEntry)),
  relatedActivity: Schema.optionalKey(
    Schema.Struct({ studyId: StudyKey, status: Schema.Literals(["open", "running"]) }),
  ),
  relatedStudyIds: Schema.optionalKey(Schema.Array(StudyKey)),
  study: Schema.NullOr(ResearchStudyRecord),
  account: Schema.NullOr(ResearchStudyAccountSummary),
  coordinator: Schema.Struct({
    mode: ResearchCoordinatorMode,
    status: ResearchCoordinatorStatus,
    epoch: NonNegativeInt,
    message: boundedText(500),
  }),
  targets: Schema.Array(ResearchStudyTargetSpec),
  questions: Schema.Array(ResearchQuestionV2),
  runs: Schema.Array(ResearchStudyRun),
  /** Absent from servers that cannot review a run. */
  reviews: Schema.optionalKey(Schema.Array(ResearchRunReview)),
  latestReportId: Schema.NullOr(ResearchReportId),
  questionV2Supported: Schema.Literal(true),
});
export type ResearchStudyState = typeof ResearchStudyState.Type;

export const ResearchQuestionV2AnswerAction = Schema.Literals([
  "confirm",
  "decline",
  "hold",
  "free_text",
]);
export type ResearchQuestionV2AnswerAction = typeof ResearchQuestionV2AnswerAction.Type;

export const ResearchQuestionV2AnswerInput = Schema.Struct({
  projectId: ProjectId,
  questionId: StudyKey,
  action: ResearchQuestionV2AnswerAction,
  optionId: Schema.optionalKey(ResearchOptionId),
  freeText: Schema.optionalKey(boundedNonEmpty(1000)),
  idempotencyKey: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
});
export type ResearchQuestionV2AnswerInput = typeof ResearchQuestionV2AnswerInput.Type;

export const ResearchQuestionV2AnswerResult = Schema.Struct({
  question: ResearchQuestionV2,
  alreadyApplied: Schema.Boolean,
  grantId: Schema.NullOr(Schema.String),
  reservedAmount: Schema.NullOr(NonNegativeInt),
  followUpQuestion: Schema.NullOr(ResearchQuestionV2),
  run: Schema.NullOr(ResearchStudyRun),
});
export type ResearchQuestionV2AnswerResult = typeof ResearchQuestionV2AnswerResult.Type;

export const ResearchStudyPolicySetInput = Schema.Struct({
  projectId: ProjectId,
  studyId: StudyKey,
  policy: ResearchPlacementPolicy,
});
export type ResearchStudyPolicySetInput = typeof ResearchStudyPolicySetInput.Type;

export const ResearchStudyCoordinatorSetInput = Schema.Struct({
  projectId: ProjectId,
  studyId: StudyKey,
  coordinatorMode: ResearchCoordinatorMode,
});
export type ResearchStudyCoordinatorSetInput = typeof ResearchStudyCoordinatorSetInput.Type;

export const ResearchStudyRunCancelInput = Schema.Struct({
  projectId: ProjectId,
  runId: StudyKey,
});
export type ResearchStudyRunCancelInput = typeof ResearchStudyRunCancelInput.Type;

export const ResearchStudyTickInput = Schema.Struct({
  projectId: ProjectId,
  studyId: Schema.optionalKey(StudyKey),
});
export type ResearchStudyTickInput = typeof ResearchStudyTickInput.Type;

export const ResearchStudyTargetPreflightInput = Schema.Struct({
  mode: ResearchTargetMode,
  sshHost: Schema.optionalKey(Schema.NullOr(boundedNonEmpty(200))),
  sshPort: Schema.optionalKey(Schema.NullOr(PositiveInt)),
  sshConfigFile: Schema.optionalKey(Schema.NullOr(boundedNonEmpty(300))),
});
export type ResearchStudyTargetPreflightInput = typeof ResearchStudyTargetPreflightInput.Type;

export const ResearchStudyTargetPreflightResult = Schema.Struct({
  ok: Schema.Boolean,
  latencyMs: NonNegativeInt,
  hostname: Schema.NullOr(Schema.String),
  platform: Schema.NullOr(Schema.String),
  cpuCores: Schema.NullOr(PositiveInt),
  ramBytes: Schema.NullOr(PositiveInt),
  nodeVersion: Schema.NullOr(Schema.String),
  gitAvailable: Schema.Boolean,
  error: Schema.NullOr(Schema.String),
});
export type ResearchStudyTargetPreflightResult = typeof ResearchStudyTargetPreflightResult.Type;
