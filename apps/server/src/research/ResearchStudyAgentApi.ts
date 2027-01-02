import {
  NonNegativeInt,
  type EnvironmentId,
  ProjectId,
  ResearchError,
  ResearchMetricDirection,
  ResearchOptionId,
  ResearchQuestionV2,
  ResearchQuestionV2Purpose,
  ResearchStudyEntry,
  ResearchStudyState,
  ResearchStudyRun,
  ResearchStudyTargetSpec,
  ResearchWorkspaceMode,
  StudyKey,
  ThreadId,
  TrimmedNonEmptyString,
  type RunId,
} from "@ntpo/contracts";
import { randomUuidV4 } from "@ntpo/shared/randomUuid";
import { canonicalJson, sha256Hex } from "@ntpo/shared/researchDirectionContext";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";
import * as SqlClient from "effect/sql/SqlClient";
import { openTrustedJobLedger } from "./ResearchJobLedger.ts";
import { ResearchService } from "./ResearchService.ts";
import { writeEntry } from "./ResearchStudyFlow.ts";

import { setWorkspaceState } from "./ResearchWorkspaceState.ts";
import {
  coordinatorMessageFor,
  decodeAccount,
  decodeAllowed,
  decodeLedgerScope,
  decodeQuestionOptions,
  enforcementNote,
  toQuestionModel,
  toResearchError,
  toRunModel,
  toStudyModel,
  toTargetSpec,
  type QuestionRow,
  type RunRow,
  type TargetRow,
  type StudyRow,
} from "./researchStudyFlowModel.ts";

const bounded = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const boundedNonEmpty = (max: number) => TrimmedNonEmptyString.check(Schema.isMaxLength(max));

const studySection = Schema.Literals(["journal", "questions", "runs", "targets", "full"]);
export const AgentStudyGetInput = Schema.Struct({
  studyId: Schema.optionalKey(StudyKey),
  include: Schema.optionalKey(Schema.Array(studySection)),
  since: Schema.optionalKey(
    Schema.String.check(
      Schema.isPattern(/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/),
      Schema.makeFilter(
        (value) => Number.isFinite(Date.parse(value)) || "Expected an ISO timestamp.",
      ),
    ),
  ),
  ifRevision: Schema.optionalKey(bounded(64)),
});

const runFields = ResearchStudyRun.fields;
const summaryKeys = [
  "runId",
  "status",
  "conditionLabel",
  "baselineValue",
  "conditionValue",
  "unit",
  "startedAt",
] as const;
const runSummary = Schema.Struct({
  ...Struct.pick(runFields, summaryKeys),
  targetId: Schema.optionalKey(runFields.targetId),
  exitCode: Schema.optionalKey(runFields.exitCode),
  finishedAt: Schema.optionalKey(runFields.finishedAt),
  stdoutTail: Schema.optionalKey(runFields.stdoutTail),
  stderrTail: Schema.optionalKey(runFields.stderrTail),
});
const targetKeys = ["targetId", "label", "mode", "allowed"] as const;
const state = ResearchStudyState.fields;
const StudyRevision = Schema.String.check(Schema.isPattern(/^[0-9a-f]{16}$/));
export const AgentStudyGetResult = Schema.Struct({
  revision: StudyRevision,
  study: state.study,
  account: state.account,
  coordinator: state.coordinator,
  questions: state.questions,
  runs: Schema.Array(Schema.Union([ResearchStudyRun, runSummary])),
  journal: state.journal,
  targets: Schema.Array(
    Schema.Union([
      ResearchStudyTargetSpec,
      Schema.Struct(Struct.pick(ResearchStudyTargetSpec.fields, targetKeys)),
    ]),
  ),
  latestReportId: state.latestReportId,
  questionV2Supported: state.questionV2Supported,
});
export const AgentStudyUnchangedResult = Schema.Struct({
  unchanged: Schema.Literal(true),
  revision: StudyRevision,
  studyId: Schema.NullOr(StudyKey),
});
const decodeBrief = Schema.decodeUnknownEffect(AgentStudyGetResult);
const unchangedStudy = (
  revision: string,
  studyId: typeof StudyKey.Type | null,
): typeof AgentStudyUnchangedResult.Type => ({ unchanged: true, revision, studyId });

