import { assert, describe, it } from "@effect/vitest";
import * as M from "@ntpo/contracts";
import * as TestClock from "effect/testing/TestClock";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import { countingTracer } from "../observability/countingTracer.testkit.ts";
import * as Policy from "./memoryWorkerPolicy.ts";
import * as Store from "./MemoryStore.ts";
import * as Worker from "./MemoryWorker.ts";
import {
  decodeMessage,
  decodeRun,
  encodeMessage,
  encodeRun,
  id,
  live,
  now,
  seed,
  threadId,
} from "./MemoryWorker.testkit.ts";

/** Appends a finished run started by `text`; a scheduled one carries its task's id. */
const appendRun = Effect.fn("policyTest.appendRun")(function* (
  sequence: number,
  text: string,
  scheduled: boolean,
) {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql<{
    payload_json: string;
  }>`SELECT payload_json FROM orchestration_events WHERE sequence<=2 ORDER BY sequence`;
  const message = yield* decodeMessage(rows[0]?.payload_json);
  const run = yield* decodeRun(rows[1]?.payload_json);
  const messageId = M.MessageId.make(`message-${sequence}`);
  const runId = M.RunId.make(`run-${sequence}`);
  yield* sql`INSERT INTO orchestration_events VALUES (${sequence},${id(500 + sequence)},${threadId},'message.updated',${encodeMessage(
    {
      ...message,
      id: messageId,
      runId,
      text,
      ...(scheduled ? { scheduledTaskId: M.ScheduledTaskId.make("nightly") } : {}),
    },
  )},${now},2,'thread')`;
  yield* sql`INSERT INTO orchestration_events VALUES (${sequence + 1},${id(501 + sequence)},${threadId},'run.updated',${encodeRun({ ...run, id: runId, userMessageId: messageId })},${now},2,'thread')`;
});

describe("memory worker policy", () => {
  it.effect("spends no generation on scheduled runs until a person writes again", () => {
    const inputs: string[][] = [];
    const spans = new Map<string, number>();
    return Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse(now));
      yield* seed;
      const worker = yield* Worker.MemoryWorker;
      const sweep = worker.sweepDue().pipe(Effect.withTracer(countingTracer(spans)));
      yield* sweep;
      assert.lengthOf(inputs, 1);
      yield* appendRun(3, "scheduled prompt", true);
      yield* sweep;
      const reads = spans.get("MemoryWorker.readSource");
      // The recovery scan settles the skipped run instead of reconsidering it every time.
      for (let pass = 0; pass < 3; pass++) {
        yield* TestClock.adjust(Worker.MEMORY_CONTINUATION_SCAN_INTERVAL_MS);
        yield* sweep;
      }
      assert.lengthOf(inputs, 1);
      assert.strictEqual(spans.get("MemoryWorker.readSource"), reads);
      const sql = yield* SqlClient.SqlClient;
      assert.deepStrictEqual(
        yield* sql`SELECT status FROM memory_outbox WHERE kind='summary' ORDER BY rowid`,
        [{ status: "completed" }, { status: "cancelled" }],
      );
      yield* appendRun(5, "person prompt", false);
      yield* sweep;
      assert.lengthOf(inputs, 2);
      assert.include(inputs[1] ?? [], "person prompt");
    }).pipe(Effect.provide(live(false, (input) => inputs.push(input.messages.map((m) => m.text)))));
  });

  it.effect("a scheduled run still summarizes a person's message its own run left behind", () => {
    const inputs: string[][] = [];
    return Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse(now));
      yield* seed;
      yield* appendRun(3, "scheduled prompt", true);
      yield* (yield* Worker.MemoryWorker).sweepDue();
      assert.isTrue(inputs.some((texts) => texts.includes("synthetic committed statement")));
    }).pipe(Effect.provide(live(false, (input) => inputs.push(input.messages.map((m) => m.text)))));
  });

  it.effect("finished work leaves the recovery scan on its 15-minute schedule", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse(now));
      yield* seed;
      const worker = yield* Worker.MemoryWorker;
      const sql = yield* SqlClient.SqlClient;
      yield* worker.sweepDue();
      // Without its outbox row the run looks unsummarized, so only a recovery scan requeues it.
      yield* sql`DELETE FROM memory_outbox WHERE kind='summary'`;
      const queued = sql`SELECT kind FROM memory_outbox WHERE kind='summary'`;
      yield* worker.sweepDue();
      assert.lengthOf(yield* queued, 0);
      yield* TestClock.adjust(Worker.MEMORY_CONTINUATION_SCAN_INTERVAL_MS);
      yield* worker.sweepDue();
      assert.lengthOf(yield* queued, 1);
    }).pipe(Effect.provide(live())),
  );

  it.effect("stops retrying a summary whose commit keeps failing in storage", () => {
    let calls = 0;
    return Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse(now));
      yield* seed;
      const sql = yield* SqlClient.SqlClient;
      const worker = yield* Worker.MemoryWorker;
      for (let pass = 0; pass < Policy.MEMORY_STORAGE_MAX_ATTEMPTS + 3; pass++) {
        yield* worker.sweepDue();
        yield* TestClock.adjust(Worker.MEMORY_CONTINUATION_SCAN_INTERVAL_MS);
      }
      assert.strictEqual(calls, Policy.MEMORY_STORAGE_MAX_ATTEMPTS);
      assert.deepStrictEqual(
        yield* sql`SELECT status,attempt FROM memory_outbox WHERE kind='summary'`,
        [{ status: "failed", attempt: Policy.MEMORY_STORAGE_MAX_ATTEMPTS }],
      );
    }).pipe(
      Effect.provide(
        live(
          false,
          () => {
            calls++;
          },
          true,
          0,
          false,
          undefined,
          undefined,
          (store) => ({
            ...store,
            refreshLocalSummaryIntent: () =>
              Effect.fail(new Store.MemoryStorageError({ stage: "fixture", cause: "disk" })),
          }),
        ),
      ),
    );
  });

  it("retries only transient failures, and paid ones a bounded number of times", () => {
    const attempts = (code: string) =>
      [1, 2, 4, 5, 50].filter((attempt) => Policy.summaryRetryAt(code, attempt, 0) !== null);
    assert.deepStrictEqual(attempts("generation_failed"), [1]);
    assert.deepStrictEqual(attempts("storage_failed"), [1, 2, 4]);
    assert.deepStrictEqual(attempts("unavailable"), [1, 2, 4, 5, 50]);
    assert.deepStrictEqual(attempts("route_unavailable"), [1, 2, 4, 5, 50]);
    assert.deepStrictEqual(attempts("secret_detected"), []);
  });
});
