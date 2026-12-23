import { researchDispatchCause } from "./researchDispatchCause.ts";
import { dispatchFailure } from "../mcp/threadAccess.ts";
import { assert, it } from "@effect/vitest";
import {
  CommandId,
  EventId,
  MessageId,
  NodeId,
  ProjectId,
  ProviderDriverKind,
  ProviderSessionId,
  RuntimeRequestId,
  OrchestrationV2RpcSchemas,
  ThreadId,
  type ResearchApprovalOperation,
  type ResearchError,
} from "@ntpo/contracts";
import { checkpointWorkspace } from "@ntpo/provider-testing/replayWorkspace";
import { sha256Hex } from "@ntpo/shared/researchDirectionContext";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";
import * as Database from "../persistence/Sqlite.ts";
import { ClaudeProviderCapabilitiesV2 } from "../orchestration-v2/Adapters/ClaudeAdapterV2.ts";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as Worker from "../orchestration-v2/EffectWorker.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as Registry from "../orchestration-v2/ProviderAdapterRegistry.ts";
import * as Harness from "../orchestration-v2/testkit/ProviderReplayHarness.ts";
import { CLAUDE_MODEL_SELECTION as selection } from "../orchestration-v2/testkit/fixtures/shared.ts";
import {
  makeTestAdapter,
  type CapturedTurn,
} from "../orchestration-v2/testkit/testing/providerSwitchAdapter.ts";
import * as ThreadResult from "../threadResults/ThreadResultService.ts";
import * as Research from "./ResearchService.ts";

const projectId = ProjectId.make("research-project");
const other = ProjectId.make("unrelated-project");
const threadId = ThreadId.make("research-thread");
const driver = ProviderDriverKind.make("claudeAgent");
const failure = <A, R>(effect: Effect.Effect<A, ResearchError, R>) =>
  Effect.map(Effect.flip(effect), (error) => error.reason);

const runtime = Effect.fn("ResearchTest.runtime")(function* (worker: boolean) {
  const cwd = yield* checkpointWorkspace("research-runtime");
  const captured = yield* Ref.make<ReadonlyArray<CapturedTurn>>([]);
  const registry = Registry.layerFromAdapters([
    makeTestAdapter({
      instanceId: selection.instanceId,
      driver,
      capabilities: ClaudeProviderCapabilitiesV2,
      modelSelection: selection,
      capturedTurns: captured,
      responseByRunOrdinal: {},
      nativeThreadGeneration: yield* Ref.make(0),
    }),
  ]);
  const db = Database.layerMemory;
  const orchestration = Harness.layerWithRegistry(
    {
      name: "research-runtime",
      runtimePolicyOverride: {
        cwd,
        approvalPolicy: "never",
        sandboxPolicy: { type: "readOnly", access: { type: "fullAccess" }, networkAccess: false },
      },
    },
    registry,
    { databaseLayer: db, runEffectWorker: worker },
  );
  const layer = Research.layer.pipe(
    Layer.provide(ThreadResult.layer),
    Layer.provideMerge(Layer.merge(db, orchestration)),
  );
  const create = Orchestrator.OrchestratorV2.use((orch) =>
    orch.dispatch({
      type: "thread.create",
      commandId: CommandId.make("create"),
      threadId,
      projectId,
      title: "Research",
      modelSelection: selection,
      runtimeMode: "full-access",
      interactionMode: "default",
      branch: null,
      worktreePath: cwd,
      createdBy: "user",
      creationSource: "web",
    }),
  );
  return { layer, captured, create };
});

const settled = Effect.fn("ResearchTest.settled")(function* () {
  const orch = yield* Orchestrator.OrchestratorV2;
  const sink = yield* EventSink.EventSinkV2;
  yield* (yield* Worker.OrchestrationEffectWorkerV2).drain();
  const afterSequence = yield* sink.latestSequence();
  const projection = yield* orch.getThreadProjection(threadId);
  if (projection.runs.every((run) => run.status === "completed")) return;
  if (projection.runs.some((run) => run.status === "failed"))
    assert.fail("Fixture provider failed");
  yield* sink.stream({ afterSequence }).pipe(
    Stream.filter(
      (s) =>
        s.event.type === "run.updated" && ["completed", "failed"].includes(s.event.payload.status),
    ),
    Stream.take(1),
    Stream.runDrain,
  );
});

