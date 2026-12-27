import {
  EXPERIMENT_LOG_MAX_ENTRIES_PER_PROJECT,
  ResearchError,
  StudyKey,
  type ResearchQuestionV2Option,
  type ResearchReportId,
} from "@ntpo/contracts";
import * as HostProcess from "@ntpo/shared/HostProcess";
import { canonicalJson, sha256Hex } from "@ntpo/shared/researchDirectionContext";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as SqlClient from "effect/sql/SqlClient";
import { owned, type Person } from "./ResearchAllocationOwner.ts";
import { openTrustedJobLedger } from "./ResearchJobLedger.ts";
import { AdmissionReceipt, isTerminal } from "./researchJobLedgerModel.ts";
import { nowIso } from "./researchRows.ts";
import { publishStudyRevision, studyReportTitle } from "./ResearchStudyReports.ts";
import {
  decodeAllowed,
  decodeLedgerScope,
  decodeQuestionOptions,
  decodeTargetConfig,
  nowMs,
  toTargetSpec,
  type QuestionRow,
  type RunRow,
  type StudyRow,
  type TargetRow,
} from "./researchStudyFlowModel.ts";
import {
  cancelScript,
  installScript,
  isStudyDirectory,
  metricKeyFor,
  parseStatus,
  statusScript,
  type ChainRoot,
  type ChainStatus,
  type ChainStep,
  type ChainStepState,
} from "./studyRuns/chainScript.ts";
import { decideNext } from "./studyRuns/nextDecision.ts";
import { DEFAULT_NEED, place } from "./studyRuns/placement.ts";
import type { StudyLocale } from "./studyRuns/studyCopy.ts";
import { liveProgress } from "./studyRuns/liveProgress.ts";
import {
  buildMaterial,
  convertUnit,
  evaluateRun,
  STEP_LABEL,
  type RunFacts,
} from "./studyRuns/studyChecks.ts";
import {
  decodeVerdict,
  judgeProgram,
  ledgerCharge,
  type JudgeInput,
  type Verdict,
} from "./studyRuns/studyJudge.ts";
import { runOnTarget, type TransportTarget } from "./studyRuns/studyTransport.ts";

export const REMOTE_RUN_ROOT = ".ntpo/research-runs";
const ACTIVE = ["queued", "running", "unknown", "cancel_requested"] as const;
const decodeReceipt = Schema.decodeEffect(Schema.fromJsonString(AdmissionReceipt));
const RunCommands = Schema.Struct({
  baseline: Schema.String,
  condition: Schema.String,
  followUp: Schema.NullOr(Schema.String),
  samples: Schema.optionalKey(Schema.Number),
  purpose: Schema.Literals(["exploration", "replication"]),
  recipeDigest: Schema.String,
});
const decodeCommands = Schema.decodeEffect(Schema.fromJsonString(RunCommands));
const reconcileLock = Semaphore.makeUnsafe(1);
const reconciledInProcess = new Set<string>();

export const studyPlacement = Effect.fn("ResearchStudyRuns.placement")(function* (input: {
  readonly projectId: string;
  readonly studyId: string | null;
  readonly allowed: readonly string[];
  readonly policy: StudyRow["policy"];
  readonly amount: number;
  readonly available: number;
  readonly locale: StudyLocale;
}) {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql<TargetRow>`
    SELECT * FROM research_study_targets WHERE project_id=${input.projectId} AND target_id IN ${sql.in(input.allowed)} ORDER BY created_at ASC, target_id ASC
  `;
  const busy = yield* sql<{ target_id: string; study_id: string; n: number }>`
    SELECT target_id, study_id, COUNT(*) AS n FROM research_study_runs
    WHERE project_id=${input.projectId} AND status IN ${sql.in(ACTIVE)}
    GROUP BY target_id, study_id
  `;
  const candidates = [];
  for (const row of rows) {
    const target = yield* toTargetSpec(row);
    const mine = busy.filter((b) => b.target_id === row.target_id);
    candidates.push({
      target,
      active: mine.reduce((n, b) => n + b.n, 0),
      studyActive: mine.filter((b) => b.study_id === input.studyId).reduce((n, b) => n + b.n, 0),
    });
  }
  return place(
    input.policy,
    candidates,
    { ...DEFAULT_NEED, amount: input.amount, available: input.available },
    input.locale,
  );
});

export const isPresentCoordinator = (mode: StudyRow["coordinator_mode"]) => mode !== "absent";
export const awaitsReconcile = (studyId: string) => !reconciledInProcess.has(studyId);

const chainRoot = (mode: "local" | "ssh", localRoot: string): ChainRoot =>
  mode === "local"
    ? { kind: "absolute", path: localRoot }
    : { kind: "home", relative: REMOTE_RUN_ROOT };

