import {
  ResearchCoordinatorMode,
  ResearchError,
  ResearchQuestionV2,
  ResearchQuestionV2AnswerInput,
  ResearchQuestionV2AnswerResult,
  ResearchQuestionV2Options,
  type ResearchQuestionV2Option,
  ResearchRunTransportState,
  ResearchStudyAccountSummary,
  ResearchStudyCoordinatorSetInput,
  ResearchStudyPolicySetInput,
  ResearchStudyRecord,
  ResearchStudyRun,
  ResearchLiveProgress,
  ResearchStudyRunCancelInput,
  ResearchStudySetupInput,
  ResearchStudyState,
  ResearchStudyTargetSpec,
  ResearchStudyTickInput,
  StudyKey,
  StudyMaterial,
} from "@ntpo/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { LedgerScope } from "./researchJobLedgerModel.ts";
import type { PlacementDecision } from "./studyRuns/placement.ts";
import { studyCopy, type StudyLocale } from "./studyRuns/studyCopy.ts";

export const strict = { onExcessProperty: "error" } as const;
export const decodeAllowed = Schema.decodeEffect(Schema.fromJsonString(Schema.Array(StudyKey)));
export const decodeSetup = Schema.decodeEffect(ResearchStudySetupInput);
export const decodeAnswer = Schema.decodeEffect(ResearchQuestionV2AnswerInput);
export const decodePolicySet = Schema.decodeEffect(ResearchStudyPolicySetInput);
export const decodeCoordinatorSet = Schema.decodeEffect(ResearchStudyCoordinatorSetInput);
export const decodeRunCancel = Schema.decodeEffect(ResearchStudyRunCancelInput);
export const decodeTick = Schema.decodeEffect(ResearchStudyTickInput);
export const decodeQuestion = Schema.decodeEffect(ResearchQuestionV2);
export const decodeQuestionOptions = Schema.decodeEffect(ResearchQuestionV2Options);
export const decodeAnswerResult = Schema.decodeEffect(ResearchQuestionV2AnswerResult);
export const decodeState = Schema.decodeEffect(ResearchStudyState);
export const decodeStudyRecord = Schema.decodeEffect(ResearchStudyRecord);
export const decodeRun = Schema.decodeEffect(ResearchStudyRun);
export const decodeAccount = Schema.decodeEffect(ResearchStudyAccountSummary);
export const decodeTargetSpec = Schema.decodeEffect(ResearchStudyTargetSpec);
export const decodeLedgerScope = Schema.decodeEffect(LedgerScope);

export const TargetConfigSchema = Schema.Struct({
  allowed: Schema.Boolean,
  runtimes: Schema.Array(Schema.String),
  data: Schema.Array(Schema.String),
  slots: Schema.Number,
  cpuMilli: Schema.Number,
  ramBytes: Schema.Number,
  wallMs: Schema.Number,
  tier: Schema.Number,
  estimateMs: Schema.NullOr(Schema.Number),
  sshHost: Schema.NullOr(Schema.String),
  sshPort: Schema.NullOr(Schema.Number),
  sshConfigFile: Schema.optionalKey(Schema.NullOr(Schema.String)),
});
export const decodeTargetConfig = Schema.decodeEffect(Schema.fromJsonString(TargetConfigSchema));
export const decodeQuestionOptionsJson = Schema.decodeEffect(
  Schema.fromJsonString(ResearchQuestionV2Options),
);
export const decodeAnswerResultJson = Schema.decodeEffect(
  Schema.fromJsonString(ResearchQuestionV2AnswerResult),
);
export const decodeDelegationTarget = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Struct({ targetId: Schema.String })),
);
const decodeProgress = Schema.decodeUnknownOption(Schema.fromJsonString(ResearchLiveProgress));
const decodeRunChecks = Schema.decodeEffect(
  Schema.fromJsonString(
    Schema.Array(
      Schema.Struct({
        name: Schema.String,
        status: Schema.Literals(["passed", "failed", "missing"]),
        source: Schema.String,
      }),
    ),
  ),
);
const isResearchError = Schema.is(ResearchError);

export const enforcementNote = (locale: StudyLocale) => studyCopy(locale).enforcement;