export const AgentStudyProposeOption = Schema.Struct({
  id: ResearchOptionId,
  label: boundedNonEmpty(140),
  rationale: bounded(1000),
  resourceImpact: boundedNonEmpty(160),
  uncertainty: Schema.optionalKey(bounded(400)),
  recommended: Schema.optionalKey(Schema.Boolean),
  purpose: Schema.optionalKey(ResearchQuestionV2Purpose),
  amount: NonNegativeInt,
  targetId: StudyKey,
  commandOverride: Schema.optionalKey(Schema.NullOr(boundedNonEmpty(2000))),
  conditionLabel: boundedNonEmpty(140),
});

export const AgentStudyProposePlanInput = Schema.Struct({
  studyId: Schema.optionalKey(StudyKey),
  kind: Schema.optionalKey(Schema.Literals(["plan_approval", "direction_change", "next_step"])),
  question: boundedNonEmpty(500),
  summary: Schema.optionalKey(bounded(1500)),
  choices: Schema.Array(AgentStudyProposeOption).check(
    Schema.isMinLength(2),
    Schema.isMaxLength(4),
  ),
});

export const AgentStudyRecordMetricsInput = Schema.Struct({
  studyId: Schema.optionalKey(StudyKey),
  conditionLabel: boundedNonEmpty(140),
  baselineValue: Schema.Finite,
  conditionValue: Schema.Finite,
  unit: Schema.optionalKey(boundedNonEmpty(40)),
  samples: Schema.optionalKey(Schema.Array(Schema.Finite).check(Schema.isMaxLength(100))),
  summary: Schema.optionalKey(bounded(1000)),
});

export const AgentStudyRecordMetricsResult = Schema.Struct({
  studyId: StudyKey,
  entryId: StudyKey,
  metric: Schema.String,
  unit: Schema.String,
  unitsComparable: Schema.Boolean,
  baselineValue: Schema.Finite,
  conditionValue: Schema.Finite,
  delta: Schema.Finite,
  sampleCount: Schema.Int,
  stdDev: Schema.NullOr(Schema.Finite),
  assessment: Schema.Literals(["supported", "contradicted", "inconclusive"]),
});

export const AgentStudyJournalAddInput = Schema.Struct({
  studyId: Schema.optionalKey(StudyKey),
  kind: Schema.Literals(["observation", "note", "checkpoint"]),
  text: boundedNonEmpty(2000),
  citation: Schema.optionalKey(boundedNonEmpty(500)),
  runId: Schema.optionalKey(StudyKey),
});

export const AgentStudyDraftSetupInput = Schema.Struct({
  question: Schema.optionalKey(bounded(2000)),
  hypothesis: boundedNonEmpty(500),
  metric: boundedNonEmpty(120),
  metricUnit: boundedNonEmpty(40),
  metricDirection: ResearchMetricDirection,
  baselineCommand: boundedNonEmpty(2000),
  experimentCommand: boundedNonEmpty(2000),
  followUpCommand: Schema.optionalKey(bounded(2000)),
  workspaceMode: Schema.optionalKey(ResearchWorkspaceMode),
  samples: Schema.optionalKey(Schema.Literals(["1", "2", "3", "5", "10"])),
  rationale: Schema.optionalKey(bounded(1500)),
  assumptions: Schema.optionalKey(Schema.Array(boundedNonEmpty(300)).check(Schema.isMaxLength(8))),
});

export const AgentStudyDraftSetupResult = Schema.Struct({
  saved: Schema.Boolean,
  updatedAt: Schema.Int,
  hypothesis: Schema.String,
  metric: Schema.String,
  metricUnit: Schema.String,
  workspaceMode: ResearchWorkspaceMode,
  samples: Schema.Literals(["1", "2", "3", "5", "10"]),
});