const loadTarget = Effect.fn("ResearchStudyRuns.loadTarget")(function* (
  projectId: string,
  targetId: string,
) {
  const sql = yield* SqlClient.SqlClient;
  const [row] = yield* sql<TargetRow>`
    SELECT * FROM research_study_targets WHERE project_id=${projectId} AND target_id=${targetId}
  `;
  if (!row)
    return yield* new ResearchError({
      reason: "not_found",
      message: "Study target is not enrolled.",
    });
  const cfg = yield* decodeTargetConfig(row.config_json);
  const transport: TransportTarget = {
    mode: row.mode,
    sshHost: cfg.sshHost,
    sshPort: cfg.sshPort,
    sshConfigFile: cfg.sshConfigFile ?? null,
  };
  return { row, cfg, transport };
});

const randomTag = () =>
  "NTPO_" +
  Buffer.from(crypto.getRandomValues(new Uint8Array(8)))
    .toString("hex")
    .toUpperCase();

export interface NewRunInput {
  readonly study: StudyRow;
  readonly questionId: string;
  readonly runId: string;
  readonly option: ResearchQuestionV2Option;
  readonly target: TargetRow;
  readonly receipt: typeof AdmissionReceipt.Type;
  readonly placementReason: string;
  readonly placementJson: string | null;
  readonly purpose: "exploration" | "replication";
  readonly recipeDigest: string;
  readonly now: number;
}

// Samples join the recipe only when an option overrides them, so existing recipe digests hold.
export function effectiveCommands(study: StudyRow, option: ResearchQuestionV2Option) {
  const condition = option.commandOverride ?? study.experiment_command;
  return {
    baseline: study.baseline_command,
    condition,
    followUp:
      option.purpose !== "replication" &&
      !option.skipFollowUp &&
      study.follow_up_command !== condition
        ? study.follow_up_command
        : null,
    ...(option.samplesOverride ? { samples: option.samplesOverride } : {}),
  };
}

const runSamples = (study: StudyRow, commands: { readonly samples?: number }) =>
  commands.samples ?? study.samples ?? 1;

export const createStudyRun = Effect.fn("ResearchStudyRuns.create")(function* (input: NewRunInput) {
  const sql = yield* SqlClient.SqlClient;
  const commands = canonicalJson({
    ...effectiveCommands(input.study, input.option),
    purpose: input.purpose,
    recipeDigest: input.recipeDigest,
  });
  yield* sql`
    INSERT INTO research_study_runs(
      run_id, study_id, project_id, authority_id, question_id, job_id, attempt_id, dispatch_id,
      operation_key, target_id, target_mode, policy, placement_reason, condition_label, command,
      invocation, workspace_dir, status, execution, started_at, receipt_json, reserved, placement_json,
      transport_note
    ) VALUES (
      ${input.runId}, ${input.study.study_id}, ${input.study.project_id}, ${input.study.authority_id},
      ${input.questionId}, ${input.receipt.jobId}, ${input.receipt.attemptId}, ${input.receipt.dispatchId},
      ${input.receipt.operationKey}, ${input.target.target_id}, ${input.target.mode}, ${input.study.policy},
      ${input.placementReason.slice(0, 500)}, ${input.option.conditionLabel}, ${commands},
      NULL, NULL, 'queued', 'not_started', ${input.now}, ${canonicalJson(input.receipt)},
      ${input.option.amount}, ${input.placementJson}, 'queued'
    )
    ON CONFLICT(question_id) DO NOTHING
  `;
  const [row] =
    yield* sql<RunRow>`SELECT * FROM research_study_runs WHERE question_id=${input.questionId}`;
  if (!row)
    return yield* new ResearchError({ reason: "storage", message: "Study run was not stored." });
  return row;
});

const observe = Effect.fn("ResearchStudyRuns.observe")(function* (
  run: RunRow,
  kind: "running" | "completed" | "stopped" | "never_started",
  cumulative: number,
) {
  const sql = yield* SqlClient.SqlClient;
  const scope = yield* decodeLedgerScope({
    projectId: run.project_id,
    authorityId: run.authority_id,
  });
  const ledger = yield* openTrustedJobLedger(scope);
  const receipt = yield* decodeReceipt(run.receipt_json ?? "");
  const [prior] = yield* sql<{ sequence: number }>`
    SELECT sequence FROM research_job_observations
    WHERE attempt_id=${run.attempt_id} AND receipt_key=${kind}
  `;
  const sequence = prior?.sequence ?? run.observation_seq + 1;
  yield* ledger.observeTrusted(receipt, {
    binding: receipt,
    receiptKey: kind,
    sequence,
    kind,
    unit: (yield* ledger.balance()).unit,
    cumulative,
    proofDigest: sha256Hex(canonicalJson({ run: run.run_id, kind, cumulative })),
  });
  yield* sql`UPDATE research_study_runs SET observation_seq=MAX(observation_seq,${sequence}) WHERE run_id=${run.run_id}`;
});