export type StudyRow = {
  study_id: string;
  project_id: string;
  thread_id: string | null;
  authority_id: string;
  owner_session_id: string;
  hypothesis: string;
  metric: string;
  metric_unit: string;
  metric_direction: "lower_is_better" | "higher_is_better";
  baseline_command: string;
  experiment_command: string;
  follow_up_command: string | null;
  allowed_targets_json: string;
  budget_unit: "cpu_ms" | "usd_micros" | "eur_micros";
  budget_ceiling: number;
  expires_at: number;
  policy: "fast-result" | "throughput-fairness" | "resource-saving";
  coordinator_mode: "local" | "ssh" | "absent";
  coordinator_status: "active" | "ssh_active" | "paused_no_coordinator" | "reconciling";
  coordinator_epoch: number;
  workspace_mode?: "worktree" | "project_cwd" | "sandbox" | "ssh_remote";
  samples?: number;
  auto_review?: number;
  report_id: string | null;
  direction_revision: number;
  status: "awaiting_plan" | "running" | "paused" | "completed" | "declined";
  locale: StudyLocale;
  created_at: number;
  updated_at: number;
};

export type QuestionRow = {
  question_id: string;
  study_id: string;
  project_id: string;
  authority_id: string;
  decision_id: string | null;
  challenge_id: string | null;
  proposal_digest: string | null;
  proposal_json: string | null;
  kind:
    | "plan_approval"
    | "direction_change"
    | "budget_overrun"
    | "replication_request"
    | "next_step";
  question: string;
  summary: string;
  options_json: string;
  status: "open" | "confirmed" | "declined" | "hold" | "superseded";
  chosen_option_id: string | null;
  free_text_answer: string | null;
  grant_id: string | null;
  reserved_amount: number | null;
  created_at: number;
  updated_at: number;
};

export type TargetRow = {
  target_id: string;
  project_id: string;
  label: string;
  mode: "local" | "ssh";
  enrollment_generation: number;
  enrollment_digest: string;
  public_key_pem: string;
  private_key_pem: string;
  config_json: string;
  created_at: number;
};

export type RunRow = {
  run_id: string;
  study_id: string;
  project_id: string;
  authority_id: string;
  question_id: string;
  job_id: string;
  attempt_id: string;
  dispatch_id: string;
  operation_key: string;
  target_id: string;
  target_mode: "local" | "ssh";
  policy: "fast-result" | "throughput-fairness" | "resource-saving";
  placement_reason: string;
  condition_label: string;
  command: string;
  invocation: string | null;
  workspace_dir: string | null;
  status:
    | "queued"
    | "running"
    | "unknown"
    | "cancel_requested"
    | "completed"
    | "failed"
    | "stopped"
    | "never_started";
  execution: "not_started" | "running" | "completed" | "failed" | "unknown";
  exit_code: number | null;
  baseline_value: number | null;
  condition_value: number | null;
  unit: string | null;
  live_progress_json?: string | null;
  stdout_tail: string;
  stderr_tail: string;
  metrics_json: string | null;
  checks_json: string | null;
  started_at: number;
  finished_at: number | null;
  receipt_json: string | null;
  reserved: number;
  spent: number;
  follow_up_value: number | null;
  observation_seq: number;
  transport_note: string;
  placement_json: string | null;
};

export const toResearchError = (error: unknown): ResearchError => {
  if (isResearchError(error)) return error;
  if (typeof error === "object" && error !== null && "_tag" in error) {
    const tag = (error as { _tag?: string })._tag;
    const msg =
      ("reason" in error && typeof error.reason === "string" ? error.reason : undefined) ??
      ("message" in error && typeof error.message === "string" ? error.message : undefined) ??
      "Study operation failed.";
    if (tag === "ResearchAdmissionRefused") {
      return new ResearchError({ reason: "confirmation_required", message: msg });
    }
    if (tag === "JobLedgerConflict") {
      return new ResearchError({ reason: "state_conflict", message: msg });
    }
  }
  if (error instanceof Error) {
    return new ResearchError({ reason: "invalid", message: error.message });
  }
  return new ResearchError({ reason: "storage", message: "Study operation failed." });
};

