import { assert, it } from "@effect/vitest";
import { ProjectId, RunAttemptId } from "@ntpo/contracts";
import * as IdAllocator from "@ntpo/provider-core/server/IdAllocator";
import * as McpProviderSessions from "@ntpo/provider-core/server/McpProviderSessions";
import * as ProviderAdapter from "@ntpo/provider-core/server/ProviderAdapter";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import { NTPO_DEVELOPMENT_INSTRUCTIONS } from "@ntpo/provider-core/server/developmentInstructions";
import * as Predicate from "effect/Predicate";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import { isResearchError } from "./researchRows.ts";
import * as SqlClient from "effect/sql/SqlClient";
import * as MemoryDerivedCache from "../memory/MemoryDerivedCache.ts";
import { layerMemory } from "../persistence/Sqlite.ts";
import { layerClaudeAdapterTest } from "../orchestration-v2/Adapters/ClaudeAdapterTestLayer.testkit.ts";
import { makeClaudeTestTurnInput } from "../orchestration-v2/Adapters/ClaudeTestInput.testkit.ts";
import { makeWakeHarnessWithOptions } from "../orchestration-v2/Adapters/ClaudeWakeHarness.testkit.ts";
import {
  codexReplayPreamble,
  makeCodexReplayHarness,
} from "../orchestration-v2/Adapters/CodexAdapterV2.replay.testkit.ts";
import { makeCodexTestTurnInput } from "../orchestration-v2/Adapters/CodexAdapterV2.testkit.ts";
import {
  makeCodexReplayTranscript,
  makeCodexReplayTurn,
} from "../orchestration-v2/Adapters/CodexReplay.testkit.ts";
import { admitDirection } from "./ResearchDirectionAdmission.ts";
import { directionInjectionHistory, withResearchDirection } from "./ResearchDirectionDelivery.ts";
import { makeResearchRuntimeStore } from "./ResearchRuntimeStore.ts";

const projectId = ProjectId.make("native");
const feedback = "# Review feedback\n\nKeep €review and $review verbatim. 한국어\n";
const fixture = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`INSERT INTO research_compass VALUES (${projectId},1,'Preserve €review and $review','[]',1,'2026-12-05')`;
  const preview = yield* makeResearchRuntimeStore(sql).directionContextPreview({ projectId });
  return { sql, proof: preview.payload.sha256, expected: preview.payload.text + feedback };
});

it.effect("sends the literal review and canonical direction text through Codex turn/start", () =>
  Effect.gen(function* () {
    const { sql, expected, proof } = yield* fixture;
    const nativeThreadId = "research-native",
      nativeTurnId = "turn";
    const harness = yield* makeCodexReplayHarness(
      makeCodexReplayTranscript({
        scenario: "research-submit",
        entries: [
          ...codexReplayPreamble({ nativeThreadId, nativeTurnId, prompt: expected }).map((entry) =>
            entry.type === "expect_outbound" &&
            Predicate.isObject(entry.frame) &&
            entry.frame.method === "turn/start" &&
            Predicate.isObject(entry.frame.params)
              ? {
                  ...entry,
                  frame: {
                    ...entry.frame,
                    params: {
                      ...entry.frame.params,
                      additionalContext: {
                        ntpo_code_development: {
                          kind: "application",
                          value: NTPO_DEVELOPMENT_INSTRUCTIONS,
                        },
                      },
                      approvalPolicy: {
                        granular: {
                          mcp_elicitations: true,
                          request_permissions: false,
                          rules: false,
                          sandbox_approval: false,
                          skill_approval: false,
                        },
                      },
                    },
                  },
                }
              : entry,
          ),
          {
            type: "emit_inbound",
            label: "turn finished",
            frame: {
              method: "turn/completed",
              params: {
                threadId: nativeThreadId,
                turn: makeCodexReplayTurn({ id: nativeTurnId, status: "completed" }),
              },
            },
          },
        ],
      }),
    );
    const input = makeCodexTestTurnInput({
      threadId: harness.threadId,
      providerThread: harness.providerThread,
      now: yield* DateTime.now,
      attemptId: RunAttemptId.make("codex-attempt"),
      text: feedback,
    });
    yield* admitDirection(
      sql,
      projectId,
      input.threadId,
      input.message.messageId,
      proof,
      input.message.text,
    );
    yield* sql`UPDATE research_compass SET revision=2,goal='Changed after admission' WHERE project_id=${projectId}`;
    yield* withResearchDirection(
      Option.some(sql),
      harness.runtime,
      projectId,
      input.threadId,
      input.runId,
      input.attemptId,
      true,
    ).startTurn(input);
    yield* harness.firstTerminal;
  }).pipe(
    Effect.scoped,
    Effect.provide(
      Layer.mergeAll(
        layerMemory,
        IdAllocator.layer,
        MemoryDerivedCache.layer,
        McpProviderSessions.layer,
        NodeServices.layer,
        NodeCrypto.layer,
      ),
    ),
  ),
);