export const localStudyWorkDir = Effect.fn("ResearchStudyRuns.localWorkDir")(function* (
  localRoot: string,
  study: StudyRow,
) {
  const windows = yield* HostProcess.isWindows;
  const usesProject = study.workspace_mode === "worktree" || study.workspace_mode === "project_cwd";
  const sql = yield* SqlClient.SqlClient;
  const [project] = usesProject
    ? yield* sql<{ workspace_root: string }>`
        SELECT workspace_root FROM projection_projects WHERE project_id=${study.project_id}
      `
    : [];
  if (
    !isStudyDirectory(localRoot, windows) ||
    (usesProject && (!project || !isStudyDirectory(project.workspace_root, windows)))
  ) {
    return yield* new ResearchError({
      reason: "invalid",
      message:
        study.locale === "ko"
          ? "로컬 연구에는 절대 경로가 필요합니다. Windows에서는 드라이브 문자로 시작하는 폴더를 선택해 주세요."
          : "Local studies require absolute paths. On Windows, choose a folder with a drive letter.",
    });
  }
  return project?.workspace_root;
});

const dispatchQueuedRun = Effect.fn("ResearchStudyRuns.dispatch")(function* (
  localRoot: string,
  run: RunRow,
  study: StudyRow,
) {
  const sql = yield* SqlClient.SqlClient;
  const scope = yield* decodeLedgerScope({
    projectId: run.project_id,
    authorityId: run.authority_id,
  });
  if (!(yield* decodeAllowed(study.allowed_targets_json)).includes(run.target_id))
    return yield* new ResearchError({ reason: "invalid", message: "Target is not approved." });
  const workDir =
    run.target_mode === "local" ? yield* localStudyWorkDir(localRoot, study) : undefined;
  const ledger = yield* openTrustedJobLedger(scope);
  const receipt = yield* decodeReceipt(run.receipt_json ?? "");
  const claim = yield* ledger.claim(receipt);
  if (claim._tag !== "submit") return;
  const commands = yield* decodeCommands(run.command);
  const { row: target, transport } = yield* loadTarget(run.project_id, run.target_id);
  const judge =
    study.coordinator_mode === "ssh" && run.target_mode === "ssh"
      ? {
          program: judgeProgram(),
          input: canonicalJson({
            epoch: study.coordinator_epoch,
            metricKey: metricKeyFor(study.metric),
            facts: (yield* factsFor(study, run, target.label)).facts,
            runTargetId: run.target_id,
            conditionCommand: commands.condition,
            available: (yield* ledger.balance()).available,
            otherTarget: yield* otherAllowedTarget(study, run.target_id),
          } satisfies JudgeInput),
        }
      : undefined;
  const steps: ChainStep[] = [
    { index: 1, command: commands.baseline },
    { index: 2, command: commands.condition },
    ...(commands.followUp ? [{ index: 3 as const, command: commands.followUp }] : []),
  ];
  const root = chainRoot(run.target_mode, localRoot);
  const limit = study.budget_unit === "cpu_ms" ? run.reserved : Number.MAX_SAFE_INTEGER;
  const workspaceMode = study.workspace_mode ?? "sandbox";
  const workspace =
    root.kind === "absolute"
      ? root.path + "/" + run.run_id
      : "~/" + root.relative + "/" + run.run_id;
  const installed = yield* Effect.try({
    try: () =>
      installScript(
        {
          runId: run.run_id,
          root,
          steps,
          limit,
          metricKey: metricKeyFor(study.metric),
          workspaceMode,
          workDir,
          samples: runSamples(study, commands),
          judge,
        },
        randomTag(),
      ),
    catch: (cause) =>
      new ResearchError({
        reason: "invalid",
        message: cause instanceof Error ? cause.message : "Invalid run.",
      }),
  });
  const result = yield* runOnTarget(transport, installed);
  if (result.ok && /ntpo-install (launched|existing)/u.test(result.stdout)) {
    yield* sql`
      UPDATE research_study_runs
      SET status='running', execution='running', invocation=${run.run_id}, workspace_dir=${workspace},
          transport_note=${"dispatched"}
      WHERE run_id=${run.run_id}
    `;
    yield* observe({ ...run, status: "running" }, "running", 0);
    return;
  }
  yield* sql`
    UPDATE research_study_runs
    SET status='unknown', execution='unknown', workspace_dir=${workspace},
        transport_note=${("start_unconfirmed|" + (result.ok ? result.stdout.trim() : result.reason)).slice(0, 300)}
    WHERE run_id=${run.run_id}
  `;
});

export const dispatchStudyRun = Effect.fn("ResearchStudyRuns.dispatchAuthorized")(function* (
  localRoot: string,
  run: RunRow,
  study: StudyRow,
  person: Person,
) {
  const fresh = yield* currentRunStudy(run, person, false);
  if (
    !fresh ||
    fresh.study_id !== study.study_id ||
    fresh.status === "paused" ||
    fresh.status === "declined"
  )
    return;
  yield* dispatchQueuedRun(localRoot, run, fresh);
}, reconcileLock.withPermits(1));