const liveApprovals = Effect.fn("ResearchTest.liveApprovals")(function* () {
  const sink = yield* EventSink.EventSinkV2;
  const now = yield* DateTime.now;
  const sessionId = ProviderSessionId.make("session");
  yield* sink.write({
    events: [
      {
        id: EventId.make("session"),
        type: "provider-session.attached",
        threadId,
        occurredAt: now,
        payload: {
          id: sessionId,
          driver,
          providerInstanceId: selection.instanceId,
          status: "ready",
          cwd: "/repo",
          model: selection.model,
          capabilities: ClaudeProviderCapabilitiesV2,
          createdAt: now,
          updatedAt: now,
          lastError: null,
        },
      },
    ],
  });
  return (
    id: string,
    kind: "file-change" | "command",
    operations?: ReadonlyArray<ResearchApprovalOperation>,
  ) =>
    sink.write({
      events: [
        {
          id: EventId.make(id),
          type: "runtime-request.updated",
          threadId,
          occurredAt: now,
          payload: {
            id: RuntimeRequestId.make(id),
            nodeId: NodeId.make(id),
            providerTurnId: null,
            nativeRequestRef: null,
            kind,
            status: "pending",
            responseCapability: { type: "live", providerSessionId: sessionId },
            createdAt: now,
            resolvedAt: null,
            ...(operations ? { researchOperations: operations } : {}),
          },
        },
      ],
    });
});