it.effect(
  "refuses native submission when the required or stored direction cannot be verified",
  () =>
    Effect.gen(function* () {
      const { sql, proof } = yield* fixture;
      const harness = yield* makeWakeHarnessWithOptions();
      const input = makeClaudeTestTurnInput({
        threadId: harness.threadId,
        providerThread: harness.providerThread,
        now: yield* DateTime.now,
        attemptId: RunAttemptId.make("refused-attempt"),
        text: feedback,
        attachments: [],
        runtimePolicy: ProviderAdapter.ProviderAdapterV2RuntimePolicy.make({
          runtimeMode: "auto",
          interactionMode: "plan",
          cwd: "/workspace",
        }),
        modelSelection: {
          instanceId: harness.providerThread.providerInstanceId,
          model: "claude-sonnet-4-6",
        },
      });
      const refuse = (storage: Option.Option<SqlClient.SqlClient>) =>
        withResearchDirection(
          storage,
          { ...harness.runtime, startTurn: () => Effect.die("unverified provider submission") },
          projectId,
          input.threadId,
          input.runId,
          input.attemptId,
          false,
        )
          .startTurn(input)
          .pipe(Effect.flip);
      const reason = (error: ProviderAdapter.ProviderAdapterV2Error) =>
        error._tag === "ProviderAdapterTurnStartError" && isResearchError(error.cause)
          ? error.cause.reason
          : undefined;
      assert.equal(reason(yield* refuse(Option.some(sql))), "confirmation_required");
      yield* admitDirection(
        sql,
        projectId,
        input.threadId,
        input.message.messageId,
        proof,
        feedback,
      );
      assert.equal(reason(yield* refuse(Option.none())), "storage");
      yield* sql`UPDATE research_compass SET direction_context_enabled=0 WHERE project_id=${projectId}`;
      assert.equal(reason(yield* refuse(Option.some(sql))), "revision_conflict");
      yield* sql`UPDATE research_compass SET direction_context_enabled=1 WHERE project_id=${projectId}`;
      yield* sql`UPDATE research_direction_admissions SET payload='different' WHERE message_id=${input.message.messageId}`;
      assert.equal(reason(yield* refuse(Option.some(sql))), "storage");
    }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(layerMemory, layerClaudeAdapterTest))),
);

