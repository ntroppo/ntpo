import { desktopArchiveRoot } from "./workbench/archiveMemory.ts";
import { makeMemorySearch } from "./ResearchMemory.ts";
import { ServerConfig } from "../config.ts";

import { makeResearchFeedback } from "./ResearchFeedback.ts";
import { makeResearchApprovalGate } from "./ResearchApprovalGate.ts";
import { directionInjectionHistory } from "./ResearchDirectionDelivery.ts";
import type { ResearchDirectionHistoryInput } from "@ntpo/contracts";
import {
  ResearchCardId,
  ResearchDecisionOptions,
  ResearchError,
  ResearchEvidenceSource,
  ResearchLockRules,
  type ProjectId,
  type ResearchAgentProposal,
  type ResearchCardCreateInput,
  type ResearchCardFromAgentMessageInput,
  type ResearchCardFromAgentMessageResult,
  type ResearchCardSelectInput,
  type ResearchCardSelectResult,
  type ResearchCompass,
  type ResearchCompassUpdateInput,
  type ResearchDecisionCard,
  type ResearchDecisionLockInput,
  type ResearchDecisionOption,
  type ResearchDecisionWithdrawInput,
  type ResearchDirectionContextSetInput,
  type ResearchDirectionPreview,
  type ResearchEvidenceLinkRunInput,
  type ResearchEvidenceListInput,
  type ResearchEvidenceListResult,
  type ResearchGateCheck,
  type ResearchGateCheckInput,
  type ResearchGateOverrideConfirmInput,
  type ResearchGateOverrideRequestInput,
  type ResearchInboxListInput,
  type ResearchInboxListResult,
  type ResearchInboxSetStateInput,
  type ResearchLockedDecision,
  type ResearchObservedEvidence,
  type ResearchProjectInput,
  type ResearchThreadContext,
  type ResearchThreadContextInput,
  type ThreadId,
} from "@ntpo/contracts";
import { makeResearchRuntimeStore } from "./ResearchRuntimeStore.ts";
import { parseResearchDecisionBlock } from "@ntpo/shared/researchDecisionBlock";
import { sourceLines } from "@ntpo/shared/researchMarkdownLines";
import { sha256Hex } from "@ntpo/shared/researchDirectionContext";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ThreadResultService from "../threadResults/ThreadResultService.ts";
import * as ResearchAnchorWorker from "./ResearchAnchorWorker.ts";
import { makeResearchReview, type ResearchReviewMethods } from "./ResearchReview.ts";
import {
  DecisionChoice,
  cardColumns,
  decisionColumns,
  decodeCardRows,
  decodeDecisionRows,
  decodeEvidenceRows,
  encodeJson,
  evidenceColumns,
  invalid,
  isResearchError,
  newResearchId,
  notFound,
  nowIso,
  stateConflict,
  storageError,
  toCard,
  toEvidence,
  toLockedDecision,
} from "./researchRows.ts";