const factsFor = Effect.fn("ResearchStudyRuns.facts")(function* (
  study: StudyRow,
  run: RunRow,
  targetLabel: string,
) {
  const commands = yield* decodeCommands(run.command);
  return {
    commands,
    facts: {
      locale: study.locale,
      runId: run.run_id,
      attemptId: run.attempt_id,
      hypothesis: study.hypothesis,
      metric: study.metric,
      metricUnit: study.metric_unit,
      metricDirection: study.metric_direction,
      conditionLabel: run.condition_label,
      purpose: commands.purpose,
      recipeDigest: commands.recipeDigest,
      reserved: run.reserved,
      budgetUnit: study.budget_unit,
      hasFollowUp: commands.followUp !== null,
      targetLabel,
      placementReason: run.placement_reason,
      samples: runSamples(study, commands),
      workspaceMode: study.workspace_mode ?? "sandbox",
    } satisfies RunFacts,
  };
});

const publishRunReport = Effect.fn("ResearchStudyRuns.publish")(function* (
  study: StudyRow,
  run: RunRow,
  material: unknown,
  evidence: unknown,
) {
  const sql = yield* SqlClient.SqlClient;
  const scope = yield* decodeLedgerScope({
    projectId: study.project_id,
    authorityId: study.authority_id,
  });
  const [question] =
    yield* sql<QuestionRow>`SELECT * FROM research_questions_v2 WHERE question_id=${run.question_id}`;
  if (!question?.challenge_id) return null;
  const reportId = study.report_id as ResearchReportId | null;
  const [head] = reportId
    ? yield* sql<{ version: number; digest: string }>`
        SELECT version, digest FROM research_study_revisions
        WHERE report=${reportId} AND authority=${study.authority_id} ORDER BY version DESC LIMIT 1`
    : [];
  const published = yield* publishStudyRevision(
    scope,
    question.challenge_id,
    material,
    evidence,
    reportId && head ? { reportId, version: head.version, digest: head.digest } : undefined,
  );
  if (!reportId)
    yield* sql`UPDATE research_studies SET report_id=${published.shell.reportId} WHERE study_id=${study.study_id}`;
  return published.shell.reportId;
});

const openNextQuestion = Effect.fn("ResearchStudyRuns.openNext")(function* (
  study: StudyRow,
  run: RunRow,
  decision: ReturnType<typeof decideNext>,
  now: number,
) {
  const sql = yield* SqlClient.SqlClient;
  const options = yield* decodeQuestionOptions(decision.options);
  const questionId = "q2_next_" + sha256Hex(run.run_id).slice(0, 32);
  yield* sql`
    UPDATE research_questions_v2 SET status='superseded', updated_at=${now}
    WHERE study_id=${study.study_id} AND status IN ('open','hold') AND question_id<>${questionId}
  `;
  yield* sql`
    INSERT INTO research_questions_v2(
      question_id, study_id, project_id, authority_id, decision_id, challenge_id, proposal_digest,
      proposal_json, kind, question, summary, options_json, status, chosen_option_id, free_text_answer,
      grant_id, reserved_amount, created_at, updated_at
    ) VALUES (
      ${questionId}, ${study.study_id}, ${study.project_id}, ${study.authority_id}, NULL, NULL, NULL,
      NULL, ${decision.kind}, ${decision.question.slice(0, 500)}, ${decision.summary.slice(0, 1500)},
      ${canonicalJson(options)}, 'open', NULL, NULL, NULL, NULL, ${now}, ${now}
    )
    ON CONFLICT(question_id) DO NOTHING
  `;
  yield* sql`UPDATE research_studies SET status='awaiting_plan', updated_at=${now} WHERE study_id=${study.study_id}`;
});

interface RunTarget {
  readonly id: string;
  readonly label: string;
  readonly mode: "local" | "ssh";
  readonly sshHost: string | null;
}

const toRunTarget = ({ row, cfg }: Effect.Success<ReturnType<typeof loadTarget>>): RunTarget => ({
  id: row.target_id,
  label: row.label,
  mode: row.mode,
  sshHost: row.mode === "ssh" ? cfg.sshHost : null,
});

// The status script reads at most this many bytes of each file, and only the tail of stdout.
const CAPTURE_LIMIT = { metricsJson: 16384, samplesJsonl: 32768, stdout: 4096 } as const;

const stepArtifacts = (step: ChainStepState | null) =>
  Object.fromEntries(
    (["metricsJson", "samplesJsonl", "stdout"] as const).flatMap((name) => {
      const text = step?.[name];
      if (!text) return [];
      const byteLength = Buffer.byteLength(text);
      return [
        [
          name,
          {
            sha256: sha256Hex(text),
            byteLength,
            ...(byteLength >= CAPTURE_LIMIT[name] ? { atCaptureLimit: true } : {}),
          },
        ],
      ];
    }),
  );