it.live(
  "submits the preview bytes only on opted-in turns and links feedback to its exact delivery",
  () =>
    Effect.gen(function* () {
      const test = yield* runtime(true);
      yield* Effect.gen(function* () {
        yield* test.create;
        const orch = yield* Orchestrator.OrchestratorV2;
        const research = yield* Research.ResearchService;
        const send = (text: string, expectedDirectionSha256?: string) =>
          orch.dispatch({
            type: "message.dispatch",
            commandId: CommandId.make(text),
            messageId: MessageId.make(text),
            threadId,
            text,
            attachments: [],
            ...(expectedDirectionSha256
              ? { context: { version: 1, records: [], expectedDirectionSha256 } }
              : {}),
            createdBy: "user",
            creationSource: "web",
            dispatchMode: { type: "start_immediately" },
          });
        yield* send("off");
        yield* settled();
        assert.equal((yield* Ref.get(test.captured)).at(-1)?.text, "off");
        const offRun = (yield* orch.getThreadProjection(threadId)).runs.at(-1)!;
        assert.isEmpty(
          yield* research.directionInjectionHistory({ projectId, threadId, runId: offRun.id }),
        );
        yield* research.compassUpdate({
          projectId,
          expectedRevision: 0,
          goal: "방향 😀 €review",
          constraints: [],
        });
        yield* research.directionContextSet({ projectId, expectedRevision: 1, enabled: true });
        const before = yield* research.directionContextPreview({ projectId });
        assert.equal(
          researchDispatchCause(yield* Effect.flip(send("no-proof")))?.reason,
          "confirmation_required",
        );
        yield* research.compassUpdate({
          projectId,
          expectedRevision: 2,
          goal: "새 방향 €review",
          constraints: [],
        });
        assert.equal(
          researchDispatchCause(yield* Effect.flip(send("stale-proof", before.payload.sha256)))
            ?.reason,
          "revision_conflict",
        );
        assert.deepEqual(
          (yield* Ref.get(test.captured)).map((turn) => turn.text),
          ["off"],
        );
        const projection = yield* orch.getThreadProjection(threadId);
        assert.isFalse(projection.messages.some((m) => ["no-proof", "stale-proof"].includes(m.id)));
        const preview = yield* research.directionContextPreview({ projectId });
        for (const text of ["first", "resumed"]) {
          yield* send(text, preview.payload.sha256);
          yield* settled();
          const delivered = (yield* Ref.get(test.captured)).at(-1)!.text;
          assert.equal(delivered, preview.payload.text + text);
          const run = (yield* orch.getThreadProjection(threadId)).runs.at(-1)!;
          const [record] = yield* research.directionInjectionHistory({
            projectId,
            threadId,
            runId: run.id,
          });
          assert.equal(record?.sha256, sha256Hex(delivered.slice(0, -text.length)));
          assert.equal(record?.payload, preview.payload.text);
          assert.equal(record?.byteLength, Buffer.byteLength(preview.payload.text));
          assert.equal(record?.compassRevision, preview.compassRevision);
        }

        const version = yield* research.reportPublish({
          projectId,
          threadId,
          title: "Report",
          markdown: "First\nSecond 😀",
        });
        const target = { projectId, reportId: version.reportId };
        assert.equal(yield* failure(research.reviewFeedbackPreview(target)), "state_conflict");
        yield* research.reviewCommentAdd({
          ...target,
          expectedRound: 1,
          lineStart: 2,
          lineEnd: 2,
          quote: "😀",
          body: "Revise second",
        });
        const old = yield* research.reviewFeedbackPreview(target);
        yield* research.reviewCommentAdd({
          ...target,
          expectedRound: 1,
          lineStart: 1,
          lineEnd: 1,
          body: "Revise first",
        });
        assert.equal(
          yield* failure(research.reviewFeedbackDispatch({ ...old, requestId: "stale" })),
          "revision_conflict",
        );
        const batch = yield* research.reviewFeedbackPreview(target);
        assert.deepEqual(batch, yield* research.reviewFeedbackPreview(target));
        assert.isBelow(
          batch.markdown.indexOf("Revise first"),
          batch.markdown.indexOf("Revise second"),
        );
        assert.include(batch.markdown, '"quote":"😀"');
        assert.equal(batch.expectedDirectionSha256, preview.payload.sha256);
        assert.equal(
          yield* failure(
            research.reviewFeedbackDispatch({
              ...batch,
              expectedDirectionSha256: null,
              requestId: "no-feedback-proof",
            }),
          ),
          "confirmation_required",
        );
        assert.equal(
          yield* failure(
            research.reviewFeedbackDispatch({
              ...batch,
              expectedDirectionSha256: before.payload.sha256,
              requestId: "stale-feedback-proof",
            }),
          ),
          "revision_conflict",
        );
        const request = { ...batch, requestId: "send-r1" };
        const [a, b] = yield* Effect.all(
          [research.reviewFeedbackDispatch(request), research.reviewFeedbackDispatch(request)],
          { concurrency: 2 },
        );
        assert.equal(a.messageId, b.messageId);
        yield* settled();
        assert.equal(
          (yield* Ref.get(test.captured)).at(-1)?.text,
          preview.payload.text + batch.markdown,
        );
        const [history] = yield* research.reviewFeedbackHistory(target);
        assert.isDefined(history);
        assert.equal(history.outcome, "dispatched");
        assert.isString(history?.runId);
        assert.deepEqual(history?.commentIds, batch.commentIds);
        assert.equal(history?.sha256, sha256Hex(batch.markdown));
        assert.equal(
          (yield* orch.getThreadProjection(threadId)).messages.filter((m) => m.id === a.messageId)
            .length,
          1,
        );
        assert.equal(
          yield* failure(research.reviewFeedbackDispatch({ ...request, requestId: "again" })),
          "state_conflict",
        );
        assert.equal(
          yield* failure(research.reviewFeedbackHistory({ ...target, projectId: other })),
          "invalid",
        );
        yield* research.reportPublish({
          ...target,
          threadId,
          title: "Updated",
          runId: history.runId!,
          markdown: "Intro\nFirst\nSecond 😀",
        });
        assert.equal(yield* failure(research.reviewFeedbackPreview(target)), "revision_conflict");
        yield* research.directionContextSet({ projectId, expectedRevision: 3, enabled: false });
        yield* research.reviewRoundStart({ ...target, expectedRound: 1 });
        const next = yield* research.reviewFeedbackPreview(target);
        assert.equal(next.round, 2);
        assert.equal(next.version, 2);
        assert.deepEqual(next.commentIds, batch.commentIds);
        assert.equal(
          yield* failure(research.reviewFeedbackDispatch({ ...request, requestId: "stale-round" })),
          "revision_conflict",
        );
        assert.deepEqual((yield* research.reviewFeedbackHistory(target))[0], {
          ...history,
          latestVersion: 2,
          currentRound: 2,
          answerVersion: 2,
        });
        assert.equal((yield* research.reviewFeedbackDispatch(request)).messageId, a.messageId);
        const roundTwo = yield* research.reviewFeedbackDispatch({ ...next, requestId: "send-r2" });
        yield* settled();
        assert.notEqual(roundTwo.messageId, a.messageId);
        assert.equal((yield* Ref.get(test.captured)).at(-1)?.text, next.markdown);
        assert.deepEqual(
          (yield* research.reviewFeedbackHistory(target)).map((record) => record.answerVersion),
          [2, null],
        );
      }).pipe(Effect.provide(test.layer));
    }),
);