export const nowMs = Effect.map(DateTime.now, (t) => t.epochMilliseconds);

export const coordinatorStatusFor = (
  mode: typeof ResearchCoordinatorMode.Type,
): "active" | "ssh_active" | "paused_no_coordinator" =>
  mode === "local" ? "active" : mode === "ssh" ? "ssh_active" : "paused_no_coordinator";

export const coordinatorMessageFor = (
  mode: typeof ResearchCoordinatorMode.Type,
  status: "active" | "ssh_active" | "paused_no_coordinator" | "reconciling",
  locale: StudyLocale,
): string => {
  const messages = studyCopy(locale).coordinator;
  if (status === "paused_no_coordinator" || mode === "absent") return messages.absent;
  if (status === "reconciling") return messages.reconciling;
  return mode === "ssh" ? messages.ssh : messages.local;
};

const TRANSPORT_STATES = new Set<string>(ResearchRunTransportState.literals);
const transportOf = (note: string) => {
  const [state, ...rest] = note.split("|");
  return state && TRANSPORT_STATES.has(state)
    ? {
        transportState: state as typeof ResearchRunTransportState.Type,
        transportDetail: rest.join("|").slice(0, 300),
      }
    : {};
};

export const toTargetSpec = Effect.fn("ResearchStudyFlow.toTargetSpec")(function* (row: TargetRow) {
  const cfg = yield* decodeTargetConfig(row.config_json);
  return yield* decodeTargetSpec({
    targetId: row.target_id,
    label: row.label,
    mode: row.mode,
    allowed: cfg.allowed,
    runtimes: cfg.runtimes,
    data: cfg.data,
    slots: cfg.slots,
    cpuMilli: cfg.cpuMilli,
    ramBytes: cfg.ramBytes,
    wallMs: cfg.wallMs,
    tier: cfg.tier,
    estimateMs: cfg.estimateMs,
    sshHost: cfg.sshHost,
    sshPort: cfg.sshPort,
    sshConfigFile: cfg.sshConfigFile ?? null,
    enrollmentGeneration: row.enrollment_generation,
    enrollmentDigest: row.enrollment_digest,
  });
});