it.effect(
  "records no direction delivery when the provider start fails before or during transmission",
  () =>
    Effect.gen(function* () {
      const { sql, proof, expected } = yield* fixture;
      const harness = yield* makeWakeHarnessWithOptions();
      const input = makeClaudeTestTurnInput({
        threadId: harness.threadId,
        providerThread: harness.providerThread,
        now: yield* DateTime.now,
        attemptId: RunAttemptId.make("failed-start-attempt"),
        text: feedback,
        attachments: [],
        runtimePolicy: ProviderAdapter.ProviderAdapterV2RuntimePolicy.make({
          runtimeMode: "auto",
          interactionMode: "plan",
          cwd: "/workspace",
        }),
        modelSelection: {
          instanceId: harness.providerThread.providerInstanceId,
          model: "claude-sonnet-4-6",
        },
      });
      yield* admitDirection(
        sql,
        projectId,
        input.threadId,
        input.message.messageId,
        proof,
        feedback,
      );
      const transmitted: Array<string> = [];
      const start = (outcome: "before" | "during" | "accepted") =>
        withResearchDirection(
          Option.some(sql),
          {
            ...harness.runtime,
            startTurn: (turn) => {
              if (outcome !== "before") transmitted.push(turn.message.text);
              return outcome === "accepted"
                ? Effect.void
                : Effect.fail(
                    new ProviderAdapter.ProviderAdapterTurnStartError({
                      driver: harness.runtime.driver,
                      threadId: input.threadId,
                      providerThreadId: input.providerThread.id,
                      runId: input.runId,
                      cause: `provider start failed ${outcome} transmission`,
                    }),
                  );
            },
          },
          projectId,
          input.threadId,
          input.runId,
          input.attemptId,
          true,
        ).startTurn(input);
      const history = directionInjectionHistory(sql, {
        projectId,
        threadId: input.threadId,
        runId: input.runId,
      });
      yield* start("before").pipe(Effect.flip);
      assert.isEmpty(yield* history);
      yield* start("during").pipe(Effect.flip);
      assert.isEmpty(yield* history);
      yield* start("accepted");
      assert.deepEqual(transmitted, [expected, expected]);
      const records = yield* history;
      assert.lengthOf(records, 1);
      assert.equal(records[0]?.payload + feedback, expected);
      assert.equal(records[0]?.sha256, proof);
    }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(layerMemory, layerClaudeAdapterTest))),
);

it.effect(
  "submits exact review bytes to the Claude SDK and derives its write approval from the native tool input",
  () =>
    Effect.gen(function* () {
      const { sql, expected, proof } = yield* fixture;
      const harness = yield* makeWakeHarnessWithOptions();
      const runtimePolicy = ProviderAdapter.ProviderAdapterV2RuntimePolicy.make({
        runtimeMode: "auto",
        interactionMode: "plan",
        cwd: "/workspace",
      });
      const input = makeClaudeTestTurnInput({
        threadId: harness.threadId,
        providerThread: harness.providerThread,
        now: yield* DateTime.now,
        attemptId: RunAttemptId.make("claude-attempt"),
        text: feedback,
        attachments: [],
        runtimePolicy,
        modelSelection: {
          instanceId: harness.providerThread.providerInstanceId,
          model: "claude-sonnet-4-6",
        },
      });
      yield* admitDirection(
        sql,
        projectId,
        input.threadId,
        input.message.messageId,
        proof,
        input.message.text,
      );
      yield* withResearchDirection(
        Option.some(sql),
        harness.runtime,
        projectId,
        input.threadId,
        input.runId,
        input.attemptId,
        true,
      ).startTurn({
        ...input,
        appThread: { ...input.appThread, runtimeMode: "auto", interactionMode: "plan" },
      });
      assert.equal(harness.offeredMessages.at(-1)?.message.content, expected);
      const canUseTool = harness.getOpenedOptions()?.canUseTool;
      assert.isDefined(canUseTool);
      const pending = yield* Effect.promise((signal) =>
        canUseTool!(
          "Edit",
          { file_path: "/workspace/raw", old_string: "before", new_string: "after" },
          {
            signal,
            toolUseID: "edit",
            requestId: "edit",
            description: "Display summary",
          },
        ),
      ).pipe(Effect.forkScoped);
      const { runtimeRequest } = yield* Queue.take(harness.runtimeRequestReceipts);
      assert.deepEqual(runtimeRequest.researchOperations, [
        { type: "file_change", path: "/workspace/raw", change: "write" },
      ]);
      yield* harness.runtime.respondToRuntimeRequest({
        requestId: runtimeRequest.id,
        decision: "decline",
      });
      assert.equal((yield* Fiber.join(pending))?.behavior, "deny");
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(layerMemory, layerClaudeAdapterTest))),
);