const stepSummary = (
  status: ChainStatus,
  overrun: boolean,
  target: RunTarget,
  recipeDigest: string,
) =>
  canonicalJson({
    steps: ([1, 2, 3] as const).map((n) => {
      const step = status.steps[n];
      return {
        step: STEP_LABEL[n],
        state: step ? { code: step.code, wallMs: step.wallMs, cpuMs: step.cpuMs } : null,
      };
    }),
    overrun,
    followUpSkipped: status.followUpSkipped,
    targetId: target.id,
    targetLabel: target.label,
    targetMode: target.mode,
    ...(target.sshHost ? { sshHost: target.sshHost } : {}),
    recipeDigest,
    artifacts: {
      baseline: stepArtifacts(status.steps[1]),
      condition: stepArtifacts(status.steps[2]),
      follow_up: stepArtifacts(status.steps[3]),
    },
  });

const LOG_VERDICT = {
  supported: "success",
  contradicted: "failure",
  inconclusive: "hold",
  unassessed: "hold",
} as const;

const logSettledRun = Effect.fn("ResearchStudyRuns.logSettled")(function* (
  study: StudyRow,
  run: RunRow,
  judged: Pick<Verdict, "evaluation" | "material">,
  target: RunTarget,
  at: number,
) {
  const sql = yield* SqlClient.SqlClient;
  const [active] = yield* sql<{ total: number }>`
    SELECT count(*) AS total FROM research_experiment_log
    WHERE project_id=${run.project_id} AND deleted_at IS NULL
  `;
  if ((active?.total ?? 0) >= EXPERIMENT_LOG_MAX_ENTRIES_PER_PROJECT) {
    yield* Effect.logWarning("Experiment log is full; the settled run was not added.", {
      runId: run.run_id,
    });
    return;
  }
  const { assessment } = judged.evaluation;
  const settledAt = Option.map(DateTime.make(at), DateTime.formatIso);
  const createdAt = Option.isSome(settledAt) ? settledAt.value : yield* nowIso;
  yield* sql`
    INSERT INTO research_experiment_log ${sql.insert({
      entry_id: "exp_run_" + sha256Hex(run.run_id).slice(0, 24),
      project_id: run.project_id,
      revision: 1,
      verdict: LOG_VERDICT[assessment],
      do_not_retry: 0,
      title: studyReportTitle(study.hypothesis),
      hypothesis: study.hypothesis,
      change_text: run.condition_label,
      result: `${judged.material.interpretation} (${assessment})`,
      server_label: target.sshHost ? `${target.label} (${target.sshHost})` : target.label,
      study_id: run.study_id,
      run_id: run.run_id,
      created_at: createdAt,
      updated_at: createdAt,
    })}
    ON CONFLICT(entry_id) DO NOTHING
  `;
});

const otherAllowedTarget = Effect.fn("ResearchStudyRuns.otherTarget")(function* (
  study: StudyRow,
  runTargetId: string,
) {
  const sql = yield* SqlClient.SqlClient;
  const targets = yield* sql<TargetRow>`
    SELECT * FROM research_study_targets WHERE project_id=${study.project_id} AND target_id IN (SELECT value FROM json_each(${study.allowed_targets_json})) ORDER BY created_at ASC, target_id ASC
  `;
  for (const row of targets) {
    if ((yield* decodeTargetConfig(row.config_json)).allowed && row.target_id !== runTargetId)
      return { id: row.target_id, label: row.label };
  }
  return null;
});

const terminalOf = (evaluation: Verdict["evaluation"]) =>
  evaluation.outcome === "stopped" ? "stopped" : "completed";

const currentRunStudy = Effect.fn("ResearchStudyRuns.currentOwner")(function* (
  run: RunRow,
  person: Person,
  localOnly: boolean,
) {
  const sql = yield* SqlClient.SqlClient;
  const [study] =
    yield* sql<StudyRow>`SELECT * FROM research_studies WHERE study_id=${run.study_id}`;
  if (!study || !isPresentCoordinator(study.coordinator_mode)) return null;
  if (
    localOnly &&
    (study.coordinator_mode !== "local" || study.status === "paused" || study.status === "declined")
  )
    return null;
  if (study.project_id !== run.project_id || study.authority_id !== run.authority_id)
    return yield* new ResearchError({ reason: "not_found", message: "Study ownership changed." });
  const allocation = yield* owned(
    yield* decodeLedgerScope({ projectId: run.project_id, authorityId: run.authority_id }),
    person,
  );
  if (allocation.ownerId !== study.owner_session_id)
    return yield* new ResearchError({ reason: "not_found", message: "Study ownership changed." });
  return study;
});