it.live(
  "checks incoming approvals and refuses conflict resolution until that approval's current check is confirmed",
  () =>
    Effect.gen(function* () {
      const test = yield* runtime(false);
      yield* Effect.gen(function* () {
        yield* test.create;
        const orch = yield* Orchestrator.OrchestratorV2;
        const research = yield* Research.ResearchService;
        const sql = yield* SqlClient.SqlClient;
        const pending = yield* liveApprovals();
        const resolve = (id: string, decision: "accept" | "decline", attempt = "1") =>
          orch.dispatch({
            type: "runtime-request.respond",
            threadId,
            commandId: CommandId.make(id + decision + attempt),
            requestId: RuntimeRequestId.make(id),
            decision,
          });
        const gate = (id: string) =>
          research.approvalGateGet({ projectId, threadId, requestId: RuntimeRequestId.make(id) });
        yield* pending("nolocks", "command");
        assert.isNull(yield* gate("nolocks"));
        yield* resolve("nolocks", "accept");
        yield* research.decisionLock({
          projectId,
          question: "Writes?",
          label: "Protect raw",
          rules: [{ kind: "protected_path", glob: "raw/**", forbid: ["write"] }],
        });
        yield* research.decisionLock({
          projectId,
          question: "Publish?",
          label: "Local only",
          rules: [{ kind: "command_forbid", contains: "publish" }],
        });
        yield* pending("cmd", "command", [{ type: "command", command: "publish output" }]);
        yield* pending("file", "file-change", [
          { type: "file_change", path: "raw/data", change: "write" },
        ]);
        yield* pending("opaque", "command");
        yield* pending("outside", "file-change", [
          { type: "file_change", path: "other/data", change: "write" },
        ]);
        assert.lengthOf(yield* sql`SELECT check_id FROM research_approval_checks`, 4);
        assert.equal((yield* gate("outside"))?.verdict, "aligned");
        assert.equal((yield* gate("opaque"))?.verdict, "unverified");
        yield* resolve("outside", "accept");
        yield* resolve("opaque", "accept");
        const approval = { projectId, threadId, requestId: RuntimeRequestId.make("file") };
        const file = (yield* gate("file"))!;
        assert.equal(file.verdict, "conflict");
        assert.equal(
          yield* failure(
            research.approvalGateGet({
              projectId: other,
              threadId,
              requestId: RuntimeRequestId.make("file"),
            }),
          ),
          "not_found",
        );
        const refused = dispatchFailure(yield* Effect.flip(resolve("file", "accept")));
        assert.equal(refused.code, "conflict");
        assert.include(refused.message, "override");
        assert.equal(
          yield* failure(
            research.gateOverrideRequest({
              checkId: file.id,
              approval: { ...approval, requestId: RuntimeRequestId.make("cmd") },
            }),
          ),
          "invalid",
        );
        assert.equal(
          yield* failure(
            research.gateOverrideRequest({
              checkId: file.id,
              approval: { ...approval, projectId: other },
            }),
          ),
          "not_found",
        );
        const asked = yield* research.gateOverrideRequest({ approval, checkId: file.id });
        yield* Effect.flip(resolve("file", "accept", "request-only"));
        assert.equal(
          yield* failure(
            research.gateOverrideConfirm({
              approval,
              checkId: file.id,
              confirmationId: "wrong",
              reason: "Reason",
            }),
          ),
          "confirmation_required",
        );
        yield* research.gateOverrideConfirm({
          approval,
          checkId: file.id,
          confirmationId: asked.confirmationId!,
          reason: "Publish reviewed copy",
        });
        yield* Effect.flip(resolve("cmd", "accept"));
        yield* resolve("cmd", "decline");
        yield* research.decisionLock({ projectId, question: "Scope?", label: "New lock" });
        yield* Effect.flip(resolve("file", "accept", "stale"));
        const current = (yield* gate("file"))!;
        assert.notEqual(file.id, current.id);
        const fresh = yield* research.gateOverrideRequest({ approval, checkId: current.id });
        assert.equal(
          yield* failure(
            research.gateOverrideConfirm({
              approval,
              checkId: current.id,
              confirmationId: asked.confirmationId!,
              reason: "Old approval",
            }),
          ),
          "confirmation_required",
        );
        yield* research.gateOverrideConfirm({
          approval,
          checkId: current.id,
          confirmationId: fresh.confirmationId!,
          reason: "Current policy reviewed",
        });
        yield* resolve("file", "accept", "confirmed");
        const requests = (yield* orch.getThreadProjection(threadId)).runtimeRequests;
        assert.equal(requests.find((request) => request.id === "file")?.decision, "accept");
        assert.equal(requests.find((request) => request.id === "cmd")?.decision, "decline");
      }).pipe(Effect.provide(test.layer));
    }),
);