const decodeJournalEntry = Schema.decodeEffect(Schema.fromJsonString(ResearchStudyEntry));

type AgentOwner = {
  readonly projectId: ProjectId;
  readonly threadId: ThreadId;
  readonly environmentId: EnvironmentId;
  readonly runId: RunId;
};

const agentCurrentStudy = Effect.fn("ResearchStudyAgent.current")(function* (
  owner: AgentOwner,
  id?: string,
) {
  const sql = yield* SqlClient.SqlClient;
  const chosen = id === undefined ? sql`` : sql`AND s.study_id=${id}`;
  const [study] = yield* sql<StudyRow>`
    SELECT s.* FROM research_studies s
    JOIN research_allocation_owners o ON o.project_id=s.project_id AND o.authority_id=s.authority_id AND o.session_id=s.owner_session_id
    JOIN research_allocation_offers f ON f.authority_id=o.authority_id AND f.project_id=o.project_id AND f.unit=o.unit
    JOIN projection_projects p ON p.project_id=s.project_id AND p.deleted_at IS NULL
    WHERE s.project_id=${owner.projectId} AND s.thread_id=${owner.threadId}
      AND f.installation=${owner.environmentId} AND f.redeemed_by=o.session_id AND f.consumed=o.redeemed
      ${chosen} ORDER BY s.created_at DESC,s.rowid DESC LIMIT 1
  `;
  return study ?? null;
});

type RevisionRow = Record<string, string | number | null>;

// The requested view is part of the token, so a compact read never hides an expanded one.
const revisionOf = (
  input: typeof AgentStudyGetInput.Type,
  state: Parameters<typeof canonicalJson>[0],
) =>
  sha256Hex(
    canonicalJson({
      include: input.include?.includes("full") ? ["full"] : [...new Set(input.include)].sort(),
      since: input.since === undefined ? null : Date.parse(input.since),
      state,
    }),
  ).slice(0, 16);

const studyRevision = Effect.fn("ResearchStudyAgent.revision")(function* (
  studyRow: StudyRow,
  balance: RevisionRow,
  input: typeof AgentStudyGetInput.Type,
) {
  const sql = yield* SqlClient.SqlClient;
  const studyId = studyRow.study_id;
  // Progress and output change without a timestamp until the run finishes.
  const runs = yield* sql<RevisionRow>`
    SELECT run_id, status, execution, exit_code, baseline_value, condition_value, follow_up_value,
      unit, reserved, spent, transport_note, workspace_dir, started_at, finished_at,
      CASE WHEN finished_at IS NULL THEN live_progress_json END AS progress,
      CASE WHEN finished_at IS NULL THEN stdout_tail END AS stdout,
      CASE WHEN finished_at IS NULL THEN stderr_tail END AS stderr
    FROM research_study_runs WHERE study_id=${studyId} ORDER BY run_id
  `;
  const questions = yield* sql<RevisionRow>`
    SELECT question_id, status, updated_at FROM research_questions_v2
    WHERE study_id=${studyId} ORDER BY question_id
  `;
  const journal = yield* sql<RevisionRow>`
    SELECT entry_id, (SELECT count(*) FROM research_study_entries WHERE study_id=${studyId}) AS total
    FROM research_study_entries WHERE study_id=${studyId} ORDER BY rowid DESC LIMIT 1
  `;
  const targets = yield* sql<RevisionRow>`
    SELECT target_id, label, mode, enrollment_generation, enrollment_digest, config_json
    FROM research_study_targets WHERE project_id=${studyRow.project_id}
      AND target_id IN (SELECT value FROM json_each(${studyRow.allowed_targets_json}))
    ORDER BY target_id
  `;
  const report = yield* sql<RevisionRow>`
    SELECT max(version) AS version FROM research_report_versions WHERE report_id=${studyRow.report_id}
  `;
  return revisionOf(input, {
    study: { ...studyRow },
    balance,
    runs,
    questions,
    journal,
    targets,
    report,
  });
});