const settle = Effect.fn("ResearchStudyRuns.settle")(function* (
  study: StudyRow,
  run: RunRow,
  judged: Omit<Verdict, "format" | "epoch" | "decidedAt">,
  target: RunTarget,
  at: number,
  note: string,
  person: Person,
  localOnly: boolean,
) {
  const sql = yield* SqlClient.SqlClient;
  return yield* sql.withTransaction(
    Effect.gen(function* () {
      const [freshRun] =
        yield* sql<RunRow>`SELECT * FROM research_study_runs WHERE run_id=${run.run_id}`;
      if (!freshRun || !(ACTIVE as ReadonlyArray<string>).includes(freshRun.status)) return;
      const current = yield* currentRunStudy(freshRun, person, localOnly);
      if (!current) return;
      const { status, evaluation } = judged;
      const last = status.steps[3] ?? status.steps[2] ?? status.steps[1];
      const settledStatus =
        evaluation.outcome === "stopped" || evaluation.outcome === "completed"
          ? evaluation.outcome
          : "failed";
      const { recipeDigest } = yield* decodeCommands(freshRun.command);
      const comparedUnit = judged.material.comparison.compatible
        ? evaluation.baselineUnit
        : study.metric_unit;
      // Readers of this row compare its values as study.metric_unit.
      const inMetricUnit = (value: number | null, unit: string | null | undefined) =>
        value === null
          ? null
          : (convertUnit(value, unit ?? study.metric_unit, study.metric_unit) ?? value);
      yield* sql`
    UPDATE research_study_runs
    SET status=${settledStatus},
        execution=${evaluation.outcome === "stopped" ? "failed" : evaluation.outcome},
        exit_code=${evaluation.exitCode},
        baseline_value=${inMetricUnit(evaluation.baseline, evaluation.baselineUnit)},
        condition_value=${inMetricUnit(evaluation.condition, evaluation.conditionUnit)},
        follow_up_value=${inMetricUnit(evaluation.followUp, comparedUnit)},
        unit=${study.metric_unit}, stdout_tail=${(last?.stdout ?? "").slice(-4096)},
        stderr_tail=${(last?.stderr ?? "").slice(-4096)},
        live_progress_json=NULL, metrics_json=${stepSummary(status, evaluation.overrun, target, recipeDigest)},
        checks_json=${canonicalJson(evaluation.checks)}, spent=${evaluation.spent}, finished_at=${at},
        transport_note=${note}
    WHERE run_id=${run.run_id}
  `;
      yield* publishRunReport(current, freshRun, judged.material, judged.evidence);
      yield* openNextQuestion(current, freshRun, judged.decision, at);
      if (settledStatus !== "stopped") yield* logSettledRun(current, freshRun, judged, target, at);
    }),
  );
});

const finalize = Effect.fn("ResearchStudyRuns.finalize")(function* (
  study: StudyRow,
  run: RunRow,
  status: ChainStatus,
  target: RunTarget,
  note: string,
  person: Person,
  localOnly: boolean,
) {
  const current = yield* currentRunStudy(run, person, localOnly);
  if (!current) return;
  const now = yield* nowMs;
  const { facts, commands } = yield* factsFor(study, run, target.label);
  const evaluation = evaluateRun(facts, status, metricKeyFor(study.metric));
  yield* observe(
    run,
    terminalOf(evaluation),
    ledgerCharge(study.budget_unit, evaluation.spent, run.reserved),
  );
  const scope = yield* decodeLedgerScope({
    projectId: study.project_id,
    authorityId: study.authority_id,
  });
  const balance = yield* (yield* openTrustedJobLedger(scope)).balance();
  const decision = decideNext({
    locale: study.locale,
    runTargetId: StudyKey.make(run.target_id),
    conditionLabel: run.condition_label,
    conditionCommand: commands.condition,
    reserved: run.reserved,
    remaining: balance.available,
    unit: study.budget_unit,
    currentSamples: facts.samples ?? 1,
    otherTarget: yield* otherAllowedTarget(study, run.target_id),
    evaluation,
  });
  const { material, evidence } = buildMaterial(facts, status, evaluation, decision.reportNext);
  yield* settle(
    study,
    run,
    { status, evaluation, decision, material, evidence },
    target,
    now,
    note,
    person,
    localOnly,
  );
});

const adoptVerdict = Effect.fn("ResearchStudyRuns.adopt")(function* (
  study: StudyRow,
  run: RunRow,
  verdict: Verdict,
  target: RunTarget,
  person: Person,
) {
  if (!(yield* currentRunStudy(run, person, false))) return;
  yield* observe(
    run,
    terminalOf(verdict.evaluation),
    ledgerCharge(study.budget_unit, verdict.evaluation.spent, run.reserved),
  );
  yield* settle(
    study,
    run,
    verdict,
    target,
    verdict.decidedAt,
    "checked_remote|" + verdict.decidedAt,
    person,
    false,
  );
});

const remoteVerdict = Effect.fn("ResearchStudyRuns.remoteVerdict")(function* (
  study: StudyRow,
  status: ChainStatus,
) {
  if (status.verdict === null) return { verdict: null, reason: "judge_missing" } as const;
  const decoded = yield* decodeVerdict(status.verdict).pipe(Effect.option);
  if (decoded._tag === "None") return { verdict: null, reason: "verdict_invalid" } as const;
  if (study.coordinator_mode !== "ssh" || decoded.value.epoch !== study.coordinator_epoch)
    return { verdict: null, reason: "coordinator_changed" } as const;
  return { verdict: decoded.value, reason: null } as const;
});

