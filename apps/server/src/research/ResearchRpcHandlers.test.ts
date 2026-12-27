import { AuthSessionId } from "@ntpo/contracts";
import { SocketSession } from "../auth/SessionSocketLifetime.ts";
import { desktopMemoryConfig } from "./ResearchMemory.testkit.ts";
import { assert, it } from "@effect/vitest";
import {
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  MessageId,
  ProjectId,
  ProviderInstanceId,
  ResearchReportId,
  RuntimeRequestId,
  RESEARCH_WS_METHODS,
  RunId,
  ThreadId,
  WsRpcGroup,
  type AuthEnvironmentScope,
} from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as RpcTest from "effect/rpc/RpcTest";

import * as RpcAuthorization from "../auth/RpcAuthorization.ts";
import { RpcInstrumentation } from "../observability/RpcInstrumentation.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ThreadResultService from "../threadResults/ThreadResultService.ts";
import { ProviderInstanceRegistry } from "../provider/ProviderInstanceRegistry.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import { TextGeneration } from "../textGeneration/TextGeneration.ts";
import * as Allocation from "./ResearchAllocation.testkit.ts";
import { evidence, measured, seedStudy } from "./ResearchStudyReports.testkit.ts";
import { makeResearchRpcHandlers, ServerWsResearchRpcGroup } from "./ResearchRpcHandlers.ts";
import * as ResearchService from "./ResearchService.ts";

import * as SqlClient from "effect/sql/SqlClient";
import { makeResearchFeedback } from "./ResearchFeedback.ts";
import { OrchestratorDispatchError } from "../orchestration-v2/Orchestrator.ts";

const projectId = ProjectId.make("project-rpc");
const threadId = ThreadId.make("thread-rpc");
const agentMessage = MessageId.make("m-agent");

const serviceLayer = ResearchService.layer.pipe(
  Layer.provide(ThreadResultService.layer),
  Layer.provideMerge(
    Layer.mock(ThreadManagementService.ThreadManagementService)({
      getThreadRecords: (id) =>
        Effect.succeed({
          thread: { id, projectId, branch: null, linkedPullRequest: null, pullRequests: [] },
          runs: [
            {
              id: RunId.make("run-rpc"),
              ordinal: 1,
              status: "completed",
              userMessageId: agentMessage,
            },
          ],
          messages: [],
          subagents: [],
        } as never),
      getMessagesById: () =>
        Effect.succeed(
          new Map([
            [
              agentMessage,
              {
                id: agentMessage,
                threadId,
                role: "assistant",
                streaming: false,
                text: '```ntpo-decision\n{"version":1,"kind":"question","question":"q?","options":[{"id":"a","label":"A"}]}\n```',
              },
            ],
          ]) as never,
        ),
    }),
  ),
  Layer.provideMerge(SqlitePersistence.layerMemory),
  Layer.provide(desktopMemoryConfig),
);

const clientWith = (scopes: ReadonlyArray<AuthEnvironmentScope>) =>
  Effect.gen(function* () {
    const handlers = yield* makeResearchRpcHandlers();
    return yield* RpcTest.makeClient(ServerWsResearchRpcGroup).pipe(
      Effect.provide(
        Layer.mergeAll(
          ServerWsResearchRpcGroup.toLayer(handlers),
          RpcAuthorization.layer(scopes),
          Layer.succeed(RpcInstrumentation)((effect) => effect),
        ),
      ),
    );
  });

