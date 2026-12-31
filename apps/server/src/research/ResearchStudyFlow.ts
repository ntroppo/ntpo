import { ensureTargets, validateTargets } from "./ResearchStudyTargets.ts";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import {
  AuthOrchestrationReadScope,
  ProjectId,
  ResearchError,
  ResearchQuestionV2AnswerInput,
  ResearchQuestionV2AnswerResult,
  ResearchStudyEntry,
  ResearchStudyCoordinatorSetInput,
  ResearchStudyPolicySetInput,
  ResearchStudyRunCancelInput,
  ResearchStudySetupInput,
  ResearchStudyTickInput,
  type ResearchReportId,
  type ThreadId,
} from "@ntpo/contracts";
import { canonicalJson, sha256Hex } from "@ntpo/shared/researchDirectionContext";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import type { AuthenticatedSession } from "../auth/EnvironmentAuth.ts";
import {
  challengeProposalForSession,
  confirmProposalForSession,
  reserveGrantForSession,
} from "./ResearchAllocationConsent.ts";
import {
  delegateToSelfForSession,
  issueLocalEnrollment,
  latestDelegation,
  owned,
  localPerson,
  redeemEnrollmentForSession,
  type Scope,
} from "./ResearchAllocationOwner.ts";
import { openTrustedJobLedger } from "./ResearchJobLedger.ts";
import { JobIntent } from "./researchJobLedgerModel.ts";
import { directPersonSession } from "./ResearchPersonAdmission.ts";
import { ResearchService } from "./ResearchService.ts";
import { listRunReviews } from "./ResearchRunReviewStore.ts";
import { publishStudyRevision } from "./ResearchStudyReports.ts";
import { studyCopy, type StudyLocale } from "./studyRuns/studyCopy.ts";
import { localStudyShell } from "./studyRuns/studyTransport.ts";
import {
  awaitsReconcile,
  cancelStudyRun,
  effectiveCommands,
  createStudyRun,
  dispatchStudyRun,
  isPresentCoordinator,
  localStudyWorkDir,
  reconcileStudyRuns,
  studyPlacement,
} from "./ResearchStudyRuns.ts";
import {
  buildInitialOptions,
  coordinatorMessageFor,
  coordinatorStatusFor,
  decodeAccount,
  decodeAllowed,
  decodeAnswer,
  decodeAnswerResult,
  decodeAnswerResultJson,
  decodeCoordinatorSet,
  decodeDelegationTarget,
  decodeLedgerScope,
  decodePolicySet,
  decodeQuestionOptions,
  decodeQuestionOptionsJson,
  decodeRunCancel,
  decodeSetup,
  decodeState,
  decodeTargetConfig,
  decodeTick,
  emptyStudyMaterial,
  enforcementNote,
  nowMs,
  reviseOptions,
  strict,
  toQuestionModel,
  toResearchError,
  toRunModel,
  toStudyModel,
  toTargetSpec,
  type QuestionRow,
  type RunRow,
  type StudyRow,
  type TargetRow,
} from "./researchStudyFlowModel.ts";

import {
  studiesForSession,
  currentStudy,
  requireCurrentStudyPlan,
  requireStudyThread,
  withStudyThread,
} from "./ResearchStudyThread.ts";

const loadAccountSummary = Effect.fn("ResearchStudyFlow.accountSummary")(function* (
  scope: Scope,
  locale: StudyLocale,
) {
  const ledger = yield* openTrustedJobLedger(scope);
  const balance = yield* ledger.balance();
  return yield* decodeAccount({
    authorityId: scope.authorityId,
    unit: balance.unit,
    capacity: balance.capacity,
    spent: balance.spent,
    held: balance.held,
    uncertain: balance.uncertain,
    available: balance.available,
    enforcementNote: enforcementNote(locale),
  });
});

const decodeJournalEntry = Schema.decodeEffect(Schema.fromJsonString(ResearchStudyEntry));
export const writeEntry = Effect.fn("ResearchStudy.entry")(function* (
  studyId: string,
  entry: typeof ResearchStudyEntry.Type,
) {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`INSERT INTO research_study_entries(study_id,entry_id,body,created_at)
 VALUES(${studyId},${entry.entryId},${canonicalJson(entry)},${entry.createdAt}) ON CONFLICT(study_id,entry_id) DO NOTHING`;
});

const defaultStudyLocale = (): "ko" | "en" => {
  const envLocale =
    (typeof process !== "undefined" ? process.env.LC_ALL || process.env.LANG : undefined) ?? "";
  if (envLocale.toLowerCase().startsWith("ko")) return "ko";
  try {
    if (Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith("ko")) return "ko";
  } catch {
    // Fall back to English when Intl locale resolution is unavailable.
  }
  return "en";
};