const reconcileRun = Effect.fn("ResearchStudyRuns.reconcileRun")(function* (
  localRoot: string,
  study: StudyRow,
  run: RunRow,
  person: Person,
  localOnly = false,
  expectedMode?: "local" | "ssh",
) {
  const sql = yield* SqlClient.SqlClient;
  if (run.status === "queued" || !(yield* currentRunStudy(run, person, localOnly))) return;
  const enrolled = yield* loadTarget(run.project_id, run.target_id);
  const { row: target, transport } = enrolled;
  const modeToVerify = expectedMode ?? (localOnly ? "local" : undefined);
  if (modeToVerify && (run.target_mode !== modeToVerify || target.mode !== modeToVerify)) {
    const transportNote = sql`CASE WHEN status='cancel_requested' THEN transport_note ELSE 'target_changed' END`;
    yield* sql`
      UPDATE research_study_runs
      SET status=CASE WHEN status='cancel_requested' THEN status ELSE 'unknown' END,
          execution=CASE WHEN status='cancel_requested' THEN execution ELSE 'unknown' END,
          transport_note=${transportNote}
      WHERE run_id=${run.run_id} AND status IN ('running','unknown','cancel_requested')
        AND NOT (transport_note IS ${transportNote} AND (
          status='cancel_requested' OR (status='unknown' AND execution='unknown')
        ))
    `;
    return;
  }
  const result = yield* runOnTarget(
    transport,
    statusScript({
      runId: run.run_id,
      root: chainRoot(run.target_mode, localRoot),
      metricKey: metricKeyFor(study.metric),
    }),
  );
  const parsed = result.ok ? parseStatus(result.stdout) : null;
  if (!parsed) {
    const reason = result.ok ? "unreadable status" : result.reason;
    yield* sql`
      UPDATE research_study_runs
      SET status=CASE WHEN status='cancel_requested' THEN status ELSE 'unknown' END,
          transport_note=${("disconnected|" + reason).slice(0, 300)}
      WHERE run_id=${run.run_id} AND status IN ('running','unknown','cancel_requested')
    `;
    return;
  }
  const { facts } = yield* factsFor(study, run, target.label);
  const evaluation = evaluateRun(facts, parsed, metricKeyFor(study.metric));
  if (evaluation.outcome === "running") {
    const progress = liveProgress(parsed, facts, metricKeyFor(study.metric));
    const current = parsed.steps[3] ?? parsed.steps[2] ?? parsed.steps[1];
    yield* sql`
      UPDATE research_study_runs
      SET status=CASE WHEN status='cancel_requested' THEN status ELSE 'running' END, execution='running',
          live_progress_json=${progress ? canonicalJson(progress) : null},
          stdout_tail=${(current?.stdout ?? "").slice(-4096)}, stderr_tail=${(current?.stderr ?? "").slice(-4096)},
          transport_note=${"running"}
      WHERE run_id=${run.run_id} AND status IN ('running','unknown','cancel_requested')
    `;
    return;
  }
  if (evaluation.outcome === "unknown") {
    yield* sql`
      UPDATE research_study_runs
      SET status=CASE WHEN status='cancel_requested' THEN status ELSE 'unknown' END, execution='unknown',
          transport_note=${parsed.present ? "supervisor_gone" : "workspace_absent"}
      WHERE run_id=${run.run_id} AND status IN ('running','unknown','cancel_requested')
    `;
    return;
  }
  if (!parsed.judged)
    return yield* finalize(study, run, parsed, toRunTarget(enrolled), "checked", person, localOnly);
  const remote = yield* remoteVerdict(study, parsed);
  if (remote.verdict)
    return yield* adoptVerdict(study, run, remote.verdict, toRunTarget(enrolled), person);
  yield* finalize(
    study,
    run,
    parsed,
    toRunTarget(enrolled),
    "checked_after_remote|" + remote.reason,
    person,
    localOnly,
  );
});

export const reconcileStudyRuns = Effect.fn("ResearchStudyRuns.reconcile")(function* (
  localRoot: string,
  studyId: string,
  person: Person,
) {
  return yield* reconcileLock.withPermits(1)(
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const [study] =
        yield* sql<StudyRow>`SELECT * FROM research_studies WHERE study_id=${studyId}`;
      if (!study || !isPresentCoordinator(study.coordinator_mode)) return;
      const runs = yield* sql<RunRow>`
        SELECT * FROM research_study_runs WHERE study_id=${studyId}
        AND status IN ${sql.in(ACTIVE)} ORDER BY started_at ASC
      `;
      for (const run of runs) {
        const fresh = yield* currentRunStudy(run, person, false);
        if (!fresh) continue;
        if (run.status === "queued") {
          if (fresh.status !== "paused" && fresh.status !== "declined")
            yield* dispatchQueuedRun(localRoot, run, fresh);
        } else yield* reconcileRun(localRoot, fresh, run, person);
      }
      const now = yield* nowMs;
      yield* sql`
        UPDATE research_studies
        SET coordinator_status=${study.coordinator_mode === "ssh" ? "ssh_active" : "active"}, updated_at=${now}
        WHERE study_id=${studyId} AND coordinator_status='reconciling'
      `;
      reconciledInProcess.add(studyId);
    }),
  );
});