it.effect("round-trips compass, gate, card and review calls through the ws RPC group", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const client = yield* clientWith([AuthOrchestrationReadScope, AuthOrchestrationOperateScope]);
      const compass = yield* client[RESEARCH_WS_METHODS.compassUpdate]({
        projectId,
        expectedRevision: 0,
        goal: "재현",
        constraints: [],
      });
      assert.strictEqual(compass.revision, 1);
      const stale = yield* Effect.flip(
        client[RESEARCH_WS_METHODS.compassUpdate]({
          projectId,
          expectedRevision: 0,
          goal: "x",
          constraints: [],
        }),
      );
      assert.strictEqual(stale._tag, "ResearchError");
      if (stale._tag === "ResearchError") assert.strictEqual(stale.reason, "revision_conflict");
      yield* client[RESEARCH_WS_METHODS.directionContextSet]({
        projectId,
        expectedRevision: 1,
        enabled: true,
      });
      const preview = yield* client[RESEARCH_WS_METHODS.directionContextPreview]({ projectId });
      assert.isTrue(preview.enabled);
      assert.match(preview.payload.sha256, /^[0-9a-f]{64}$/);
      const context = yield* client[RESEARCH_WS_METHODS.threadContext]({ threadId });
      assert.deepStrictEqual(context.directionContext.payload, preview.payload);

      yield* client[RESEARCH_WS_METHODS.decisionLock]({
        projectId,
        question: "데이터",
        label: "원본 보호",
        rules: [{ kind: "protected_path", glob: "data/raw/**", forbid: ["write"] }],
      });
      const check = yield* client[RESEARCH_WS_METHODS.gateCheck]({
        projectId,
        subject: { type: "file_change", path: "data/raw/a.csv", change: "write" },
      });
      assert.strictEqual(check.verdict, "conflict");
      const requested = yield* client[RESEARCH_WS_METHODS.gateOverrideRequest]({
        checkId: check.id,
      });
      const confirmed = yield* client[RESEARCH_WS_METHODS.gateOverrideConfirm]({
        checkId: check.id,
        confirmationId: requested.confirmationId ?? "",
        reason: "재생성 스크립트",
      });
      assert.strictEqual(confirmed.state, "overridden");

      const fromAgent = yield* client[RESEARCH_WS_METHODS.cardFromAgentMessage]({
        threadId,
        messageId: agentMessage,
      });
      assert.strictEqual(fromAgent.type, "card");
      if (fromAgent.type !== "card") return;
      const selected = yield* client[RESEARCH_WS_METHODS.cardSelect]({
        cardId: fromAgent.card.id,
        optionId: "a",
      });
      assert.strictEqual(selected.card.status, "locked");
      const inbox = yield* client[RESEARCH_WS_METHODS.inboxList]({ projectId, states: ["read"] });
      assert.deepStrictEqual(
        inbox.cards.map((card) => card.id),
        [fromAgent.card.id],
      );

      const report = yield* client[RESEARCH_WS_METHODS.reportPublish]({
        projectId,
        title: "보고서",
        markdown: "# 제목\n\n본문 문단 😀\n",
      });
      const review = yield* client[RESEARCH_WS_METHODS.reviewCommentAdd]({
        reportId: report.reportId,
        expectedRound: 1,
        lineStart: 3,
        lineEnd: 3,
        quote: "본문",
        body: "근거?",
      });
      assert.strictEqual(review.comments[0]?.anchor.text, "본문 문단 😀");
      const fetched = yield* client[RESEARCH_WS_METHODS.reviewGet]({ reportId: report.reportId });
      assert.deepStrictEqual(fetched, review);
      const document = yield* client[RESEARCH_WS_METHODS.reportRead]({ reportId: report.reportId });
      assert.strictEqual(document.version.sha256, report.sha256);

      const proposal = { projectId, kind: "setup_draft" as const, scopeKey: "not-a-thread" };
      assert.isTrue(
        yield* Effect.isFailure(
          client[RESEARCH_WS_METHODS.workspaceStateSet]({ ...proposal, payloadJson: "{}" }),
        ),
      );
      assert.isTrue(
        yield* Effect.isFailure(client[RESEARCH_WS_METHODS.workspaceStateGet](proposal)),
      );
      const emptyState = yield* client[RESEARCH_WS_METHODS.workspaceStateGet]({
        projectId,
        kind: "study_team",
      });
      assert.isNull(emptyState.payloadJson);
      const savedState = yield* client[RESEARCH_WS_METHODS.workspaceStateSet]({
        projectId,
        kind: "study_team",
        payloadJson: JSON.stringify([{ id: "s1", name: "Lead", bot: "", scope: "none" }]),
      });
      assert.isNotNull(savedState.updatedAt);
      const loadedState = yield* client[RESEARCH_WS_METHODS.workspaceStateGet]({
        projectId,
        kind: "study_team",
      });
      assert.strictEqual(loadedState.payloadJson, savedState.payloadJson);
      const clearedState = yield* client[RESEARCH_WS_METHODS.workspaceStateSet]({
        projectId,
        kind: "study_team",
        payloadJson: null,
      });
      assert.isNull(clearedState.payloadJson);
      const stages = { projectId, kind: "study_stages" as const };
      const scoped = { ...stages, scopeKey: "study-a" };
      yield* client[RESEARCH_WS_METHODS.workspaceStateSet]({
        ...stages,
        payloadJson: '{"presetId":"analysis"}',
      });
      yield* client[RESEARCH_WS_METHODS.workspaceStateSet]({
        ...scoped,
        payloadJson: '{"presetId":"local-code"}',
      });
      assert.equal(
        (yield* client[RESEARCH_WS_METHODS.workspaceStateGet](scoped)).payloadJson,
        '{"presetId":"local-code"}',
      );
      yield* client[RESEARCH_WS_METHODS.workspaceStateSet]({ ...scoped, payloadJson: null });
      assert.equal(
        (yield* client[RESEARCH_WS_METHODS.workspaceStateGet](stages)).payloadJson,
        '{"presetId":"analysis"}',
      );
    }).pipe(Effect.provide(serviceLayer)),
  ),
);

