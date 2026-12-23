import { assert, describe, it } from "@effect/vitest";
import {
  MessageId,
  ProjectId,
  ResearchCardId,
  ResearchDecisionId,
  RunId,
  ThreadId,
  type OrchestrationV2AppThread,
  type OrchestrationV2ConversationMessage,
  type OrchestrationV2Run,
  type ResearchError,
} from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ThreadResultService from "../threadResults/ThreadResultService.ts";
import * as ResearchService from "./ResearchService.ts";

const projectId = ProjectId.make("project-r");
const otherProject = ProjectId.make("project-other");
const threadId = ThreadId.make("thread-r");
const foreignThread = ThreadId.make("thread-foreign");
const runId = RunId.make("run-1");

const block = (body: unknown) =>
  `결과 요약.\n\n\`\`\`ntpo-decision\n${JSON.stringify(body)}\n\`\`\``;
const proposal = {
  version: 1,
  kind: "proposal",
  question: "다음 실험은?",
  options: [
    { id: "a", label: "seed 3–6만 실행", cost: "2 GPU·h", recommended: true },
    { id: "b", label: "전체 재실행" },
  ],
};
const message = (
  id: string,
  role: OrchestrationV2ConversationMessage["role"],
  text: string,
  streaming = false,
) => [MessageId.make(id), { id: MessageId.make(id), threadId, role, text, streaming }] as const;
const messages = new Map([
  message("m-agent", "assistant", block(proposal)),
  message("m-broken", "assistant", '```ntpo-decision\n{"version":1,\n```'),
  message("m-user", "user", block(proposal)),
  message("m-streaming", "assistant", block(proposal), true),
]);

const threadFor = (id: ThreadId) =>
  ({
    id,
    projectId: id === foreignThread ? otherProject : projectId,
    branch: "feat/research",
    linkedPullRequest: null,
    pullRequests: [],
  }) as unknown as OrchestrationV2AppThread;
const runs = [
  { id: runId, ordinal: 1, status: "completed", userMessageId: MessageId.make("m-user") },
] as unknown as ReadonlyArray<OrchestrationV2Run>;

const testLayer = ResearchService.layer.pipe(
  Layer.provide(ThreadResultService.layer),
  Layer.provideMerge(
    Layer.mock(ThreadManagementService.ThreadManagementService)({
      getThreadRecords: (id) =>
        Effect.succeed({ thread: threadFor(id), runs, messages: [], subagents: [] } as never),
      getMessagesById: (_threadId, ids) =>
        Effect.succeed(
          new Map(
            ids.flatMap((id) => {
              const found = messages.get(id);
              return found === undefined ? [] : [[id, found] as const];
            }),
          ) as never,
        ),
    }),
  ),
  Layer.provideMerge(SqlitePersistence.layerMemory),
);

const reason = <A, R>(effect: Effect.Effect<A, ResearchError, R>) =>
  Effect.map(Effect.flip(effect), (error) => error.reason);