export const observeLocalStudyRun = Effect.fn("ResearchStudyRuns.observeLocal")(function* (
  localRoot: string,
  runId: string,
  person: Person,
) {
  return yield* reconcileLock.withPermits(1)(
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const [run] = yield* sql<RunRow>`SELECT * FROM research_study_runs WHERE run_id=${runId}`;
      if (
        !run ||
        run.target_mode !== "local" ||
        run.status === "queued" ||
        !run.workspace_dir ||
        !(ACTIVE as ReadonlyArray<string>).includes(run.status)
      )
        return;
      const study = yield* currentRunStudy(run, person, true);
      if (study) yield* reconcileRun(localRoot, study, run, person, true, "local");
    }),
  );
});

export const observeSshStudyRun = Effect.fn("ResearchStudyRuns.observeSsh")(function* (
  localRoot: string,
  runId: string,
  person: Person,
) {
  return yield* reconcileLock.withPermits(1)(
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const [run] = yield* sql<RunRow>`SELECT * FROM research_study_runs WHERE run_id=${runId}`;
      if (
        !run ||
        run.target_mode !== "ssh" ||
        run.status === "queued" ||
        !run.workspace_dir ||
        !(ACTIVE as ReadonlyArray<string>).includes(run.status)
      )
        return "skipped" as const;
      const study = yield* currentRunStudy(run, person, false);
      if (!study || study.status === "paused" || study.status === "declined")
        return "skipped" as const;
      yield* reconcileRun(localRoot, study, run, person, false, "ssh");
      const [after] = yield* sql<{ status: string; transport_note: string | null }>`
        SELECT status, transport_note FROM research_study_runs WHERE run_id=${runId}
      `;
      if (after?.transport_note?.startsWith("disconnected|")) return "disconnected" as const;
      return "ok" as const;
    }),
  );
});

export const cancelStudyRun = Effect.fn("ResearchStudyRuns.cancel")(function* (
  localRoot: string,
  observedRun: RunRow,
) {
  const sql = yield* SqlClient.SqlClient;
  const [run] =
    yield* sql<RunRow>`SELECT * FROM research_study_runs WHERE run_id=${observedRun.run_id}`;
  if (!run || !(ACTIVE as ReadonlyArray<string>).includes(run.status)) return;
  const scope = yield* decodeLedgerScope({
    projectId: run.project_id,
    authorityId: run.authority_id,
  });
  const ledger = yield* openTrustedJobLedger(scope);
  const receipt = yield* decodeReceipt(run.receipt_json ?? "");
  yield* ledger.cancel(receipt);
  if (run.status === "queued") {
    yield* observe(run, "never_started", 0);
    yield* sql`
      UPDATE research_study_runs SET status='never_started', execution='not_started',
        transport_note=${"cancelled_before_start"}
      WHERE run_id=${run.run_id}
    `;
    return;
  }
  const unrecoverableUnknown =
    run.status === "unknown" &&
    (run.transport_note === "workspace_absent" ||
      run.transport_note === "supervisor_gone" ||
      run.transport_note?.startsWith("start_unconfirmed|") === true);
  if (unrecoverableUnknown) {
    const attempt = yield* ledger.status(receipt);
    if (!isTerminal(attempt.state)) {
      if (attempt.witnessedStart === 0) {
        yield* observe(run, "never_started", 0);
        yield* sql`
          UPDATE research_study_runs SET status='never_started', execution='not_started',
            transport_note=${"cancelled_unrecoverable"}
          WHERE run_id=${run.run_id}
        `;
      } else {
        yield* observe(run, "stopped", attempt.spent);
        yield* sql`
          UPDATE research_study_runs SET status='stopped', execution='unknown',
            transport_note=${"cancelled_unrecoverable"}
          WHERE run_id=${run.run_id}
        `;
      }
      return;
    }
  }
  const { transport } = yield* loadTarget(run.project_id, run.target_id);
  const result = yield* runOnTarget(
    transport,
    cancelScript({ runId: run.run_id, root: chainRoot(run.target_mode, localRoot) }),
  );
  yield* sql`
    UPDATE research_study_runs SET status='cancel_requested',
      transport_note=${(result.ok ? "stop_requested" : "stop_not_delivered|" + result.reason).slice(0, 300)}
    WHERE run_id=${run.run_id} AND status IN ${sql.in(ACTIVE)}
  `;
}, reconcileLock.withPermits(1));

export const projectRunsRoot = (stateDir: string) => stateDir + "/research-runs";