it.effect("lets a reader read research state but not change it", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const reader = yield* clientWith([AuthOrchestrationReadScope]);
      const compass = yield* reader[RESEARCH_WS_METHODS.compassGet]({ projectId });
      assert.strictEqual(compass.revision, 0);
      const denied = yield* Effect.flip(
        reader[RESEARCH_WS_METHODS.decisionLock]({ projectId, question: "q", label: "l" }),
      );
      assert.strictEqual(denied._tag, "EnvironmentAuthorizationError");
      const target = { projectId, reportId: ResearchReportId.make("missing") };
      const rejected = yield* Effect.flip(
        reader[RESEARCH_WS_METHODS.reviewFeedbackDispatch]({
          ...target,
          threadId,
          round: 1,
          version: 1,
          sha256: "0".repeat(64),
          requestId: "reader",
        }),
      );
      assert.equal(rejected._tag, "EnvironmentAuthorizationError");
      const guest = yield* clientWith([]);
      for (const rpc of [
        guest[RESEARCH_WS_METHODS.reviewFeedbackPreview](target).pipe(Effect.asVoid),
        guest[RESEARCH_WS_METHODS.reviewFeedbackHistory](target).pipe(Effect.asVoid),
        guest[RESEARCH_WS_METHODS.directionInjectionHistory]({
          projectId,
          threadId,
          runId: RunId.make("none"),
        }).pipe(Effect.asVoid),
        guest[RESEARCH_WS_METHODS.approvalGateGet]({
          projectId,
          threadId,
          requestId: RuntimeRequestId.make("none"),
        }).pipe(Effect.asVoid),
      ])
        assert.equal((yield* Effect.flip(rpc))._tag, "EnvironmentAuthorizationError");
      for (const method of Object.values(RESEARCH_WS_METHODS)) {
        assert.isTrue(WsRpcGroup.requests.has(method));
        assert.include(
          [AuthOrchestrationReadScope, AuthOrchestrationOperateScope],
          RpcAuthorization.requiredScopeForRpcMethod(method),
        );
      }
    }).pipe(Effect.provide(serviceLayer)),
  ),
);