export const agentStudyGet = Effect.fn("ResearchStudyAgent.get")(function* (
  owner: AgentOwner,
  input: typeof AgentStudyGetInput.Type = {},
) {
  const sql = yield* SqlClient.SqlClient;
  const studyRow = yield* agentCurrentStudy(owner, input.studyId);
  if (!studyRow) {
    const revision = revisionOf(input, null);
    if (input.ifRevision === revision) return unchangedStudy(revision, null);
    return yield* decodeBrief({
      revision,
      study: null,
      account: null,
      coordinator: {
        mode: "local",
        status: "active",
        epoch: 0,
        message: coordinatorMessageFor("local", "active", "en"),
      },
      targets: [],
      questions: [],
      runs: [],
      latestReportId: null,
      questionV2Supported: true,
    });
  }
  const scope = yield* decodeLedgerScope({
    projectId: studyRow.project_id,
    authorityId: studyRow.authority_id,
  });
  const ledger = yield* openTrustedJobLedger(scope);
  const balance = yield* ledger.balance();
  // Read before the brief: a write in between makes the next poll miss instead of hiding it.
  const revision = yield* studyRevision(studyRow, balance, input);
  if (input.ifRevision === revision)
    return unchangedStudy(revision, StudyKey.make(studyRow.study_id));
  const expand = (section: typeof studySection.Type) =>
    input.include?.includes("full") || input.include?.includes(section);
  const since = input.since === undefined ? undefined : Date.parse(input.since);
  const createdSince = since === undefined ? sql`` : sql`AND created_at >= ${since}`;
  const targetRows = yield* sql<TargetRow>`
    SELECT * FROM research_study_targets
    WHERE project_id=${owner.projectId}
      AND target_id IN (SELECT value FROM json_each(${studyRow.allowed_targets_json}))
    ${createdSince}
    ORDER BY created_at ASC, target_id ASC
  `;
  const account = yield* decodeAccount({
    authorityId: scope.authorityId,
    unit: balance.unit,
    capacity: balance.capacity,
    spent: balance.spent,
    held: balance.held,
    uncertain: balance.uncertain,
    available: balance.available,
    enforcementNote: enforcementNote(studyRow.locale),
  });
  const entries = yield* sql<{ body: string }>`
    SELECT body FROM research_study_entries WHERE study_id=${studyRow.study_id} ${createdSince}
    ORDER BY rowid DESC ${expand("journal") ? sql`` : sql`LIMIT 3`}
  `;
  const journal = yield* Effect.forEach(entries.toReversed(), ({ body }) =>
    decodeJournalEntry(body),
  );
  const questionRows = yield* sql<QuestionRow>`
    SELECT * FROM research_questions_v2 WHERE study_id=${studyRow.study_id}
    ${expand("questions") ? sql`` : sql`AND status IN ('open','hold')`}
    ${since === undefined ? sql`` : sql`AND updated_at >= ${since}`}
    ORDER BY created_at DESC, rowid DESC
  `;
  const runFilter = sql`WHERE study_id=${studyRow.study_id}
    ${since === undefined ? sql`` : sql`AND coalesce(finished_at,started_at) >= ${since}`}
    ORDER BY started_at DESC, rowid DESC`;
  const runs = expand("runs")
    ? yield* Effect.forEach(
        yield* sql<RunRow>`SELECT * FROM research_study_runs ${runFilter}`,
        toRunModel,
      )
    : (yield* sql`
      SELECT run_id AS runId, status, condition_label AS conditionLabel, baseline_value AS baselineValue,
        condition_value AS conditionValue, unit, started_at AS startedAt, target_id AS targetId,
        exit_code AS exitCode, finished_at AS finishedAt, substr(stdout_tail,-192) AS stdoutTail,
        substr(stderr_tail,-192) AS stderrTail FROM research_study_runs ${runFilter}
    `).map((row, index) => (index === 0 ? row : Struct.pick(row, summaryKeys)));
  const study = yield* toStudyModel(studyRow);
  const targets = yield* Effect.forEach(targetRows, toTargetSpec);
  const questions = yield* Effect.forEach(questionRows, toQuestionModel);
  return yield* decodeBrief({
    revision,
    study,
    account,
    coordinator: {
      mode: study.coordinatorMode,
      status: study.coordinatorStatus,
      epoch: study.coordinatorEpoch,
      message: coordinatorMessageFor(
        study.coordinatorMode,
        study.coordinatorStatus,
        studyRow.locale,
      ),
    },
    questions,
    runs,
    journal: expand("journal")
      ? journal
      : journal.map(({ source, ...entry }) => ({
          ...entry,
          text: entry.text.length > 160 ? entry.text.slice(0, 159) + "…" : entry.text,
          ...(source ? { source: source.slice(0, 80).trim() } : {}),
        })),
    targets: expand("targets") ? targets : targets.map(Struct.pick(targetKeys)),
    latestReportId: study.reportId,
    questionV2Supported: true,
  });
}, Effect.mapError(toResearchError));