export interface ResearchMethods
  extends ResearchReviewMethods, ReturnType<typeof makeResearchFeedback> {
  readonly memorySearch: ReturnType<typeof makeMemorySearch>;
  readonly approvalGateGet: ReturnType<typeof makeResearchApprovalGate>["approvalGateGet"];
  readonly directionInjectionHistory: (
    input: typeof ResearchDirectionHistoryInput.Type,
  ) => ReturnType<typeof directionInjectionHistory>;
  readonly compassGet: (
    input: ResearchProjectInput,
  ) => Effect.Effect<ResearchCompass, ResearchError>;
  readonly compassUpdate: (
    input: ResearchCompassUpdateInput,
  ) => Effect.Effect<ResearchCompass, ResearchError>;
  readonly directionContextSet: (
    input: ResearchDirectionContextSetInput,
  ) => Effect.Effect<ResearchCompass, ResearchError>;
  readonly directionContextPreview: (
    input: ResearchProjectInput,
  ) => Effect.Effect<ResearchDirectionPreview, ResearchError>;
  readonly decisionLock: (
    input: ResearchDecisionLockInput,
  ) => Effect.Effect<ResearchLockedDecision, ResearchError>;
  readonly decisionWithdraw: (
    input: ResearchDecisionWithdrawInput,
  ) => Effect.Effect<ResearchLockedDecision, ResearchError>;
  readonly cardCreate: (
    input: ResearchCardCreateInput,
  ) => Effect.Effect<ResearchDecisionCard, ResearchError>;
  readonly cardFromAgentMessage: (
    input: ResearchCardFromAgentMessageInput,
  ) => Effect.Effect<ResearchCardFromAgentMessageResult, ResearchError>;
  readonly cardPropose: (
    input: ResearchCardFromAgentMessageInput,
  ) => Effect.Effect<ResearchAgentProposal, ResearchError>;
  readonly cardSelect: (
    input: ResearchCardSelectInput,
  ) => Effect.Effect<ResearchCardSelectResult, ResearchError>;
  readonly inboxList: (
    input: ResearchInboxListInput,
  ) => Effect.Effect<ResearchInboxListResult, ResearchError>;
  readonly inboxSetState: (
    input: ResearchInboxSetStateInput,
  ) => Effect.Effect<ResearchDecisionCard, ResearchError>;
  readonly evidenceLinkRun: (
    input: ResearchEvidenceLinkRunInput,
  ) => Effect.Effect<ResearchObservedEvidence, ResearchError>;
  readonly evidenceList: (
    input: ResearchEvidenceListInput,
  ) => Effect.Effect<ResearchEvidenceListResult, ResearchError>;
  readonly threadContext: (
    input: ResearchThreadContextInput,
  ) => Effect.Effect<ResearchThreadContext, ResearchError>;
  readonly gateCheck: (
    input: ResearchGateCheckInput,
  ) => Effect.Effect<ResearchGateCheck, ResearchError>;
  readonly gateOverrideRequest: (
    input: ResearchGateOverrideRequestInput,
  ) => Effect.Effect<ResearchGateCheck, ResearchError>;
  readonly gateOverrideConfirm: (
    input: ResearchGateOverrideConfirmInput,
  ) => Effect.Effect<ResearchGateCheck, ResearchError>;
}

const CompassConstraints = Schema.Array(Schema.String);