it.effect(
  "keeps an unknown feedback submission reserved across repeated calls and reconciles a proven rejection",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const research = yield* ResearchService.ResearchService;
      const threads = yield* ThreadManagementService.ThreadManagementService;
      let submissions = 0;
      const feedback = makeResearchFeedback(
        sql,
        {
          reviewGet: research.reviewGet,
          latestVersion: (reportId) =>
            research.reportRead({ reportId }).pipe(Effect.map((document) => document.version)),
        },
        {
          ...threads,
          dispatch: (command) =>
            Effect.sync(() => {
              submissions++;
              return new OrchestratorDispatchError({
                commandId: command.commandId,
                commandType: command.type,
                cause: "Disconnected without receipt",
              });
            }).pipe(Effect.flatMap(Effect.fail)),
        },
      );
      const { reportId } = yield* research.reportPublish({
        projectId,
        threadId,
        title: "Report",
        markdown: "Paragraph",
      });
      const target = { projectId, reportId };
      yield* research.reviewCommentAdd({
        reportId,
        expectedRound: 1,
        lineStart: 1,
        lineEnd: 1,
        body: "Revise",
      });
      const preview = yield* feedback.reviewFeedbackPreview(target);
      const req = { ...preview, requestId: "first" };
      const first = yield* feedback.reviewFeedbackDispatch(req);
      assert.equal(first.outcome, "unknown");
      assert.isNull(first.runId);
      assert.deepEqual(yield* feedback.reviewFeedbackDispatch(req), first);
      assert.equal(
        (yield* Effect.flip(feedback.reviewFeedbackDispatch({ ...req, requestId: "second" })))
          .reason,
        "state_conflict",
      );
      assert.deepEqual(yield* feedback.reviewFeedbackHistory(target), [
        { ...first, latestVersion: 1, currentRound: 1, answerVersion: null },
      ]);
      assert.equal(submissions, 1);
      yield* sql`INSERT INTO orchestration_command_receipts(command_id,aggregate_kind,aggregate_id,accepted_at,result_sequence,status,error,command_type)
    VALUES (${first.messageId},'thread',${threadId},${first.dispatchedAt},0,'rejected','busy','message.dispatch')`;
      const history = yield* feedback.reviewFeedbackHistory(target);
      assert.equal(history[0]?.outcome, "not_submitted");
      assert.equal((yield* feedback.reviewFeedbackDispatch(req)).outcome, "not_submitted");
      assert.equal(submissions, 1);
      const next = yield* feedback.reviewFeedbackDispatch({ ...req, requestId: "explicit-retry" });
      assert.notEqual(next.messageId, first.messageId);
      assert.equal(submissions, 2);
      const [page] = yield* feedback.reviewFeedbackHistory({ ...target, limit: 1 });
      const [last] = yield* feedback.reviewFeedbackHistory({
        ...target,
        after: page!.messageId,
        limit: 1,
      });
      assert.notEqual(page!.messageId, last!.messageId);
    }).pipe(Effect.provide(serviceLayer)),
);

it.effect(
  "refuses oversized feedback without truncating anchors, mutating comments or reserving a send",
  () =>
    Effect.gen(function* () {
      const research = yield* ResearchService.ResearchService;
      const { reportId } = yield* research.reportPublish({
        projectId,
        threadId,
        title: "Long",
        markdown: "a".repeat(7950),
      });
      const target = { projectId, reportId };
      const review = yield* research.reviewCommentAdd({
        reportId,
        expectedRound: 1,
        lineStart: 1,
        lineEnd: 1,
        body: "Keep all the quoted text",
      });
      assert.equal(
        (yield* Effect.flip(research.reviewFeedbackPreview(target))).reason,
        "too_large",
      );
      assert.deepEqual((yield* research.reviewGet(target)).comments, review.comments);
      assert.isEmpty(yield* research.reviewFeedbackHistory(target));
      const many = yield* research.reportPublish({
        projectId,
        threadId,
        title: "Many",
        markdown: Array.from({ length: 17 }, (_, i) => String(i)).join("\n"),
      });
      for (let line = 1; line <= 17; line++)
        yield* research.reviewCommentAdd({
          reportId: many.reportId,
          expectedRound: 1,
          lineStart: line,
          lineEnd: line,
          body: "Revise",
        });
      assert.equal(
        (yield* Effect.flip(research.reviewFeedbackPreview({ projectId, reportId: many.reportId })))
          .reason,
        "too_large",
      );
    }).pipe(Effect.provide(serviceLayer)),
);

it.effect("exposes memory to the desktop socket and direct paired person browsers only", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`INSERT INTO projection_projects(project_id,title,workspace_root,scripts_json,created_at,updated_at) VALUES ('past','Past','/past','[]','t','t')`;
      yield* sql`INSERT INTO research_evidence VALUES ('e','past',NULL,NULL,'{}','p95 35ms','t')`;
      const scopes = [AuthOrchestrationReadScope];
      const local = yield* clientWith(scopes).pipe(
        Effect.provideService(SocketSession, {
          sessionId: AuthSessionId.make("test"),
          scopes,
          principalKind: "person",
          subject: "desktop-bootstrap",
          method: "bearer-access-token",
        }),
      );
      const result = yield* local[RESEARCH_WS_METHODS.memorySearch]({ query: "p95" });
      assert.strictEqual(result.hits[0]?.id, "e");
      const remote = yield* clientWith(scopes);
      assert.isTrue(
        yield* Effect.isFailure(remote[RESEARCH_WS_METHODS.memorySearch]({ query: "p95" })),
      );
      const browser = (
        browserScopes: ReadonlyArray<AuthEnvironmentScope>,
        subject = "paired-browser",
      ) =>
        clientWith(browserScopes).pipe(
          Effect.provideService(SocketSession, {
            sessionId: AuthSessionId.make("browser"),
            scopes: browserScopes,
            principalKind: "person",
            subject,
            method: "browser-session-cookie",
          }),
        );
      const person = [AuthOrchestrationReadScope, AuthOrchestrationOperateScope];
      const paired = yield* browser(person);
      assert.strictEqual(
        (yield* paired[RESEARCH_WS_METHODS.memorySearch]({ query: "p95" })).hits[0]?.id,
        "e",
      );
      for (const denied of [yield* browser(scopes), yield* browser(person, "reusable-dev-token")])
        assert.isTrue(
          yield* Effect.isFailure(denied[RESEARCH_WS_METHODS.memorySearch]({ query: "p95" })),
        );
    }).pipe(Effect.provide(serviceLayer)),
  ),
);