export const agentStudyProposePlan = Effect.fn("ResearchStudyAgent.proposePlan")(function* (
  owner: AgentOwner,
  input: typeof AgentStudyProposePlanInput.Type,
) {
  const sql = yield* SqlClient.SqlClient;
  const studyRow = yield* agentCurrentStudy(owner, input.studyId);
  if (!studyRow) {
    return yield* new ResearchError({
      reason: "not_found",
      message: "No active study found in this project.",
    });
  }
  const allowedTargets = yield* decodeAllowed(studyRow.allowed_targets_json);
  const scope = yield* decodeLedgerScope({
    projectId: studyRow.project_id,
    authorityId: studyRow.authority_id,
  });
  const balance = yield* (yield* openTrustedJobLedger(scope)).balance();
  const normalizedOptions = yield* decodeQuestionOptions(
    input.choices.map((opt) => ({
      id: opt.id,
      label: opt.label,
      rationale: opt.rationale,
      resourceImpact: opt.resourceImpact,
      uncertainty: opt.uncertainty ?? "",
      recommended: opt.recommended ?? false,
      evidenceRef: null,
      purpose: opt.purpose ?? "exploration",
      amount: opt.amount,
      targetId: opt.targetId,
      commandOverride: opt.commandOverride ?? null,
      conditionLabel: opt.conditionLabel,
    })),
  );
  for (const opt of normalizedOptions) {
    if (!allowedTargets.includes(opt.targetId)) {
      return yield* new ResearchError({
        reason: "invalid",
        message: `Target ${opt.targetId} is outside the study's allowed targets.`,
      });
    }
    if (opt.amount > balance.available) {
      return yield* new ResearchError({
        reason: "invalid",
        message: `Option ${opt.id} requests ${opt.amount}, exceeding available budget (${balance.available}).`,
      });
    }
  }
  const now = (yield* DateTime.now).epochMilliseconds;
  const questionId = "q2_" + (yield* randomUuidV4);
  const kind = input.kind ?? "direction_change";
  const summary = input.summary ?? "";
  yield* sql.withTransaction(
    Effect.gen(function* () {
      // Reserve the transition before replacing any pending decision.
      const claimed = yield* sql`
        UPDATE research_studies SET updated_at=${now}
        WHERE study_id=${studyRow.study_id} AND status='awaiting_plan' AND expires_at>${now}
        AND NOT EXISTS (
          SELECT 1 FROM research_study_runs WHERE study_id=${studyRow.study_id}
          AND status IN ('queued','running','unknown','cancel_requested')
        ) RETURNING study_id
      `;
      if (!claimed.length)
        return yield* new ResearchError({
          reason: "state_conflict",
          message: "This study is not awaiting a new plan.",
        });
      yield* sql`
        UPDATE research_questions_v2
        SET status='superseded', updated_at=${now}
        WHERE study_id=${studyRow.study_id} AND status IN ('open','hold')
      `;
      yield* sql`
        INSERT INTO research_questions_v2(
          question_id, study_id, project_id, authority_id,
          decision_id, challenge_id, proposal_digest, proposal_json,
          kind, question, summary, options_json,
          status, chosen_option_id, free_text_answer, grant_id, reserved_amount,
          created_at, updated_at
        ) VALUES (
          ${questionId}, ${studyRow.study_id}, ${studyRow.project_id}, ${studyRow.authority_id},
          NULL, NULL, NULL, NULL,
          ${kind}, ${input.question}, ${summary}, ${canonicalJson(normalizedOptions)},
          'open', NULL, NULL, NULL, NULL,
          ${now}, ${now}
        )
      `;
    }),
  );
  const [created] = yield* sql<QuestionRow>`
    SELECT * FROM research_questions_v2 WHERE question_id=${questionId}
  `;
  if (!created) {
    return yield* new ResearchError({ reason: "storage", message: "Proposed plan was not saved." });
  }
  return (yield* toQuestionModel(created)) satisfies ResearchQuestionV2;
}, Effect.mapError(toResearchError));