export class ResearchService extends Context.Service<ResearchService, ResearchMethods>()(
  "ntpo/research/ResearchService",
) {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const results = yield* ThreadResultService.ThreadResultService;
  const { compassGet, payloadFor, directionContextPreview, readGate, recordGate } =
    makeResearchRuntimeStore(sql);
  const approvals = makeResearchApprovalGate(sql);
  const anchors = yield* ResearchAnchorWorker.ResearchAnchorWorker;
  const transaction = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    sql
      .withTransaction(effect)
      .pipe(Effect.mapError((error) => (isResearchError(error) ? error : storageError(error))));

  const threadProject = Effect.fn("ResearchService.threadProject")(function* (threadId: ThreadId) {
    const records = yield* threads
      .getThreadRecords(threadId, ["runs"])
      .pipe(Effect.mapError(() => notFound(`Thread ${threadId} was not found.`)));
    return records;
  });

  const requireThreadInProject = Effect.fn("ResearchService.requireThreadInProject")(function* (
    threadId: ThreadId,
    projectId: ProjectId,
  ) {
    const records = yield* threadProject(threadId);
    if (records.thread.projectId !== projectId)
      return yield* invalid(`Thread ${threadId} belongs to another project.`);
    return records;
  });

  const readDecision = (decisionId: string) =>
    sql
      .unsafe(`SELECT ${decisionColumns} FROM research_decisions WHERE decision_id = ?`, [
        decisionId,
      ])
      .pipe(
        Effect.mapError(storageError),
        Effect.flatMap(decodeDecisionRows),
        Effect.flatMap((rows) =>
          rows[0] === undefined
            ? Effect.fail(notFound(`Decision ${decisionId} was not found.`))
            : toLockedDecision(rows[0]),
        ),
      );

  const readCard = (cardId: string) =>
    sql
      .unsafe(`SELECT ${cardColumns} FROM research_decision_cards WHERE card_id = ?`, [cardId])
      .pipe(
        Effect.mapError(storageError),
        Effect.flatMap(decodeCardRows),
        Effect.flatMap((rows) =>
          rows[0] === undefined
            ? Effect.fail(notFound(`Decision card ${cardId} was not found.`))
            : toCard(rows[0]),
        ),
      );

  const writeCompass = (
    projectId: ProjectId,
    expectedRevision: number,
    change: (current: ResearchCompass) => {
      goal: string;
      constraints: ReadonlyArray<string>;
      enabled: boolean;
    },
  ) =>
    transaction(
      Effect.gen(function* () {
        const current = yield* compassGet({ projectId });
        if (current.revision !== expectedRevision)
          return yield* new ResearchError({
            reason: "revision_conflict",
            message: `The compass is at revision ${current.revision}, not ${expectedRevision}.`,
          });
        const next = change(current);
        const constraintsJson = yield* encodeJson(CompassConstraints, next.constraints);
        const updatedAt = yield* nowIso;
        yield* sql`
          INSERT INTO research_compass (project_id, revision, goal, constraints_json,
            direction_context_enabled, updated_at)
          VALUES (${projectId}, ${current.revision + 1}, ${next.goal}, ${constraintsJson},
            ${next.enabled ? 1 : 0}, ${updatedAt})
          ON CONFLICT (project_id) DO UPDATE SET revision = excluded.revision,
            goal = excluded.goal, constraints_json = excluded.constraints_json,
            direction_context_enabled = excluded.direction_context_enabled,
            updated_at = excluded.updated_at
        `;
        return yield* compassGet({ projectId });
      }),
    );

  const compassUpdate = Effect.fn("ResearchService.compassUpdate")(function* (
    input: ResearchCompassUpdateInput,
  ) {
    return yield* writeCompass(input.projectId, input.expectedRevision, (current) => ({
      goal: input.goal,
      constraints: input.constraints,
      enabled: current.directionContextEnabled,
    }));
  });

  const directionContextSet = Effect.fn("ResearchService.directionContextSet")(function* (
    input: ResearchDirectionContextSetInput,
  ) {
    return yield* writeCompass(input.projectId, input.expectedRevision, (current) => ({
      goal: current.goal,
      constraints: current.constraints,
      enabled: input.enabled,
    }));
  });

  const insertDecision = Effect.fn("ResearchService.insertDecision")(function* (decision: {
    projectId: ProjectId;
    cardId: string | null;
    threadId: ThreadId | null;
    question: string;
    choice: typeof DecisionChoice.Type;
    rules: typeof ResearchLockRules.Type;
  }) {
    const decisionId = yield* newResearchId("rd");
    const lockedAt = yield* nowIso;
    const choiceJson = yield* encodeJson(DecisionChoice, decision.choice);
    const rulesJson = yield* encodeJson(ResearchLockRules, decision.rules);
    yield* sql`
        INSERT INTO research_decisions (decision_id, project_id, card_id, thread_id, question,
          choice_json, rules_json, status, locked_at, withdrawn_at)
        VALUES (${decisionId}, ${decision.projectId}, ${decision.cardId}, ${decision.threadId},
          ${decision.question}, ${choiceJson}, ${rulesJson}, 'locked', ${lockedAt}, NULL)
      `.pipe(Effect.mapError(storageError));
    return yield* readDecision(decisionId);
  });

  const decisionLock = Effect.fn("ResearchService.decisionLock")(function* (
    input: ResearchDecisionLockInput,
  ) {
    if (input.threadId !== undefined)
      yield* requireThreadInProject(input.threadId, input.projectId);
    return yield* transaction(
      insertDecision({
        projectId: input.projectId,
        cardId: null,
        threadId: input.threadId ?? null,
        question: input.question,
        choice: {
          optionId: null,
          label: input.label,
          rationale: input.rationale ?? "",
          proposedBy: "user",
        },
        rules: input.rules ?? [],
      }),
    );
  });

  const decisionWithdraw = Effect.fn("ResearchService.decisionWithdraw")(function* (
    input: ResearchDecisionWithdrawInput,
  ) {
    return yield* transaction(
      Effect.gen(function* () {
        const decision = yield* readDecision(input.decisionId);
        if (decision.status !== "locked")
          return yield* stateConflict("This decision was already withdrawn.");
        const at = yield* nowIso;
        yield* sql`
          UPDATE research_decisions SET status = 'withdrawn', withdrawn_at = ${at}
          WHERE decision_id = ${decision.id}
        `;
        if (decision.cardId !== null)
          yield* sql`
            UPDATE research_decision_cards SET status = 'open', inbox_state = 'active',
              locked_decision_id = NULL, updated_at = ${at}
            WHERE card_id = ${decision.cardId} AND locked_decision_id = ${decision.id}
          `;
        return yield* readDecision(decision.id);
      }),
    );
  });

  const insertCard = Effect.fn("ResearchService.insertCard")(function* (card: {
    projectId: ProjectId;
    threadId: ThreadId | null;
    author: "agent" | "user";
    sourceMessageId: string | null;
    blockSha256: string | null;
    kind: string;
    question: string;
    options: ReadonlyArray<ResearchDecisionOption>;
  }) {
    const cardId = yield* newResearchId("rcard");
    const at = yield* nowIso;
    const optionsJson = yield* encodeJson(ResearchDecisionOptions, card.options);
    yield* sql`
        INSERT INTO research_decision_cards (card_id, project_id, thread_id, author,
          source_message_id, block_sha256, kind, question, options_json, status, inbox_state,
          locked_decision_id, created_at, updated_at)
        VALUES (${cardId}, ${card.projectId}, ${card.threadId}, ${card.author},
          ${card.sourceMessageId}, ${card.blockSha256}, ${card.kind}, ${card.question},
          ${optionsJson}, 'open', 'active', NULL, ${at}, ${at})
      `.pipe(Effect.mapError(storageError));
    return yield* readCard(cardId);
  });

  const cardCreate = Effect.fn("ResearchService.cardCreate")(function* (
    input: ResearchCardCreateInput,
  ) {
    if (input.threadId !== undefined)
      yield* requireThreadInProject(input.threadId, input.projectId);
    return yield* insertCard({
      projectId: input.projectId,
      threadId: input.threadId ?? null,
      author: "user",
      sourceMessageId: null,
      blockSha256: null,
      kind: input.kind,
      question: input.question,
      options: input.options,
    });
  });

  const agentCardFor = (threadId: ThreadId, messageId: string) =>
    sql
      .unsafe(
        `SELECT ${cardColumns} FROM research_decision_cards
         WHERE author = 'agent' AND thread_id = ? AND source_message_id = ?`,
        [threadId, messageId],
      )
      .pipe(
        Effect.mapError(storageError),
        Effect.flatMap(decodeCardRows),
        Effect.flatMap((rows) =>
          rows[0] === undefined
            ? Effect.succeed(null)
            : Effect.map(toCard(rows[0]), (card) => card),
        ),
      );

  const asAgentProposal = (card: ResearchDecisionCard) =>
    card.author === "agent"
      ? Effect.succeed(card satisfies ResearchAgentProposal)
      : Effect.fail(storageError(new Error("An agent card was stored as a user card.")));

  const readProposal = Effect.fn("ResearchService.readProposal")(function* (
    input: ResearchCardFromAgentMessageInput,
    bounded: boolean,
  ) {
    const records = yield* threadProject(input.threadId);
    const messages = yield* threads
      .getMessagesById(input.threadId, [input.messageId])
      .pipe(Effect.mapError(() => notFound(`Message ${input.messageId} was not found.`)));
    const message = messages.get(input.messageId);
    if (message === undefined || message.threadId !== input.threadId)
      return yield* notFound(`Message ${input.messageId} was not found.`);
    if (message.role !== "assistant")
      return yield* invalid("Only an agent's own message can propose a decision card.");
    if (message.streaming)
      return yield* stateConflict("The agent message is still streaming; read it once complete.");
    const parsed = parseResearchDecisionBlock(message.text);
    if (parsed.type === "plain_text")
      return { type: "plain_text", text: parsed.text, reason: parsed.reason } as const;
    if (bounded) {
      if (parsed.body.kind !== "proposal") return yield* invalid("A proposal block is required.");
      const owner = { projectId: records.thread.projectId, threadId: input.threadId };
      for (const option of parsed.body.options) {
        if (
          option.rationale === undefined ||
          option.cost === undefined ||
          option.recommended === undefined
        )
          return yield* invalid("Each proposal option requires rationale, cost and recommended.");
        const ref = option.evidenceRef;
        if (ref === undefined) continue;
        if (ref.type === "thread_run") {
          if (ref.threadId !== input.threadId || !records.runs.some((run) => run.id === ref.runId))
            return yield* invalid("Unknown thread run in proposal.");
        } else if (ref.type === "evidence") {
          const rows =
            yield* sql`SELECT 1 FROM research_evidence WHERE evidence_id = ${ref.evidenceId}
            AND project_id = ${owner.projectId} AND thread_id = ${owner.threadId}`.pipe(
              Effect.mapError(storageError),
            );
          if (!rows.length) return yield* invalid("Unknown evidence in proposal.");
        } else {
          const report = yield* review.withOwnedReport(
            owner,
            ref.reportId,
            review.reportRead({ reportId: ref.reportId, version: ref.version }),
          );
          if (ref.lineStart > ref.lineEnd || ref.lineEnd > sourceLines(report.markdown).length)
            return yield* invalid("Invalid report line range in proposal.");
        }
      }
    }
    const existing = yield* agentCardFor(input.threadId, input.messageId);
    if (existing !== null) return { type: "card", card: yield* asAgentProposal(existing) } as const;
    const card = yield* insertCard({
      projectId: records.thread.projectId,
      threadId: input.threadId,
      author: "agent",
      sourceMessageId: input.messageId,
      blockSha256: sha256Hex(parsed.blockText),
      kind: parsed.body.kind,
      question: parsed.body.question,
      options: parsed.body.options.map((option) => ({
        id: option.id,
        label: option.label,
        rationale: option.rationale ?? "",
        cost: option.cost ?? "",
        recommended: option.recommended ?? false,
        evidenceRef: option.evidenceRef ?? null,
      })),
    });
    return { type: "card", card: yield* asAgentProposal(card) } as const;
  });

  const cardFromAgentMessage = (input: ResearchCardFromAgentMessageInput) =>
    readProposal(input, false);
  const cardPropose = Effect.fn("ResearchService.cardPropose")(function* (
    input: ResearchCardFromAgentMessageInput,
  ) {
    const result = yield* transaction(readProposal(input, true));
    if (result.type !== "card") return yield* invalid("The message has no valid proposal block.");
    return result.card;
  });

  const cardSelect = Effect.fn("ResearchService.cardSelect")(function* (
    input: ResearchCardSelectInput,
  ) {
    return yield* transaction(
      Effect.gen(function* () {
        const card = yield* readCard(input.cardId);
        if (card.status !== "open")
          return yield* stateConflict("This card is already locked; withdraw its decision first.");
        const option = card.options.find((candidate) => candidate.id === input.optionId);
        if (option === undefined)
          return yield* invalid(`Option ${input.optionId} is not on this card.`);
        const decision = yield* insertDecision({
          projectId: card.projectId,
          cardId: card.id,
          threadId: card.threadId,
          question: card.question,
          choice: {
            optionId: option.id,
            label: option.label,
            rationale: option.rationale,
            proposedBy: card.author,
          },
          rules: input.rules ?? [],
        });
        const at = yield* nowIso;
        yield* sql`
          UPDATE research_decision_cards SET status = 'locked', inbox_state = 'read',
            locked_decision_id = ${decision.id}, updated_at = ${at}
          WHERE card_id = ${card.id}
        `;
        return { card: yield* readCard(card.id), decision } satisfies ResearchCardSelectResult;
      }),
    );
  });

  const inboxList = Effect.fn("ResearchService.inboxList")(function* (
    input: ResearchInboxListInput,
  ) {
    const states = input.states ?? ["active", "hold", "read"];
    const rows = yield* sql
      .unsafe(
        `SELECT ${cardColumns} FROM research_decision_cards
         WHERE project_id = ? AND inbox_state IN (${states.map(() => "?").join(", ")})
         ORDER BY created_at DESC, card_id`,
        [input.projectId, ...states],
      )
      .pipe(Effect.mapError(storageError), Effect.flatMap(decodeCardRows));
    return { cards: yield* Effect.forEach(rows, toCard) } satisfies ResearchInboxListResult;
  });

  const inboxSetState = Effect.fn("ResearchService.inboxSetState")(function* (
    input: ResearchInboxSetStateInput,
  ) {
    const card = yield* readCard(input.cardId);
    const at = yield* nowIso;
    yield* sql`
      UPDATE research_decision_cards SET inbox_state = ${input.state}, updated_at = ${at}
      WHERE card_id = ${card.id}
    `.pipe(Effect.mapError(storageError));
    return yield* readCard(card.id);
  });

  const evidenceRows = (projectId: ProjectId, threadId: ThreadId | null) =>
    sql
      .unsafe(
        `SELECT ${evidenceColumns} FROM research_evidence
         WHERE project_id = ? AND (? IS NULL OR thread_id = ?)
         ORDER BY recorded_at, evidence_id`,
        [projectId, threadId, threadId],
      )
      .pipe(
        Effect.mapError(storageError),
        Effect.flatMap(decodeEvidenceRows),
        Effect.flatMap(Effect.forEach(toEvidence)),
      );

  const evidenceLinkRun = Effect.fn("ResearchService.evidenceLinkRun")(function* (
    input: ResearchEvidenceLinkRunInput,
  ) {
    yield* requireThreadInProject(input.threadId, input.projectId);
    const result = yield* results
      .forRun(input.threadId, input.runId ?? null)
      .pipe(Effect.mapError((error) => storageError(error)));
    if (result === null)
      return yield* notFound(
        input.runId === undefined
          ? `Thread ${input.threadId} has no run yet.`
          : `Run ${input.runId} is not on thread ${input.threadId}.`,
      );
    const source: typeof ResearchEvidenceSource.Type = {
      type: "thread_run",
      threadId: input.threadId,
      runId: result.runId,
      runStatus: result.runStatus,
      outcome: result.outcome,
      reportedAt: result.reportedAt,
      summary: result.summary ?? null,
      commits: result.commits,
      branch: result.branch,
    };
    const evidenceId = yield* newResearchId("rev");
    const recordedAt = yield* nowIso;
    const sourceJson = yield* encodeJson(ResearchEvidenceSource, source);
    yield* sql`
      INSERT INTO research_evidence (evidence_id, project_id, thread_id, run_id, source_json,
        note, recorded_at)
      VALUES (${evidenceId}, ${input.projectId}, ${input.threadId}, ${result.runId},
        ${sourceJson}, ${input.note ?? ""}, ${recordedAt})
    `.pipe(Effect.mapError(storageError));
    const stored = yield* evidenceRows(input.projectId, input.threadId);
    const evidence = stored.find((item) => item.id === evidenceId);
    if (evidence === undefined) return yield* storageError(new Error("Evidence was not stored."));
    return evidence;
  });

  const evidenceList = Effect.fn("ResearchService.evidenceList")(function* (
    input: ResearchEvidenceListInput,
  ) {
    return { evidence: yield* evidenceRows(input.projectId, input.threadId ?? null) };
  });

  const threadContext = Effect.fn("ResearchService.threadContext")(function* (
    input: ResearchThreadContextInput,
  ) {
    const records = yield* threadProject(input.threadId);
    const projectId = records.thread.projectId;
    const compass = yield* compassGet({ projectId });
    const cards = yield* sql
      .unsafe(
        `SELECT ${cardColumns} FROM research_decision_cards WHERE thread_id = ?
         ORDER BY created_at, card_id`,
        [input.threadId],
      )
      .pipe(
        Effect.mapError(storageError),
        Effect.flatMap(decodeCardRows),
        Effect.flatMap(Effect.forEach(toCard)),
      );
    return {
      threadId: input.threadId,
      projectId,
      compassRevision: compass.revision,
      directionContext: {
        enabled: compass.directionContextEnabled,
        payload: compass.directionContextEnabled ? payloadFor(compass) : null,
      },
      lockedDecisions: compass.lockedDecisions,
      cards,
      evidence: yield* evidenceRows(projectId, input.threadId),
    } satisfies ResearchThreadContext;
  });

  const gateCheck = Effect.fn("ResearchService.gateCheck")(function* (
    input: ResearchGateCheckInput,
  ) {
    if (input.threadId !== undefined)
      yield* requireThreadInProject(input.threadId, input.projectId);
    if (input.subject.type === "proposal") {
      const card = yield* readCard(ResearchCardId.make(input.subject.cardId));
      if (card.projectId !== input.projectId)
        return yield* invalid("The proposal belongs to another project.");
      const optionId = input.subject.optionId;
      if (!card.options.some((option) => option.id === optionId))
        return yield* invalid(`Option ${optionId} is not on this card.`);
    }
    return yield* recordGate(input, yield* compassGet({ projectId: input.projectId }));
  });

  const gateOverrideRequest = Effect.fn("ResearchService.gateOverrideRequest")(function* (
    input: ResearchGateOverrideRequestInput,
  ) {
    return yield* transaction(
      Effect.gen(function* () {
        yield* approvals.requireBinding(input);
        const check = yield* readGate(input.checkId);
        if (check.verdict !== "conflict")
          return yield* stateConflict("Only a conflict can be overridden.");
        if (check.state === "overridden")
          return yield* stateConflict("This conflict was already overridden.");
        if (check.state === "awaiting_second_confirmation") return check;
        const confirmationId = yield* newResearchId("rconfirm");
        const at = yield* nowIso;
        yield* sql`
          UPDATE research_gate_checks SET state = 'awaiting_second_confirmation',
            confirmation_id = ${confirmationId}, override_requested_at = ${at}
          WHERE check_id = ${check.id} AND state = 'checked'
        `;
        return yield* readGate(check.id);
      }),
    );
  });

  const gateOverrideConfirm = Effect.fn("ResearchService.gateOverrideConfirm")(function* (
    input: ResearchGateOverrideConfirmInput,
  ) {
    return yield* transaction(
      Effect.gen(function* () {
        yield* approvals.requireBinding(input);
        const check = yield* readGate(input.checkId);
        if (check.state === "overridden")
          return yield* stateConflict("This conflict was already overridden.");
        if (check.state !== "awaiting_second_confirmation" || check.confirmationId === null)
          return yield* new ResearchError({
            reason: "confirmation_required",
            message: "Ask to override first, then confirm a second time.",
          });
        if (check.confirmationId !== input.confirmationId)
          return yield* new ResearchError({
            reason: "confirmation_required",
            message: "The confirmation does not match the pending override request.",
          });
        const at = yield* nowIso;
        yield* sql`
          UPDATE research_gate_checks SET state = 'overridden', override_reason = ${input.reason},
            overridden_at = ${at}
          WHERE check_id = ${check.id} AND state = 'awaiting_second_confirmation'
        `;
        return yield* readGate(check.id);
      }),
    );
  });

  const { latestVersion, ...review } = makeResearchReview({ sql, anchors, threadProject });

  const config = yield* Effect.serviceOption(ServerConfig);
  const archiveRoot =
    config._tag === "Some" && config.value.mode === "desktop"
      ? desktopArchiveRoot(config.value.baseDir, config.value.devUrl !== undefined)
      : undefined;
  return ResearchService.of({
    memorySearch: makeMemorySearch(sql, archiveRoot),
    ...review,
    ...makeResearchFeedback(sql, { latestVersion, reviewGet: review.reviewGet }, threads),
    approvalGateGet: approvals.approvalGateGet,
    directionInjectionHistory: Effect.fn("ResearchService.directionInjectionHistory")(
      function* (input) {
        yield* requireThreadInProject(input.threadId, input.projectId);
        return yield* directionInjectionHistory(sql, input);
      },
    ),
    compassGet,
    compassUpdate,
    directionContextSet,
    directionContextPreview,
    decisionLock,
    decisionWithdraw,
    cardCreate,
    cardFromAgentMessage,
    cardPropose,
    cardSelect,
    inboxList,
    inboxSetState,
    evidenceLinkRun,
    evidenceList,
    threadContext,
    gateCheck,
    gateOverrideRequest,
    gateOverrideConfirm,
  });
});

export const layer = Layer.effect(ResearchService, make).pipe(
  Layer.provide(ResearchAnchorWorker.layer),
);