it.effect(
  "restricts independent review to a direct operator and reviews only the requested study revision",
  () =>
    Effect.gen(function* () {
      const file = yield* Allocation.dbFile;
      const route = {
        instanceId: ProviderInstanceId.make("api-fixture"),
        label: "Fixture",
        model: "test-model",
        destination: "https://model.example/v1",
      };
      yield* Effect.gen(function* () {
        yield* Allocation.project;
        const { person, first, latest } = yield* seedStudy(Allocation.projectId);
        const scopes = [AuthOrchestrationReadScope, AuthOrchestrationOperateScope];
        const input = { reportId: latest.shell.reportId, route };
        const method = RESEARCH_WS_METHODS.independentReviewRun;
        const reader = yield* clientWith([AuthOrchestrationReadScope]);
        assert.equal(
          (yield* Effect.flip(reader[method](input)))._tag,
          "EnvironmentAuthorizationError",
        );
        const unpaired = yield* clientWith(scopes);
        const denied = yield* Effect.flip(unpaired[method](input));
        assert.equal(denied._tag, "ResearchError");
        if (denied._tag === "ResearchError") assert.equal(denied.reason, "invalid");
        const client = yield* clientWith(scopes).pipe(Effect.provideService(SocketSession, person));
        const result = yield* client[method]({ ...input, version: first.shell.version });
        assert.equal(result.version, first.shell.version);
        assert.deepEqual(result.observations[0]?.evidenceIds, ["condition"]);
        assert.deepEqual(result.droppedCitations, ["baseline"]);
        assert.isFalse(result.commentRecorded);
        assert.isFalse(result.canAutoApprove);
        const stale = yield* Effect.flip(
          client[method]({ ...input, version: first.shell.version, recordComment: true }),
        );
        assert.equal(stale._tag, "ResearchError");
        if (stale._tag === "ResearchError") assert.equal(stale.reason, "revision_conflict");
        assert.isEmpty(
          (yield* client[RESEARCH_WS_METHODS.reviewGet]({ reportId: input.reportId })).comments,
        );
        const ordinary = yield* client[RESEARCH_WS_METHODS.reportPublish]({
          projectId: Allocation.projectId,
          title: "Notes",
          markdown: "# Notes",
        });
        const invalid = yield* Effect.flip(
          client[method]({ ...input, reportId: ordinary.reportId }),
        );
        assert.equal(invalid._tag, "ResearchError");
        if (invalid._tag === "ResearchError") assert.equal(invalid.reason, "invalid");
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            Allocation.app(file),
            ServerSettingsService.layerTest({
              textGenerators: {
                [route.instanceId]: {
                  kind: "openaiCompatible",
                  label: route.label,
                  model: route.model,
                  baseUrl: route.destination,
                  enabled: true,
                  apiKey: "",
                },
              },
            }),
            Layer.mock(ProviderInstanceRegistry)({ listInstances: Effect.succeed([]) }),
            Layer.mock(TextGeneration)({
              generateMasterReview: ({ prompt }) => {
                assert.include(prompt, evidence[1]!.text);
                assert.notInclude(prompt, evidence[0]!.text);
                assert.notInclude(prompt, measured.interpretation);
                return Effect.succeed({
                  observations: [
                    {
                      text: "Only the condition was reported.",
                      evidenceIds: ["baseline", "condition"],
                    },
                  ],
                  interpretations: [],
                  counterarguments: [],
                  questions: [],
                });
              },
            }),
          ),
        ),
      );
    }).pipe(Effect.provide(Allocation.host)),
);