describe("ResearchService", () => {
  it.effect(
    "keeps the direction context off by default and attaches stable bytes once opted in",
    () =>
      Effect.gen(function* () {
        const research = yield* ResearchService.ResearchService;
        const initial = yield* research.compassGet({ projectId });
        assert.strictEqual(initial.revision, 0);
        assert.isFalse(initial.directionContextEnabled);
        const offPreview = yield* research.directionContextPreview({ projectId });
        assert.isFalse(offPreview.enabled);
        assert.match(offPreview.payload.text, /^NTPO_DIRECTION_V1\n/);
        const offContext = yield* research.threadContext({ threadId });
        assert.deepStrictEqual(offContext.directionContext, { enabled: false, payload: null });

        const updated = yield* research.compassUpdate({
          projectId,
          expectedRevision: 0,
          goal: "기준선 재현",
          constraints: ["데이터셋 v2 고정"],
        });
        assert.strictEqual(updated.revision, 1);
        assert.strictEqual(
          yield* reason(
            research.directionContextSet({ projectId, expectedRevision: 0, enabled: true }),
          ),
          "revision_conflict",
        );
        const enabled = yield* research.directionContextSet({
          projectId,
          expectedRevision: 1,
          enabled: true,
        });
        assert.isTrue(enabled.directionContextEnabled);
        const first = yield* research.directionContextPreview({ projectId });
        const second = yield* research.directionContextPreview({ projectId });
        assert.deepStrictEqual(second, first);
        assert.strictEqual(
          first.payload.byteLength,
          new TextEncoder().encode(first.payload.text).length,
        );
        const onContext = yield* research.threadContext({ threadId });
        assert.deepStrictEqual(onContext.directionContext, {
          enabled: true,
          payload: first.payload,
        });

        yield* research.decisionLock({ projectId, question: "기준 모델", label: "baseline-v2" });
        const afterLock = yield* research.directionContextPreview({ projectId });
        assert.notStrictEqual(afterLock.payload.sha256, first.payload.sha256);
        assert.include(afterLock.payload.text, "baseline-v2");
        const disabled = yield* research.directionContextSet({
          projectId,
          expectedRevision: 2,
          enabled: false,
        });
        assert.isFalse(disabled.directionContextEnabled);
        assert.isNull((yield* research.threadContext({ threadId })).directionContext.payload);
      }).pipe(Effect.provide(testLayer)),
  );

  it.effect("searches research memory on a server without a desktop archive", () =>
    Effect.gen(function* () {
      const research = yield* ResearchService.ResearchService;
      const sql = yield* SqlClient.SqlClient;
      yield* sql`INSERT INTO projection_projects(project_id,title,workspace_root,scripts_json,created_at,updated_at) VALUES (${projectId},'Web','/web','[]','t','t')`;
      yield* research.decisionLock({ projectId, question: "지연 지표", label: "p95" });
      const result = yield* research.memorySearch({ query: "지연 지표는" });
      assert.deepStrictEqual(
        result.hits.map((hit) => [hit.kind, hit.store, hit.projectTitle]),
        [["decision", "research", "Web"]],
      );
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect(
    "locks a selected option instantly and reopens the card when the decision is withdrawn",
    () =>
      Effect.gen(function* () {
        const research = yield* ResearchService.ResearchService;
        const card = yield* research.cardCreate({
          projectId,
          threadId,
          kind: "question",
          question: "어떤 데이터셋?",
          options: [
            {
              id: "v2",
              label: "v2",
              rationale: "",
              cost: "",
              recommended: true,
              evidenceRef: null,
            },
            {
              id: "v3",
              label: "v3",
              rationale: "",
              cost: "1d",
              recommended: false,
              evidenceRef: null,
            },
          ],
        });
        assert.strictEqual(card.author, "user");
        assert.strictEqual(
          yield* reason(
            research.cardCreate({
              projectId,
              threadId: foreignThread,
              kind: "question",
              question: "q",
              options: [
                {
                  id: "a",
                  label: "a",
                  rationale: "",
                  cost: "",
                  recommended: false,
                  evidenceRef: null,
                },
              ],
            }),
          ),
          "invalid",
        );
        const held = yield* research.inboxSetState({ cardId: card.id, state: "hold" });
        assert.strictEqual(held.inbox, "hold");
        assert.lengthOf((yield* research.inboxList({ projectId, states: ["hold"] })).cards, 1);
        assert.strictEqual(
          yield* reason(research.cardSelect({ cardId: card.id, optionId: "v9" })),
          "invalid",
        );
        const selected = yield* research.cardSelect({ cardId: card.id, optionId: "v2" });
        assert.strictEqual(selected.card.status, "locked");
        assert.strictEqual(selected.card.inbox, "read");
        assert.strictEqual(selected.card.lockedDecisionId, selected.decision.id);
        assert.deepStrictEqual(selected.decision.choice, {
          optionId: "v2",
          label: "v2",
          rationale: "",
          proposedBy: "user",
        });
        assert.strictEqual(
          yield* reason(research.cardSelect({ cardId: card.id, optionId: "v3" })),
          "state_conflict",
        );
        const compass = yield* research.compassGet({ projectId });
        assert.deepStrictEqual(
          compass.lockedDecisions.map((decision) => decision.id),
          [selected.decision.id],
        );
        const withdrawn = yield* research.decisionWithdraw({
          decisionId: selected.decision.id,
          confirm: true,
        });
        assert.strictEqual(withdrawn.status, "withdrawn");
        assert.deepStrictEqual(withdrawn.choice, selected.decision.choice);
        assert.isEmpty((yield* research.compassGet({ projectId })).lockedDecisions);
        const reopened = yield* research.inboxList({ projectId, states: ["active"] });
        assert.deepStrictEqual(
          reopened.cards.map((item) => [item.id, item.status, item.lockedDecisionId]),
          [[card.id, "open", null]],
        );
        const relocked = yield* research.cardSelect({ cardId: card.id, optionId: "v3" });
        assert.strictEqual(relocked.decision.choice.optionId, "v3");
        assert.strictEqual(
          yield* reason(
            research.decisionWithdraw({ decisionId: selected.decision.id, confirm: true }),
          ),
          "state_conflict",
        );
      }).pipe(Effect.provide(testLayer)),
  );

  it.effect(
    "turns a completed agent block into one proposal card and leaves malformed text plain",
    () =>
      Effect.gen(function* () {
        const research = yield* ResearchService.ResearchService;
        const created = yield* research.cardFromAgentMessage({
          threadId,
          messageId: MessageId.make("m-agent"),
        });
        assert.strictEqual(created.type, "card");
        if (created.type !== "card") return;
        assert.strictEqual(created.card.author, "agent");
        assert.strictEqual(created.card.source.messageId, "m-agent");
        assert.deepStrictEqual(
          created.card.options.map((option) => [option.id, option.recommended, option.cost]),
          [
            ["a", true, "2 GPU·h"],
            ["b", false, ""],
          ],
        );
        const again = yield* research.cardFromAgentMessage({
          threadId,
          messageId: MessageId.make("m-agent"),
        });
        assert.deepStrictEqual(again, created);
        const broken = yield* research.cardFromAgentMessage({
          threadId,
          messageId: MessageId.make("m-broken"),
        });
        assert.deepStrictEqual(broken, {
          type: "plain_text",
          text: '```ntpo-decision\n{"version":1,\n```',
          reason: "invalid_json",
        });
        assert.lengthOf((yield* research.inboxList({ projectId })).cards, 1);
        assert.strictEqual(
          yield* reason(
            research.cardFromAgentMessage({ threadId, messageId: MessageId.make("m-user") }),
          ),
          "invalid",
        );
        assert.strictEqual(
          yield* reason(
            research.cardFromAgentMessage({ threadId, messageId: MessageId.make("m-streaming") }),
          ),
          "state_conflict",
        );
        const selected = yield* research.cardSelect({ cardId: created.card.id, optionId: "a" });
        assert.strictEqual(selected.decision.choice.proposedBy, "agent");
        assert.strictEqual(selected.decision.kind, "user_decision");
      }).pipe(Effect.provide(testLayer)),
  );

  it.effect(
    "links a thread run result as observed evidence and shows it in the thread context",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql`INSERT INTO thread_run_results (thread_id, run_id, report_json, reported_at)
        VALUES (${threadId}, ${runId}, '{"outcome":"succeeded","summary":"정확도 84.0%"}',
          '2026-12-05T01:00:00.000Z')`;
        const research = yield* ResearchService.ResearchService;
        const evidence = yield* research.evidenceLinkRun({ projectId, threadId, note: "R1 기준" });
        assert.deepStrictEqual(evidence.source, {
          type: "thread_run",
          threadId,
          runId,
          runStatus: "completed",
          outcome: "succeeded",
          reportedAt: "2026-12-05T01:00:00.000Z",
          summary: "정확도 84.0%",
          commits: [],
          branch: "feat/research",
        });
        assert.strictEqual(
          yield* reason(research.evidenceLinkRun({ projectId, threadId: foreignThread })),
          "invalid",
        );
        assert.strictEqual(
          yield* reason(
            research.evidenceLinkRun({ projectId, threadId, runId: RunId.make("run-missing") }),
          ),
          "not_found",
        );
        const context = yield* research.threadContext({ threadId });
        assert.strictEqual(context.projectId, projectId);
        assert.deepStrictEqual(
          context.evidence.map((item) => item.id),
          [evidence.id],
        );
        assert.deepStrictEqual(
          (yield* research.evidenceList({ projectId })).evidence.map((item) => item.note),
          ["R1 기준"],
        );
      }).pipe(Effect.provide(testLayer)),
  );

  it.effect("overrides a conflict only after a recorded second confirmation", () =>
    Effect.gen(function* () {
      const research = yield* ResearchService.ResearchService;
      yield* research.decisionLock({
        projectId,
        question: "seed",
        label: "seed 1 고정",
        rules: [{ kind: "parameter", flag: "--seed", equals: "1" }],
      });
      const unverified = yield* research.gateCheck({
        projectId,
        subject: { type: "command", command: "python train.py" },
      });
      assert.strictEqual(unverified.verdict, "unverified");
      const aligned = yield* research.gateCheck({
        projectId,
        subject: { type: "command", command: "python train.py --seed 1" },
      });
      assert.strictEqual(aligned.verdict, "aligned");
      assert.strictEqual(
        yield* reason(research.gateOverrideRequest({ checkId: aligned.id })),
        "state_conflict",
      );
      const conflict = yield* research.gateCheck({
        projectId,
        threadId,
        subject: { type: "command", command: "python train.py --seed 3" },
      });
      assert.strictEqual(conflict.verdict, "conflict");
      assert.strictEqual(conflict.state, "checked");
      assert.strictEqual(
        yield* reason(
          research.gateOverrideConfirm({
            checkId: conflict.id,
            confirmationId: "guess",
            reason: "seed sweep",
          }),
        ),
        "confirmation_required",
      );
      const requested = yield* research.gateOverrideRequest({ checkId: conflict.id });
      assert.strictEqual(requested.state, "awaiting_second_confirmation");
      assert.isNull(requested.override);
      const confirmationId = requested.confirmationId;
      assert.isNotNull(confirmationId);
      if (confirmationId === null) return;
      assert.deepStrictEqual(
        yield* research.gateOverrideRequest({ checkId: conflict.id }),
        requested,
      );
      assert.strictEqual(
        yield* reason(
          research.gateOverrideConfirm({
            checkId: conflict.id,
            confirmationId: "rconfirm_wrong",
            reason: "seed sweep",
          }),
        ),
        "confirmation_required",
      );
      const overridden = yield* research.gateOverrideConfirm({
        checkId: conflict.id,
        confirmationId,
        reason: "seed sweep",
      });
      assert.strictEqual(overridden.state, "overridden");
      assert.strictEqual(overridden.verdict, "conflict");
      assert.strictEqual(overridden.override?.reason, "seed sweep");
      assert.isNull(overridden.confirmationId);
      assert.strictEqual(
        yield* reason(
          research.gateOverrideConfirm({ checkId: conflict.id, confirmationId, reason: "again" }),
        ),
        "state_conflict",
      );
      const card = yield* research.cardCreate({
        projectId,
        kind: "proposal",
        question: "q",
        options: [
          { id: "a", label: "a", rationale: "", cost: "", recommended: false, evidenceRef: null },
        ],
      });
      const onProposal = yield* research.gateCheck({
        projectId,
        subject: { type: "proposal", cardId: card.id, optionId: "a" },
      });
      assert.strictEqual(onProposal.verdict, "unverified");
      assert.strictEqual(
        yield* reason(
          research.gateCheck({
            projectId: otherProject,
            subject: { type: "proposal", cardId: card.id, optionId: "a" },
          }),
        ),
        "invalid",
      );
      assert.strictEqual(
        yield* reason(
          research.decisionWithdraw({
            decisionId: ResearchDecisionId.make("rd_missing"),
            confirm: true,
          }),
        ),
        "not_found",
      );
      assert.strictEqual(
        yield* reason(research.inboxSetState({ cardId: ResearchCardId.make("x"), state: "read" })),
        "not_found",
      );
    }).pipe(Effect.provide(testLayer)),
  );
});