it.live(
  "refuses a forged session-wide approval at the wire and at commit, leaving it pending with nothing sent to the provider",
  () =>
    Effect.gen(function* () {
      const test = yield* runtime(false);
      yield* Effect.gen(function* () {
        yield* test.create;
        const orch = yield* Orchestrator.OrchestratorV2;
        const sql = yield* SqlClient.SqlClient;
        const pending = yield* liveApprovals();
        yield* pending("tool", "command");
        const respond = (decision: string) => ({
          type: "runtime-request.respond",
          threadId,
          commandId: CommandId.make("respond-" + decision),
          requestId: RuntimeRequestId.make("tool"),
          decision,
        });
        const decodeWire = Schema.decodeUnknownExit(
          OrchestrationV2RpcSchemas.dispatchCommand.input,
        );
        const sentToProvider = () =>
          sql<{
            payload_json: string;
          }>`SELECT payload_json FROM orchestration_v2_effect_outbox WHERE effect_type='runtime-request.respond'`;
        const statusOf = Effect.map(orch.getThreadProjection(threadId), ({ runtimeRequests }) =>
          runtimeRequests.find((request) => request.id === "tool"),
        );
        for (const decision of ["acceptForSession", "acceptAlways"]) {
          assert.isTrue(Exit.isFailure(decodeWire(respond(decision))));
          const forged: unknown = respond(decision);
          const refused = researchDispatchCause(
            yield* Effect.flip(orch.dispatch(forged as Parameters<typeof orch.dispatch>[0])),
          );
          assert.equal(refused?.reason, "invalid");
          assert.include(refused?.message, "one operation at a time");
          const request = yield* statusOf;
          assert.equal(request?.status, "pending");
          assert.isUndefined(request?.decision);
          assert.isEmpty(yield* sentToProvider());
        }
        assert.isTrue(Exit.isSuccess(decodeWire(respond("accept"))));
        yield* orch.dispatch({
          type: "runtime-request.respond",
          threadId,
          commandId: CommandId.make("respond-accept"),
          requestId: RuntimeRequestId.make("tool"),
          decision: "accept",
        });
        assert.equal((yield* statusOf)?.decision, "accept");
        const [sent] = yield* sentToProvider();
        assert.include(sent?.payload_json, '"decision":"accept"');
      }).pipe(Effect.provide(test.layer));
    }),
);