export const toQuestionModel = Effect.fn("ResearchStudyFlow.toQuestion")(function* (
  row: QuestionRow,
) {
  const options = yield* decodeQuestionOptionsJson(row.options_json);
  return yield* decodeQuestion({
    id: row.question_id,
    studyId: row.study_id,
    projectId: row.project_id,
    authorityId: row.authority_id,
    kind: row.kind,
    question: row.question,
    summary: row.summary,
    options,
    status: row.status,
    chosenOptionId: row.chosen_option_id,
    freeTextAnswer: row.free_text_answer,
    challengeId: row.challenge_id,
    proposalDigest: row.proposal_digest,
    grantId: row.grant_id,
    reservedAmount: row.reserved_amount,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
});

export const toRunModel = Effect.fn("ResearchStudyFlow.toRun")(function* (row: RunRow) {
  const live =
    row.status === "running" && row.live_progress_json
      ? decodeProgress(row.live_progress_json)
      : null;
  return yield* decodeRun({
    ...(live?._tag === "Some" ? { liveProgress: live.value } : {}),
    runId: row.run_id,
    studyId: row.study_id,
    questionId: row.question_id,
    jobId: row.job_id,
    attemptId: row.attempt_id,
    dispatchId: row.dispatch_id,
    operationKey: row.operation_key,
    targetId: row.target_id,
    targetMode: row.target_mode,
    policy: row.policy,
    placementReason: row.placement_reason,
    conditionLabel: row.condition_label,
    status: row.status,
    execution: row.execution,
    exitCode: row.exit_code,
    baselineValue: row.baseline_value,
    conditionValue: row.condition_value,
    unit: row.unit,
    stdoutTail: row.stdout_tail,
    stderrTail: row.stderr_tail,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    followUpValue: row.follow_up_value,
    reserved: row.reserved,
    spent: row.spent,
    checks: row.checks_json ? yield* decodeRunChecks(row.checks_json) : [],
    ...transportOf(row.transport_note),
    workspace: row.workspace_dir,
  });
});

export const toStudyModel = Effect.fn("ResearchStudyFlow.toStudy")(function* (row: StudyRow) {
  return yield* decodeStudyRecord({
    studyId: row.study_id,
    projectId: row.project_id,
    threadId: row.thread_id,
    authorityId: row.authority_id,
    hypothesis: row.hypothesis,
    metric: row.metric,
    metricUnit: row.metric_unit,
    metricDirection: row.metric_direction,
    baselineCommand: row.baseline_command,
    experimentCommand: row.experiment_command,
    followUpCommand: row.follow_up_command,
    budgetUnit: row.budget_unit,
    budgetCeiling: row.budget_ceiling,
    expiresAt: row.expires_at,
    policy: row.policy,
    coordinatorMode: row.coordinator_mode,
    coordinatorStatus: row.coordinator_status,
    coordinatorEpoch: row.coordinator_epoch,
    workspaceMode: row.workspace_mode ?? "sandbox",
    samples: row.samples ?? 1,
    reportId: row.report_id,
    directionRevision: row.direction_revision,
    status: row.status,
    autoReview: row.auto_review === 1,
    locale: row.locale,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
});

export const buildInitialOptions = Effect.fn("ResearchStudyFlow.buildInitialOptions")(function* (
  input: typeof ResearchStudySetupInput.Type,
  targets: ReadonlyArray<ResearchStudyTargetSpec>,
  placement: PlacementDecision,
  locale: StudyLocale,
) {
  const copy = studyCopy(locale);
  const allowedTargets = targets.filter((t) => t.allowed);
  const byId = (id: string | undefined) => targets.find((t) => t.targetId === id);
  const primary = byId(placement.selected ?? undefined) ?? allowedTargets[0] ?? targets[0];
  if (!primary) {
    return yield* new ResearchError({
      reason: "invalid",
      message: "At least one target machine is required.",
    });
  }
  const secondary = byId(placement.order.find((id) => id !== primary.targetId));
  const share = (ratio: number) =>
    Math.max(1, Math.min(input.budgetCeiling, Math.floor(input.budgetCeiling * ratio)));
  const standardCost = share(0.3);
  const minimalCost = share(0.15);
  const expandedCost = share(0.45);
  const unit = input.budgetUnit;
  const samples = input.samples ?? 1;
  const confident = Math.min(20, Math.max(samples * 2, 3));
  const options = [
    {
      id: "o1",
      label: copy.optionStandard(primary.label),
      rationale: copy.optionStandardWhy(input.metric, input.metricUnit),
      resourceImpact: copy.reserveWithin(standardCost, unit, input.budgetCeiling),
      uncertainty: copy.optionStandardRisk(samples),
      recommended: true,
      evidenceRef: null,
      purpose: "exploration" as const,
      amount: standardCost,
      targetId: StudyKey.make(primary.targetId),
      commandOverride: null,
      conditionLabel: "primary-condition",
    },
    {
      id: "o2",
      label: copy.optionLight(primary.label),
      rationale: copy.optionLightWhy,
      resourceImpact: copy.reserve(minimalCost, unit),
      uncertainty: copy.optionLightRisk,
      recommended: false,
      evidenceRef: null,
      purpose: "exploration" as const,
      amount: minimalCost,
      targetId: StudyKey.make(primary.targetId),
      commandOverride: null,
      conditionLabel: "lightweight-check",
      samplesOverride: 1,
      skipFollowUp: true,
    },
    secondary
      ? {
          id: "o3",
          label: copy.optionPlaced(secondary.label),
          rationale: copy.optionPlacedWhy(secondary.label, placement.rule),
          resourceImpact: copy.reserve(standardCost, unit),
          uncertainty: copy.optionPlacedRisk,
          recommended: false,
          evidenceRef: null,
          purpose: "exploration" as const,
          amount: standardCost,
          targetId: StudyKey.make(secondary.targetId),
          commandOverride: null,
          conditionLabel: "secondary-target-condition",
        }
      : {
          id: "o3",
          label: copy.optionExtended(primary.label, confident),
          rationale: copy.optionExtendedWhy,
          resourceImpact: copy.reserve(expandedCost, unit),
          uncertainty: copy.optionExtendedRisk,
          recommended: false,
          evidenceRef: null,
          purpose: "exploration" as const,
          amount: expandedCost,
          targetId: StudyKey.make(primary.targetId),
          commandOverride: null,
          conditionLabel: "extended-exploration",
          samplesOverride: confident,
        },
  ];
  return yield* decodeQuestionOptions(options);
});

const REVISION_SAMPLES = [
  /(\d{1,4})\s*(?:번|회|x|×|times?|samples?|runs?|repeats?|repetitions?)(?![A-Za-z])/iu,
  /(?:samples?|repeats?|repetitions?|샘플|반복|측정)(?:\s*(?:수|횟수|크기|count|size))?(?:\s*(?:를|을|은|는|to|of))?\s*[:=]?\s*(\d{1,4})/iu,
];
const REVISION_SKIP_FOLLOW_UP =
  /(?:skip|no|without|drop)\s+(?:the\s+)?follow[\s-]?up|후속\s*(?:탐색|실행|명령|단계)?\s*(?:은|는|을|를)?\s*(?:생략|빼|제외|건너뛰|없이|하지\s*마)/iu;
const REVISION_BUDGET =
  /(?:budget|예산|예약)(?:\s*(?:을|를|은|는|to|of))?\s*[:=]?\s*(\d[\d,_]{0,15})/iu;

/** Reads the run settings a plain-language change request names. Anything else needs a chat revision. */
export const parseRevisionRequest = (text: string) => {
  const samples = REVISION_SAMPLES.map((p) => p.exec(text)?.[1]).find(Boolean);
  const budget = REVISION_BUDGET.exec(text)?.[1]?.replace(/[,_]/gu, "");
  return {
    samples: samples ? Number(samples) : null,
    skipFollowUp: REVISION_SKIP_FOLLOW_UP.test(text),
    budget: budget ? Number(budget) : null,
  };
};

export const reviseOptions = (
  options: ReadonlyArray<ResearchQuestionV2Option>,
  study: Pick<StudyRow, "locale" | "budget_unit" | "budget_ceiling" | "follow_up_command">,
  freeText: string,
) => {
  const copy = studyCopy(study.locale);
  const request = parseRevisionRequest(freeText);
  const changes: string[] = [];
  const [first, ...rest] = options;
  if (!first) return { options, changes };
  let revised: ResearchQuestionV2Option = first;
  if (request.samples !== null) {
    const samples = Math.min(20, Math.max(1, request.samples));
    revised = {
      ...revised,
      samplesOverride: samples,
      uncertainty: copy.optionStandardRisk(samples),
    };
    changes.push(copy.changeSamples(samples, samples !== request.samples));
  }
  if (request.skipFollowUp && study.follow_up_command) {
    revised = { ...revised, skipFollowUp: true };
    changes.push(copy.changeSkipFollowUp);
  }
  if (request.budget !== null) {
    const amount = Math.min(study.budget_ceiling, Math.max(1, request.budget));
    revised = {
      ...revised,
      amount,
      resourceImpact: copy
        .reserveWithin(amount, study.budget_unit, study.budget_ceiling)
        .slice(0, 160),
    };
    changes.push(copy.changeBudget(amount, study.budget_unit, amount !== request.budget));
  }
  if (changes.length > 0)
    revised = {
      ...revised,
      label: copy.freeTextLabel(first.label, freeText.slice(0, 60)).slice(0, 140),
    };
  return { options: [revised, ...rest], changes };
};

export const emptyStudyMaterial = (study: StudyRow): StudyMaterial => {
  const copy = studyCopy(study.locale);
  return {
    schema: 1,
    synthetic: false,
    question: study.hypothesis,
    execution: "not_started",
    interpretation: copy.emptyInterpretation,
    changes: copy.emptyChanges,
    limitation: copy.emptyLimitation,
    next: copy.emptyNext,
    proposedAssessment: "unassessed",
    replication: "not_requested",
    comparison: {
      compatible: false,
      explanation: copy.emptyComparison,
      baseline: null,
      condition: null,
    },
    checks: [],
    sources: [],
  };
};