export const agentStudyRecordMetrics = Effect.fn("ResearchStudyAgent.recordMetrics")(function* (
  owner: AgentOwner,
  input: typeof AgentStudyRecordMetricsInput.Type,
) {
  const research = yield* ResearchService;
  const studyRow = yield* agentCurrentStudy(owner, input.studyId);
  if (!studyRow) {
    return yield* new ResearchError({
      reason: "not_found",
      message: "No active study found in this project.",
    });
  }
  const unit = input.unit ?? studyRow.metric_unit;
  const unitsComparable = unit.trim().toLowerCase() === studyRow.metric_unit.trim().toLowerCase();
  const samples =
    input.samples && input.samples.length > 0 ? input.samples : [input.conditionValue];
  const sampleCount = samples.length;
  const mean = samples.reduce((sum, n) => sum + n, 0) / sampleCount;
  const stdDev =
    sampleCount >= 2
      ? Math.sqrt(samples.reduce((sum, n) => sum + (n - mean) ** 2, 0) / (sampleCount - 1))
      : null;
  const delta = Number((input.conditionValue - input.baselineValue).toFixed(6));
  const assessment: "supported" | "contradicted" | "inconclusive" =
    !unitsComparable || delta === 0
      ? "inconclusive"
      : (studyRow.metric_direction === "lower_is_better" ? delta < 0 : delta > 0)
        ? "supported"
        : "contradicted";
  const now = (yield* DateTime.now).epochMilliseconds;
  const entryId = StudyKey.make("metric_" + (yield* randomUuidV4).slice(0, 12));
  const statsSuffix =
    stdDev !== null
      ? ` (n=${sampleCount}, sd=${Number(stdDev.toFixed(4))})`
      : ` (n=${sampleCount})`;
  const text = [
    `${input.conditionLabel}: ${studyRow.metric}=${input.conditionValue} ${unit} vs baseline ${input.baselineValue} ${studyRow.metric_unit} (delta ${delta >= 0 ? "+" : ""}${delta})${statsSuffix} [${assessment}]`,
    input.summary?.trim() ? input.summary.trim() : null,
  ]
    .filter((part): part is string => part !== null)
    .join(" · ")
    .slice(0, 2000);
  yield* writeEntry(studyRow.study_id, {
    entryId,
    kind: "observation",
    text,
    source: `agent-run:${owner.runId}`,
    createdAt: now,
  });
  yield* research
    .evidenceLinkRun({
      projectId: owner.projectId,
      threadId: owner.threadId,
      runId: owner.runId,
      note: text.slice(0, 500),
    })
    .pipe(Effect.ignore);
  return {
    studyId: StudyKey.make(studyRow.study_id),
    entryId,
    metric: studyRow.metric,
    unit,
    unitsComparable,
    baselineValue: input.baselineValue,
    conditionValue: input.conditionValue,
    delta,
    sampleCount,
    stdDev: stdDev === null ? null : Number(stdDev.toFixed(6)),
    assessment,
  } satisfies typeof AgentStudyRecordMetricsResult.Type;
}, Effect.mapError(toResearchError));