export const getStudyStateForSession = Effect.fn("ResearchStudyFlow.getState")(function* (
  session: AuthenticatedSession | null,
  projectId: ProjectId,
  studyId?: string,
) {
  const sql = yield* SqlClient.SqlClient;
  if (!session || !session.scopes.includes(AuthOrchestrationReadScope)) {
    return yield* new ResearchError({ reason: "not_found", message: "Study unavailable." });
  }
  const { ids, relatedActivity } = studyId
    ? { ids: [], relatedActivity: null }
    : yield* studiesForSession(projectId, session);
  const studyRow = yield* currentStudy(projectId, studyId ?? ids[0]);
  if (studyId && !studyRow)
    return yield* new ResearchError({ reason: "not_found", message: "Study unavailable." });
  const targetRows = yield* sql<TargetRow>`
      SELECT * FROM research_study_targets WHERE project_id=${projectId} AND target_id IN (SELECT value FROM json_each(${studyRow?.allowed_targets_json ?? "[]"})) ORDER BY created_at ASC, target_id ASC
    `;
  const targets = yield* Effect.forEach(targetRows, toTargetSpec);
  if (!studyRow) {
    return yield* decodeState({
      study: null,
      account: null,
      coordinator: {
        mode: "local",
        status: "active",
        epoch: 0,
        message: coordinatorMessageFor("local", "active", defaultStudyLocale()),
      },
      targets,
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
  yield* directPersonSession(session);
  yield* owned(scope, session).pipe(
    Effect.mapError(
      () => new ResearchError({ reason: "not_found", message: "Study unavailable." }),
    ),
  );
  const entries = yield* sql<{
    body: string;
  }>`SELECT body FROM research_study_entries WHERE study_id=${studyRow.study_id} ORDER BY rowid`;
  const journal = yield* Effect.forEach(entries, ({ body }) => decodeJournalEntry(body));
  const account = yield* loadAccountSummary(scope, studyRow.locale);
  const questionRows = yield* sql<QuestionRow>`
      SELECT * FROM research_questions_v2 WHERE study_id=${studyRow.study_id} ORDER BY created_at DESC
    `;
  const runRows = yield* sql<RunRow>`
      SELECT * FROM research_study_runs WHERE study_id=${studyRow.study_id} ORDER BY started_at DESC
    `;
  const study = yield* toStudyModel(studyRow);
  const questions = yield* Effect.forEach(questionRows, toQuestionModel);
  const runs = yield* Effect.forEach(runRows, toRunModel);
  const pending =
    isPresentCoordinator(studyRow.coordinator_mode) &&
    awaitsReconcile(studyRow.study_id) &&
    runRows.some((run) => ["running", "unknown", "cancel_requested"].includes(run.status));
  const coordinatorStatus = pending ? "reconciling" : study.coordinatorStatus;
  return yield* decodeState({
    study,
    journal,
    reviews: yield* listRunReviews(study.studyId),
    ...(relatedActivity ? { relatedActivity } : {}),
    ...(ids.length > 1 ? { relatedStudyIds: ids.slice(1) } : {}),
    account,
    coordinator: {
      mode: study.coordinatorMode,
      status: coordinatorStatus,
      epoch: study.coordinatorEpoch,
      message: coordinatorMessageFor(study.coordinatorMode, coordinatorStatus, studyRow.locale),
    },
    targets,
    questions,
    runs,
    latestReportId: study.reportId,
    questionV2Supported: true,
  });
}, Effect.mapError(toResearchError));

export const configureStudyForSession = Effect.fn("ResearchStudyFlow.configure")(
  function* (session: AuthenticatedSession | null, rawInput: typeof ResearchStudySetupInput.Type) {
    const input = yield* decodeSetup(rawInput, strict);
    const person = yield* directPersonSession(session);
    const sql = yield* SqlClient.SqlClient;
    yield* localPerson(person);
    const research = yield* ResearchService;
    const rand = yield* SecureRandom.SecureRandom;
    const now = yield* nowMs;
    const expiresAt = now + input.expiryMinutes * 60_000;
    const locale = input.locale ?? defaultStudyLocale();
    const copy = studyCopy(locale);

    const [projectRow] = yield* sql<{ project_id: string }>`
      SELECT project_id FROM projection_projects WHERE project_id=${input.projectId} AND deleted_at IS NULL
    `;
    if (!projectRow) {
      return yield* new ResearchError({ reason: "not_found", message: "Project was not found." });
    }

    yield* requireStudyThread(input.projectId, input.threadId);

    yield* validateTargets(input);
    if (input.parentStudyId) {
      yield* getStudyStateForSession(person, input.projectId, input.parentStudyId);
      if (!input.branchReason?.trim())
        return yield* new ResearchError({ reason: "invalid", message: "A branch needs a reason." });
    }
    const currentCompass = yield* research.compassGet({ projectId: input.projectId });
    const compassRevision =
      currentCompass.revision === 0 &&
      currentCompass.goal.trim() === "" &&
      currentCompass.constraints.length === 0
        ? (yield* research.compassUpdate({
            projectId: input.projectId,
            expectedRevision: currentCompass.revision,
            goal: input.hypothesis,
            constraints: [
              copy.compassMetric(input.metric, input.metricUnit, input.metricDirection),
              copy.compassBudget(input.budgetCeiling, input.budgetUnit),
            ],
          })).revision
        : currentCompass.revision;

    const targets = yield* ensureTargets(input.projectId, input.targets, now);
    const primaryAllowed = targets.find((t) => t.allowed);
    if (!primaryAllowed) {
      return yield* new ResearchError({
        reason: "invalid",
        message: "At least one allowed target machine is required.",
      });
    }

    const offer = yield* issueLocalEnrollment({
      projectId: input.projectId,
      unit: input.budgetUnit,
      capacity: input.budgetCeiling,
    });
    const scope = yield* redeemEnrollmentForSession(person, offer.scope, offer.secret);
    yield* delegateToSelfForSession(person, {
      ...scope,
      revision: 1,
      targetId: JobIntent.fields.targetId.make(primaryAllowed.targetId),
      targetGeneration: primaryAllowed.enrollmentGeneration,
      targetEnrollmentDigest: primaryAllowed.enrollmentDigest,
      unit: input.budgetUnit,
      ceiling: input.budgetCeiling,
      expires: expiresAt,
    });

    const studyId = "study_" + (yield* rand.uuidV4());
    const questionId = "q2_" + (yield* rand.uuidV4());
    const placement = yield* studyPlacement({
      projectId: input.projectId,
      studyId: null,
      allowed: targets.map((t) => t.targetId),
      policy: input.policy,
      amount: Math.max(1, Math.floor(input.budgetCeiling * 0.3)),
      available: input.budgetCeiling,
      locale,
    });
    const options = yield* buildInitialOptions(input, targets, placement, locale);
    const coordinatorStatus = coordinatorStatusFor(input.coordinatorMode);
    const allowedTargetsJson = canonicalJson(
      targets.filter((t) => t.allowed).map((t) => t.targetId),
    );

    yield* withStudyThread(
      input.projectId,
      input.threadId,
      Effect.gen(function* () {
        yield* localPerson(person);
        yield* sql`
      INSERT INTO research_studies(
        study_id, project_id, thread_id, authority_id, owner_session_id,
        hypothesis, metric, metric_unit, metric_direction,
        baseline_command, experiment_command, follow_up_command,
        allowed_targets_json, budget_unit, budget_ceiling, expires_at,
        policy, coordinator_mode, coordinator_status, coordinator_epoch,
        workspace_mode, samples,
        report_id, direction_revision, status, locale, created_at, updated_at
      ) VALUES (
        ${studyId}, ${input.projectId}, ${input.threadId ?? null}, ${scope.authorityId}, ${person.sessionId},
        ${input.hypothesis}, ${input.metric}, ${input.metricUnit}, ${input.metricDirection},
        ${input.baselineCommand}, ${input.experimentCommand}, ${input.followUpCommand ?? null},
        ${allowedTargetsJson}, ${input.budgetUnit}, ${input.budgetCeiling}, ${expiresAt},
        ${input.policy}, ${input.coordinatorMode}, ${coordinatorStatus}, 1,
        ${input.workspaceMode ?? "sandbox"}, ${input.samples ?? 1},
        NULL, ${compassRevision}, 'awaiting_plan', ${locale}, ${now}, ${now}
      )
    `;

        const [existingPolicy] = yield* sql<{ policy_revision: number }>`
      SELECT policy_revision FROM research_planning_projects WHERE project=${input.projectId}
    `;
        if (existingPolicy) {
          yield* sql`
        UPDATE research_planning_projects
        SET policy=${input.policy}, policy_revision=${existingPolicy.policy_revision + 1}
        WHERE project=${input.projectId}
      `;
        } else {
          yield* sql`
        INSERT INTO research_planning_projects(project, policy, policy_revision, queue_revision, queue)
        VALUES (${input.projectId}, ${input.policy}, 1, 0, '[]')
      `;
        }

        const summary = copy.planSummary(
          input.hypothesis,
          targets
            .filter((t) => t.allowed)
            .map((t) => t.label)
            .join(", "),
          input.budgetCeiling,
          input.budgetUnit,
        );

        if (input.initialQuestion)
          yield* writeEntry(studyId, {
            entryId: "initial",
            kind: "question",
            text: input.initialQuestion,
            createdAt: now,
          });
        if (input.parentStudyId && input.branchReason)
          yield* writeEntry(studyId, {
            entryId: "parent",
            kind: "branch",
            text: input.branchReason,
            source: input.parentStudyId,
            createdAt: now,
          });
        yield* sql`
      INSERT INTO research_questions_v2(
        question_id, study_id, project_id, authority_id,
        decision_id, challenge_id, proposal_digest, proposal_json,
        kind, question, summary, options_json,
        status, chosen_option_id, free_text_answer, grant_id, reserved_amount,
        created_at, updated_at
      ) VALUES (
        ${questionId}, ${studyId}, ${input.projectId}, ${scope.authorityId},
        NULL, NULL, NULL, NULL,
        'plan_approval', ${copy.planQuestion(input.hypothesis).slice(0, 500)}, ${summary.slice(0, 1500)},
        ${canonicalJson(options)},
        'open', NULL, NULL, NULL, NULL,
        ${now}, ${now}
      )
    `;
      }),
    );

    return yield* getStudyStateForSession(person, input.projectId, studyId);
  },
  Effect.provide(NodeCrypto.layer),
  Effect.mapError(toResearchError),
);

// A second answer must observe the first receipt before it can reserve a grant.
const defaultLock = Semaphore.makeUnsafe(1);
const answerLocks = Array.from({ length: 64 }, () => Semaphore.makeUnsafe(1));
export const answerQuestionV2ForSession = Effect.fn("ResearchStudyFlow.answerQuestionV2")(
  function* (
    session: AuthenticatedSession | null,
    rawInput: typeof ResearchQuestionV2AnswerInput.Type,
    localRoot: string,
  ) {
    const input = yield* decodeAnswer(rawInput, strict);
    const person = yield* directPersonSession(session);
    const sql = yield* SqlClient.SqlClient;
    const research = yield* ResearchService;
    const rand = yield* SecureRandom.SecureRandom;
    const now = yield* nowMs;

    const [qRow] = yield* sql<QuestionRow>`
      SELECT * FROM research_questions_v2 WHERE question_id=${input.questionId} AND project_id=${input.projectId}
    `;
    if (!qRow) {
      return yield* new ResearchError({ reason: "not_found", message: "Question was not found." });
    }
    const [studyRow] = yield* sql<StudyRow>`
      SELECT * FROM research_studies WHERE study_id=${qRow.study_id}
    `;
    if (!studyRow) {
      return yield* new ResearchError({ reason: "not_found", message: "Study was not found." });
    }
    const scope = yield* decodeLedgerScope({
      projectId: studyRow.project_id,
      authorityId: studyRow.authority_id,
    });
    yield* owned(scope, person);
    yield* requireCurrentStudyPlan(studyRow.study_id);

    const [existingReceipt] = yield* sql<{
      action: string;
      option_id: string | null;
      result_json: string;
    }>`
      SELECT action, option_id, result_json FROM research_question_v2_receipts
      WHERE question_id=${input.questionId} AND idempotency_key=${input.idempotencyKey}
    `;
    if (existingReceipt) {
      if (
        existingReceipt.action !== input.action ||
        (existingReceipt.option_id ?? undefined) !== input.optionId
      ) {
        return yield* new ResearchError({
          reason: "state_conflict",
          message: "Idempotency key already bound to a different answer.",
        });
      }
      const parsed = yield* decodeAnswerResultJson(existingReceipt.result_json);
      return { ...parsed, alreadyApplied: true };
    }

    const options = yield* decodeQuestionOptionsJson(qRow.options_json);

    const loadQuestion = Effect.fn("ResearchStudyFlow.loadQuestion")(function* (id: string) {
      const [row] = yield* sql<QuestionRow>`
        SELECT * FROM research_questions_v2 WHERE question_id=${id}
      `;
      if (!row) {
        return yield* new ResearchError({
          reason: "storage",
          message: "Updated question missing.",
        });
      }
      return yield* toQuestionModel(row);
    });

    const storeReceipt = (
      result: typeof ResearchQuestionV2AnswerResult.Type,
      action: string,
      optionId: string | null,
    ) =>
      sql`
        INSERT INTO research_question_v2_receipts(
          project_id, question_id, idempotency_key, action, option_id, result_json, created_at
        ) VALUES (
          ${input.projectId}, ${input.questionId}, ${input.idempotencyKey},
          ${action}, ${optionId}, ${canonicalJson(result)}, ${now}
        )
        ON CONFLICT(question_id, idempotency_key) DO NOTHING
      `;

    if (qRow.status === "confirmed") {
      if (input.action === "confirm" && input.optionId === qRow.chosen_option_id) {
        const result = yield* decodeAnswerResult({
          question: yield* toQuestionModel(qRow),
          alreadyApplied: true,
          grantId: qRow.grant_id,
          reservedAmount: qRow.reserved_amount,
          followUpQuestion: null,
          run: null,
        });
        yield* storeReceipt(result, input.action, input.optionId ?? null);
        return result;
      }
      return yield* new ResearchError({
        reason: "state_conflict",
        message: "This decision was already confirmed.",
      });
    }

    if (qRow.status === "declined") {
      if (input.action === "decline") {
        const result = yield* decodeAnswerResult({
          question: yield* toQuestionModel(qRow),
          alreadyApplied: true,
          grantId: null,
          reservedAmount: null,
          followUpQuestion: null,
          run: null,
        });
        yield* storeReceipt(result, input.action, null);
        return result;
      }
      return yield* new ResearchError({
        reason: "state_conflict",
        message: "This decision was already declined.",
      });
    }

    if (qRow.status === "superseded") {
      return yield* new ResearchError({
        reason: "state_conflict",
        message: "This question has been superseded by a newer proposal.",
      });
    }

    if (input.action === "decline") {
      yield* sql`
        UPDATE research_questions_v2 SET status='declined', updated_at=${now}
        WHERE question_id=${qRow.question_id}
      `;
      if (qRow.kind === "plan_approval") {
        yield* sql`
          UPDATE research_studies SET status='declined', updated_at=${now}
          WHERE study_id=${studyRow.study_id}
        `;
      }
      const result = yield* decodeAnswerResult({
        question: yield* loadQuestion(qRow.question_id),
        alreadyApplied: false,
        grantId: null,
        reservedAmount: null,
        followUpQuestion: null,
        run: null,
      });
      yield* storeReceipt(result, "decline", null);
      return result;
    }

    if (input.action === "hold") {
      yield* sql`
        UPDATE research_questions_v2 SET status='hold', updated_at=${now}
        WHERE question_id=${qRow.question_id}
      `;
      const result = yield* decodeAnswerResult({
        question: yield* loadQuestion(qRow.question_id),
        alreadyApplied: false,
        grantId: null,
        reservedAmount: null,
        followUpQuestion: null,
        run: null,
      });
      yield* storeReceipt(result, "hold", null);
      return result;
    }

    if (input.action === "free_text") {
      const freeText = input.freeText;
      if (!freeText) {
        return yield* new ResearchError({
          reason: "invalid",
          message: "Free-text answer cannot be empty.",
        });
      }
      const nextQuestionId = "q2_" + (yield* rand.uuidV4());
      const copy = studyCopy(studyRow.locale);
      const revised = reviseOptions(options, studyRow, freeText);
      const updatedOptions = yield* decodeQuestionOptions(revised.options);
      const changed = revised.changes.join(", ");
      yield* sql`
        UPDATE research_questions_v2
        SET status='superseded', free_text_answer=${freeText}, updated_at=${now}
        WHERE question_id=${qRow.question_id}
      `;
      yield* sql`
        INSERT INTO research_questions_v2(
          question_id, study_id, project_id, authority_id,
          decision_id, challenge_id, proposal_digest, proposal_json,
          kind, question, summary, options_json,
          status, chosen_option_id, free_text_answer, grant_id, reserved_amount,
          created_at, updated_at
        ) VALUES (
          ${nextQuestionId}, ${studyRow.study_id}, ${studyRow.project_id}, ${studyRow.authority_id},
          NULL, NULL, NULL, NULL,
          'direction_change',
          ${(changed ? copy.freeTextQuestion : copy.freeTextUnparsedQuestion)(freeText.slice(0, 200))},
          ${(changed ? copy.freeTextSummary(freeText, changed) : copy.freeTextUnparsed(freeText)).slice(0, 1500)},
          ${canonicalJson(updatedOptions)},
          'open', NULL, ${freeText}, NULL, NULL,
          ${now}, ${now}
        )
      `;
      const text = changed
        ? copy.journalRevised(freeText, changed)
        : copy.journalUnparsed(freeText);
      const entryId = "revise_" + nextQuestionId;
      yield* writeEntry(studyRow.study_id, { entryId, kind: "revise", text, createdAt: now });
      const result = yield* decodeAnswerResult({
        question: yield* loadQuestion(qRow.question_id),
        alreadyApplied: false,
        grantId: null,
        reservedAmount: null,
        followUpQuestion: yield* loadQuestion(nextQuestionId),
        run: null,
      });
      yield* storeReceipt(result, "free_text", null);
      return result;
    }

    const chosen = options.find((o) => o.id === input.optionId);
    if (!chosen) {
      return yield* new ResearchError({
        reason: "invalid",
        message: "A valid optionId is required to confirm.",
      });
    }

    if (chosen.amount === 0) {
      const nextStatus =
        chosen.purpose === "budget_overrun" || chosen.conditionLabel === "reconfigure"
          ? "awaiting_plan"
          : "completed";
      yield* sql`
        UPDATE research_questions_v2
        SET status='confirmed', chosen_option_id=${chosen.id}, updated_at=${now}
        WHERE question_id=${qRow.question_id}
      `;
      yield* sql`
        UPDATE research_studies SET status=${nextStatus}, updated_at=${now}
        WHERE study_id=${studyRow.study_id}
      `;
      const closed = yield* decodeAnswerResult({
        question: yield* loadQuestion(qRow.question_id),
        alreadyApplied: false,
        grantId: null,
        reservedAmount: null,
        followUpQuestion: null,
        run: null,
      });
      yield* storeReceipt(closed, "confirm", chosen.id);
      return closed;
    }

    const [targetRow] = yield* sql<TargetRow>`
      SELECT * FROM research_study_targets WHERE project_id=${studyRow.project_id} AND target_id=${chosen.targetId}
    `;
    if (!targetRow) {
      return yield* new ResearchError({
        reason: "not_found",
        message: "Selected target is not enrolled.",
      });
    }
    const targetCfg = yield* decodeTargetConfig(targetRow.config_json);
    const allowed = yield* decodeAllowed(studyRow.allowed_targets_json);
    if (!targetCfg.allowed || !allowed.includes(chosen.targetId)) {
      return yield* new ResearchError({
        reason: "invalid",
        message: "Selected target is outside allowed scope.",
      });
    }

    // Check the local prerequisite before recording a decision or reserving budget.
    if (targetRow.mode === "local") {
      yield* localStudyShell(studyRow.locale);
      yield* localStudyWorkDir(localRoot, studyRow);
    }
    const locked = yield* research.decisionLock({
      projectId: ProjectId.make(studyRow.project_id),
      ...(studyRow.thread_id ? { threadId: studyRow.thread_id as ThreadId } : {}),
      question: qRow.question,
      label: chosen.label,
      rationale: chosen.rationale,
    });

    const latestDel = yield* latestDelegation(scope);
    let delegationRevision = latestDel?.revision ?? 1;
    const latestTerms = latestDel ? yield* decodeDelegationTarget(latestDel.terms) : null;
    if (!latestTerms || latestTerms.targetId !== chosen.targetId) {
      delegationRevision = yield* delegateToSelfForSession(person, {
        ...scope,
        revision: (latestDel?.revision ?? 0) + 1,
        targetId: JobIntent.fields.targetId.make(chosen.targetId),
        targetGeneration: targetRow.enrollment_generation,
        targetEnrollmentDigest: targetRow.enrollment_digest,
        unit: studyRow.budget_unit,
        ceiling: studyRow.budget_ceiling,
        expires: studyRow.expires_at,
      });
    }

    const direction = yield* research.directionContextPreview({
      projectId: ProjectId.make(studyRow.project_id),
    });
    const commands = effectiveCommands(studyRow, chosen);
    const recipeDigest = sha256Hex(
      canonicalJson({
        ...commands,
        metric: studyRow.metric,
        metricUnit: studyRow.metric_unit,
      }),
    );
    const proposalPayload = {
      version: 1 as const,
      ...scope,
      decisionId: locked.id,
      revision: 1,
      targetGeneration: targetRow.enrollment_generation,
      targetEnrollmentDigest: targetRow.enrollment_digest,
      intent: {
        version: 1 as const,
        targetId: JobIntent.fields.targetId.make(chosen.targetId),
        recipeDigest,
        parameters: [chosen.conditionLabel],
        unit: studyRow.budget_unit,
        amount: Math.max(1, chosen.amount),
      },
      directionRevision: direction.compassRevision,
      directionDigest: direction.payload.sha256,
      evaluation: {
        revision: 1,
        criteria: `${studyRow.metric} (${studyRow.metric_unit})`,
      },
      purpose: (chosen.purpose === "replication" ? "replication" : "exploration") as
        | "exploration"
        | "replication",
      validFrom: studyRow.created_at,
      validUntil: studyRow.expires_at,
    };
    const packed = {
      proposal: proposalPayload,
      expectedDigest: sha256Hex(canonicalJson(proposalPayload)),
    };

    const challenge = yield* challengeProposalForSession(person, packed, delegationRevision);

    const responseKind =
      proposalPayload.purpose === "replication"
        ? ("explicitly-request-replication" as const)
        : ("authorize-exploration" as const);
    yield* confirmProposalForSession(person, challenge.id, packed, responseKind);

    const reservation = yield* reserveGrantForSession(person, scope, challenge.id);

    let reportId = studyRow.report_id as ResearchReportId | null;
    if (!reportId) {
      const published = yield* publishStudyRevision(
        scope,
        challenge.id,
        emptyStudyMaterial(studyRow),
        [],
      );
      reportId = published.shell.reportId;
    }

    const nextStudyStatus = isPresentCoordinator(studyRow.coordinator_mode) ? "running" : "paused";
    yield* sql`
      UPDATE research_questions_v2
      SET status='confirmed', chosen_option_id=${chosen.id}, decision_id=${locked.id},
          challenge_id=${challenge.id}, proposal_digest=${packed.expectedDigest},
          proposal_json=${canonicalJson(proposalPayload)}, grant_id=${challenge.id},
          reserved_amount=${proposalPayload.intent.amount}, updated_at=${now}
      WHERE question_id=${qRow.question_id}
    `;
    yield* sql`
      UPDATE research_studies
      SET report_id=${reportId}, status=${nextStudyStatus}, updated_at=${now}
      WHERE study_id=${studyRow.study_id}
    `;

    const balanceNow = yield* (yield* openTrustedJobLedger(scope)).balance();
    const placed = yield* studyPlacement({
      projectId: studyRow.project_id,
      studyId: studyRow.study_id,
      allowed,
      policy: studyRow.policy,
      amount: 0,
      available: balanceNow.available,
      locale: studyRow.locale,
    });
    const placementReason =
      placed.selected === chosen.targetId
        ? placed.reason
        : studyCopy(studyRow.locale).placementPerson(targetRow.label) + " · " + placed.reason;
    const storedRun = yield* createStudyRun({
      study: { ...studyRow, report_id: reportId },
      questionId: qRow.question_id,
      runId: "run_" + (yield* rand.uuidV4()).replaceAll("-", ""),
      option: chosen,
      target: targetRow,
      receipt: reservation.receipt,
      placementReason,
      placementJson: canonicalJson({
        policy: placed.policy,
        rule: placed.rule,
        order: [...placed.order],
        selected: placed.selected,
        chosen: chosen.targetId,
        considered: placed.considered.map((c) => ({ ...c })),
      }),
      purpose: proposalPayload.purpose,
      recipeDigest,
      now,
    });
    if (isPresentCoordinator(studyRow.coordinator_mode)) {
      yield* dispatchStudyRun(localRoot, storedRun, { ...studyRow, report_id: reportId }, person);
    }
    const [dispatchedRun] = yield* sql<RunRow>`
      SELECT * FROM research_study_runs WHERE run_id=${storedRun.run_id}
    `;
    const result = yield* decodeAnswerResult({
      question: yield* loadQuestion(qRow.question_id),
      alreadyApplied: false,
      grantId: challenge.id,
      reservedAmount: reservation.receipt ? proposalPayload.intent.amount : null,
      followUpQuestion: null,
      run: yield* toRunModel(dispatchedRun ?? storedRun),
    });
    yield* storeReceipt(result, "confirm", chosen.id);
    return result;
  },
  (effect, _session, input) =>
    (
      answerLocks[
        Number.parseInt(sha256Hex(input.questionId).slice(0, 2), 16) % answerLocks.length
      ] ?? defaultLock
    ).withPermits(1)(effect),
  Effect.provide(NodeCrypto.layer),
  Effect.mapError(toResearchError),
);

export const setStudyPolicyForSession = Effect.fn("ResearchStudyFlow.setPolicy")(
  function* (
    session: AuthenticatedSession | null,
    rawInput: typeof ResearchStudyPolicySetInput.Type,
  ) {
    const input = yield* decodePolicySet(rawInput, strict);
    const person = yield* directPersonSession(session);
    const sql = yield* SqlClient.SqlClient;
    const now = yield* nowMs;
    const [studyRow] = yield* sql<StudyRow>`
      SELECT * FROM research_studies WHERE study_id=${input.studyId} AND project_id=${input.projectId}
    `;
    if (!studyRow) {
      return yield* new ResearchError({ reason: "not_found", message: "Study was not found." });
    }
    const scope = yield* decodeLedgerScope({
      projectId: studyRow.project_id,
      authorityId: studyRow.authority_id,
    });
    yield* owned(scope, person);
    yield* requireCurrentStudyPlan(studyRow.study_id);
    yield* sql`
      UPDATE research_studies SET policy=${input.policy}, updated_at=${now}
      WHERE study_id=${studyRow.study_id}
    `;
    yield* sql`
      UPDATE research_planning_projects
      SET policy=${input.policy}, policy_revision=policy_revision+1
      WHERE project=${input.projectId}
    `;
    return yield* getStudyStateForSession(person, input.projectId, input.studyId);
  },
  Effect.provide(NodeCrypto.layer),
  Effect.mapError(toResearchError),
);

export const setStudyCoordinatorForSession = Effect.fn("ResearchStudyFlow.setCoordinator")(
  function* (
    session: AuthenticatedSession | null,
    rawInput: typeof ResearchStudyCoordinatorSetInput.Type,
  ) {
    const input = yield* decodeCoordinatorSet(rawInput, strict);
    const person = yield* directPersonSession(session);
    const sql = yield* SqlClient.SqlClient;
    const now = yield* nowMs;
    const [studyRow] = yield* sql<StudyRow>`
      SELECT * FROM research_studies WHERE study_id=${input.studyId} AND project_id=${input.projectId}
    `;
    if (!studyRow) {
      return yield* new ResearchError({ reason: "not_found", message: "Study was not found." });
    }
    const scope = yield* decodeLedgerScope({
      projectId: studyRow.project_id,
      authorityId: studyRow.authority_id,
    });
    yield* owned(scope, person);
    yield* requireCurrentStudyPlan(studyRow.study_id);
    if (input.coordinatorMode === "ssh") {
      const sshTargets = yield* sql<TargetRow>`
        SELECT * FROM research_study_targets WHERE project_id=${studyRow.project_id} AND mode='ssh' AND target_id IN (SELECT value FROM json_each(${studyRow.allowed_targets_json}))
      `;
      const allowed = [];
      for (const row of sshTargets) {
        if ((yield* decodeTargetConfig(row.config_json)).allowed) allowed.push(row);
      }
      if (allowed.length === 0) {
        return yield* new ResearchError({
          reason: "invalid",
          message: "An allowed SSH target is required for the SSH coordinator.",
        });
      }
    }
    const nextStatus =
      isPresentCoordinator(input.coordinatorMode) &&
      !isPresentCoordinator(studyRow.coordinator_mode)
        ? "reconciling"
        : coordinatorStatusFor(input.coordinatorMode);
    const studyStatus =
      input.coordinatorMode === "absent"
        ? "paused"
        : studyRow.status === "paused"
          ? "running"
          : studyRow.status;
    yield* sql`
      UPDATE research_studies
      SET coordinator_mode=${input.coordinatorMode},
          coordinator_status=${nextStatus},
          coordinator_epoch=coordinator_epoch+1,
          status=${studyStatus},
          updated_at=${now}
      WHERE study_id=${studyRow.study_id}
    `;
    return yield* getStudyStateForSession(person, input.projectId, input.studyId);
  },
  Effect.mapError(toResearchError),
);

export const cancelStudyRunForSession = Effect.fn("ResearchStudyFlow.cancelRun")(function* (
  session: AuthenticatedSession | null,
  rawInput: typeof ResearchStudyRunCancelInput.Type,
  localRoot: string,
) {
  const input = yield* decodeRunCancel(rawInput, strict);
  const person = yield* directPersonSession(session);
  const sql = yield* SqlClient.SqlClient;
  const [runRow] = yield* sql<RunRow>`
      SELECT * FROM research_study_runs WHERE run_id=${input.runId} AND project_id=${input.projectId}
    `;
  if (!runRow) {
    return yield* new ResearchError({ reason: "not_found", message: "Study run was not found." });
  }
  const scope = yield* decodeLedgerScope({
    projectId: runRow.project_id,
    authorityId: runRow.authority_id,
  });
  yield* owned(scope, person);
  yield* cancelStudyRun(localRoot, runRow);
  const [updated] =
    yield* sql<RunRow>`SELECT * FROM research_study_runs WHERE run_id=${runRow.run_id}`;
  return yield* toRunModel(updated ?? runRow);
}, Effect.mapError(toResearchError));

export const tickStudyForSession = Effect.fn("ResearchStudyFlow.tick")(
  function* (
    session: AuthenticatedSession | null,
    rawInput: typeof ResearchStudyTickInput.Type,
    localRoot: string,
  ) {
    const input = yield* decodeTick(rawInput, strict);
    const person = yield* directPersonSession(session);
    const studyRow = yield* currentStudy(input.projectId, input.studyId);
    if (studyRow) {
      const scope = yield* decodeLedgerScope({
        projectId: studyRow.project_id,
        authorityId: studyRow.authority_id,
      });
      yield* owned(scope, person);
      yield* reconcileStudyRuns(localRoot, studyRow.study_id, person);
    }
    return yield* getStudyStateForSession(person, input.projectId, input.studyId);
  },
  Effect.provide(NodeCrypto.layer),
  Effect.mapError(toResearchError),
);
