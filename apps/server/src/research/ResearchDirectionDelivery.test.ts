import { assert, it } from "@effect/vitest";
import { CommandId, ProjectId, ProviderThreadId, RunAttemptId } from "@ntpo/contracts";
import * as ProviderAdapter from "@ntpo/provider-core/server/ProviderAdapter";
import {
  directionPayload,
  sha256Hex,
  type DirectionDecisionInput,
} from "@ntpo/shared/researchDirectionContext";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as SqlClient from "effect/sql/SqlClient";
import { layerClaudeAdapterTest } from "../orchestration-v2/Adapters/ClaudeAdapterTestLayer.testkit.ts";
import { makeClaudeTestTurnInput } from "../orchestration-v2/Adapters/ClaudeTestInput.testkit.ts";
import { makeWakeHarnessWithOptions } from "../orchestration-v2/Adapters/ClaudeWakeHarness.testkit.ts";
import { layerMemory } from "../persistence/Sqlite.ts";
import { directionInjectionHistory, withResearchDirection } from "./ResearchDirectionDelivery.ts";

const layer = Layer.mergeAll(layerMemory, layerClaudeAdapterTest);
const projectId = ProjectId.make("delivery");
const latency = {
  id: "metric",
  question: "Which metric?",
  label: "p95",
  rationale: "Tail latency",
  rules: [],
};
const samples = {
  id: "samples",
  question: "How many?",
  label: "Five repeats",
  rationale: "Variance",
  rules: [],
};

const fixture = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`INSERT INTO research_compass VALUES (${projectId},1,'Latency','[]',1,'2026-12-05')`;
  const { threadId, providerThread, runtime } = yield* makeWakeHarnessWithOptions();
  let ordinal = 0;
  const send = Effect.fn("test.send")(function* (
    decisions: ReadonlyArray<DirectionDecisionInput>,
    options: { revision?: number; provider?: string; fail?: boolean; rollback?: string } = {},
  ) {
    const revision = options.revision ?? 1;
    const input = makeClaudeTestTurnInput({
      threadId,
      providerThread: options.provider
        ? { ...providerThread, id: ProviderThreadId.make(options.provider) }
        : providerThread,
      now: yield* DateTime.now,
      attemptId: RunAttemptId.make("attempt-" + ++ordinal),
      providerTurnOrdinal: ordinal,
      text: "Continue",
      attachments: [],
    });
    const { runId, attemptId, message } = input;
    const payload = directionPayload({
      projectId,
      revision,
      goal: "Latency",
      constraints: ["한국어"],
      decisions,
    });
    yield* sql`INSERT INTO research_direction_admissions
      (thread_id,message_id,project_id,compass_revision,sha256,byte_length,payload)
      VALUES (${threadId},${message.messageId},${projectId},${revision},${payload.sha256},${payload.byteLength},${payload.text})`;
    const turns: ProviderAdapter.ProviderAdapterV2TurnInput[] = [];
    const start = withResearchDirection(
      Option.some(sql),
      {
        ...runtime,
        startTurn: (turn) => {
          turns.push(turn);
          return options.fail
            ? Effect.fail(
                new ProviderAdapter.ProviderAdapterTurnStartError({
                  driver: runtime.driver,
                  threadId,
                  providerThreadId: input.providerThread.id,
                  runId,
                  cause: "offline",
                }),
              )
            : Effect.void;
        },
      },
      projectId,
      threadId,
      runId,
      attemptId,
      false,
    ).startTurn({
      ...input,
      appThread: options.rollback
        ? { ...input.appThread, rollbackRequestId: CommandId.make(options.rollback) }
        : input.appThread,
    });
    if (options.fail) yield* Effect.flip(start);
    else yield* start;
    const history = yield* directionInjectionHistory(sql, { projectId, threadId, runId });
    const turn = turns[0]!;
    const prefix = turn.message.text.slice(0, -message.text.length);
    if (options.fail || !prefix) assert.isEmpty(history);
    else {
      assert.equal(turn.verbatimPrefixLength, prefix.length);
      assert.equal(turn.inlineContextLength, prefix.length);
      assert.deepInclude(history[0]!, {
        payload: prefix,
        sha256: sha256Hex(prefix),
        byteLength: Buffer.byteLength(prefix),
      });
    }
    return prefix;
  });
  return { send, sql, threadId };
});

it.effect("delivers only new and revised decisions across turns and drops withdrawn locks", () =>
  Effect.gen(function* () {
    const { send } = yield* fixture;
    assert.include(yield* send([latency]), latency.question);
    const repeated = yield* send([latency]);
    assert.notInclude(repeated, latency.question);
    assert.notInclude(repeated, latency.id);
    assert.include(repeated, '"decisions":[]');
    const added = yield* send([latency, samples], { revision: 2 });
    assert.include(added, samples.label);
    assert.notInclude(added, latency.question);
    assert.include(added, "한국어");
    const revised = yield* send([{ ...latency, label: "p99" }, samples], { revision: 3 });
    assert.include(revised, "p99");
    assert.notInclude(revised, samples.question);
    const withdrawn = yield* send([samples], { revision: 4 });
    assert.notInclude(withdrawn, latency.id);
    assert.notInclude(withdrawn, samples.question);
    assert.include(withdrawn, '"retainedIds":["samples"]');
    assert.include(yield* send([latency, samples], { revision: 5 }), latency.question);
  }).pipe(Effect.scoped, Effect.provide(layer)),
);

it.effect("resends the full direction after a provider change, compaction or rollback", () =>
  Effect.gen(function* () {
    const { send, sql, threadId } = yield* fixture;
    const initial = yield* send([latency]);
    assert.equal(yield* send([latency], { provider: "other" }), initial);
    assert.equal(yield* send([latency]), initial);
    assert.notInclude(yield* send([latency]), latency.question);
    yield* sql`INSERT INTO orchestration_v2_projection_turn_items
      (turn_item_id,thread_id,ordinal,type,status,updated_at,payload_json)
      VALUES ('compact-1',${threadId},4,'compaction','completed','2026-12-05','{}')`;
    assert.equal(yield* send([latency]), initial);
    assert.notInclude(yield* send([latency]), latency.question);
    assert.equal(yield* send([latency], { rollback: "rollback-1" }), initial);
    assert.notInclude(yield* send([latency], { rollback: "rollback-1" }), latency.question);
  }).pipe(Effect.scoped, Effect.provide(layer)),
);

it.effect("a failed start leaves new decisions pending and previously delivered locks intact", () =>
  Effect.gen(function* () {
    const { send } = yield* fixture;
    const first = yield* send([latency], { fail: true });
    assert.equal(yield* send([latency]), first);
    const failed = yield* send([latency, samples], { revision: 2, fail: true });
    const retried = yield* send([latency, samples], { revision: 2 });
    assert.equal(retried, failed);
    assert.include(retried, samples.question);
    assert.notInclude(retried, latency.question);
  }).pipe(Effect.scoped, Effect.provide(layer)),
);