export const agentStudyJournalAdd = Effect.fn("ResearchStudyAgent.journalAdd")(function* (
  owner: AgentOwner,
  input: typeof AgentStudyJournalAddInput.Type,
) {
  const studyRow = yield* agentCurrentStudy(owner, input.studyId);
  if (!studyRow) {
    return yield* new ResearchError({
      reason: "not_found",
      message: "No active study found in this project.",
    });
  }
  const now = (yield* DateTime.now).epochMilliseconds;
  const entryId = StudyKey.make("entry_" + (yield* randomUuidV4).slice(0, 12));
  if (input.runId !== undefined) {
    const sql = yield* SqlClient.SqlClient;
    const [run] =
      yield* sql`SELECT 1 FROM research_study_runs WHERE run_id=${input.runId} AND study_id=${studyRow.study_id}`;
    if (!run)
      return yield* new ResearchError({
        reason: "invalid",
        message: "Run unavailable in this study.",
      });
  }
  const entry: ResearchStudyEntry = {
    entryId,
    kind: input.kind,
    text: input.text,
    source: (`agent-run:${owner.runId}` + (input.citation ? " · " + input.citation : ""))
      .slice(0, 500)
      .trim(),
    ...(input.runId === undefined ? {} : { runId: input.runId }),
    createdAt: now,
  };
  yield* writeEntry(studyRow.study_id, entry);
  return entry;
}, Effect.mapError(toResearchError));

export const agentStudyDraftSetup = Effect.fn("ResearchStudyAgent.draftSetup")(function* (
  owner: { readonly projectId: ProjectId; readonly threadId: ThreadId },
  input: typeof AgentStudyDraftSetupInput.Type,
) {
  const workspaceMode = input.workspaceMode ?? "worktree";
  const samples = input.samples ?? "3";
  const sql = yield* SqlClient.SqlClient;
  // Keep a single copy of the commands. The project default points to the source thread.
  const saved = yield* sql.withTransaction(
    Effect.gen(function* () {
      const draft = yield* setWorkspaceState({
        projectId: owner.projectId,
        kind: "setup_draft",
        scopeKey: owner.threadId,
        payloadJson: canonicalJson({
          ...(input.question?.trim() ? { question: input.question.trim() } : {}),
          hypothesis: input.hypothesis.trim(),
          metric: input.metric.trim(),
          metricUnit: input.metricUnit.trim(),
          metricDirection: input.metricDirection,
          baselineCommand: input.baselineCommand.trim(),
          experimentCommand: input.experimentCommand.trim(),
          followUpCommand: input.followUpCommand?.trim() ?? "",
          workspaceMode,
          samples,
          aiRationale: input.rationale?.trim() ?? "",
          aiAssumptions: input.assumptions ?? [],
        }),
      });
      yield* setWorkspaceState({
        projectId: owner.projectId,
        kind: "setup_draft",
        payloadJson: canonicalJson({ threadId: owner.threadId }),
      });
      return draft;
    }),
  );
  return {
    saved: true,
    updatedAt: saved.updatedAt ?? (yield* DateTime.now).epochMilliseconds,
    hypothesis: input.hypothesis.trim(),
    metric: input.metric.trim(),
    metricUnit: input.metricUnit.trim(),
    workspaceMode,
    samples,
  } satisfies typeof AgentStudyDraftSetupResult.Type;
}, Effect.mapError(toResearchError));
