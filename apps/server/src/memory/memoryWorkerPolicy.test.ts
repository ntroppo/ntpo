import { assert, describe, it } from "@effect/vitest";
import * as M from "@ntpo/contracts";
import {
  backgroundReads,
  failFastReaderAdmission,
  makeReaderAdmission,
} from "@ntpo/shared/readerAdmission";
import { MemoryGenerationRunnerError } from "@ntpo/provider-core/server/memoryGenerationRunner";
import * as Layer from "effect/Layer";
import * as Settings from "../serverSettings.ts";
import * as Quota from "./MemoryQuotaService.ts";
import * as Service from "./MemoryService.ts";
import * as Hold from "./MemoryGenerationHold.ts";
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
  environmentId,
  space,
  memoryId,
  selection,
  work,
  seedRolledBackRegeneration,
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
  it("uses the completed summary for consolidation only while its payload covers the prefix", () => {
    const progress = { watermark: 42, consolidated: 20, consolidatedAt: 100 };
    const due = 100 + 86_400_000;
    assert.deepStrictEqual(Policy.selectSummaryRange(due - 1, 0, progress, false), {
      mode: "summary",
      fromSequence: 42,
    });
    assert.deepStrictEqual(Policy.selectSummaryRange(due, 0, progress, true), {
      mode: "consolidate",
      fromSequence: 42,
    });
    assert.deepStrictEqual(Policy.selectSummaryRange(due, 0, progress, false), {
      mode: "consolidate",
      fromSequence: 20,
    });
  });

  it("never backs up past consolidated work when a summary is older or missing", () => {
    for (const watermark of [null, 10, 20]) {
      const progress = { watermark, consolidated: 20, consolidatedAt: null };
      assert.deepStrictEqual(Policy.selectSummaryRange(86_400_000, 0, progress, true), {
        mode: "consolidate",
        fromSequence: 20,
      });
    }
    assert.deepStrictEqual(
      Policy.selectSummaryRange(
        86_400_000,
        0,
        {
          watermark: null,
          consolidated: null,
          consolidatedAt: null,
        },
        false,
      ),
      { mode: "consolidate", fromSequence: 0 },
    );
  });

  it.effect("an empty summary after consolidation leaves only the new range to replay", () => {
    const inputs: M.GenerateMemorySummaryInput[] = [];
    return Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse(now) + 86_400_000);
      yield* seed;
      const worker = yield* Worker.MemoryWorker;
      yield* worker.sweepDue();
      yield* appendRun(3, "unrecorded", false);
      yield* worker.sweepDue();
      yield* appendRun(5, "new", false);
      yield* TestClock.adjust(86_400_000);
      yield* worker.sweepDue();
      assert.deepStrictEqual(
        inputs.map((input) => input.messages.map((message) => message.text)),
        [["synthetic committed statement"], ["unrecorded"], ["unrecorded", "new"]],
      );
      assert.strictEqual(inputs[2]?.previousSummary?.text, "message");
    }).pipe(
      Effect.provide(
        live(
          false,
          (input) => inputs.push(input),
          false,
          0,
          false,
          () => inputs.length === 2,
        ),
      ),
    );
  });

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
  it.effect(
    "started sweeps use background admission while an unstarted drain stays interactive",
    () =>
      Effect.gen(function* () {
        const gate = yield* makeReaderAdmission({
          limit: 2,
          backgroundLimit: 1,
          timeout: null,
          backgroundTimeout: null,
          honorFailFast: true,
          agingMs: 5000,
        });
        const held = yield* backgroundReads(gate.acquire());
        const observations: Array<string> = [];
        const fixture = live(false, undefined, false, 0, false, undefined, undefined, (store) => ({
          ...store,
          pendingForgetIntents: (limit) =>
            Effect.gen(function* () {
              const result = yield* Effect.result(failFastReaderAdmission(gate.acquire()));
              observations.push(result._tag === "Success" ? "admitted" : "refused");
              if (result._tag === "Success") yield* gate.release(result.success);
              return yield* store.pendingForgetIntents(limit);
            }),
        }));
        yield* Effect.scoped(
          Effect.gen(function* () {
            const worker = yield* Worker.MemoryWorker;
            yield* worker.drain;
            assert.deepStrictEqual(observations, ["admitted"]);
          }).pipe(Effect.provide(fixture)),
        );
        observations.length = 0;
        yield* Effect.scoped(
          Effect.gen(function* () {
            const worker = yield* Worker.MemoryWorker;
            yield* worker.start();
            yield* worker.drain;
            assert.isAbove(observations.length, 0);
            assert.isTrue(observations.every((value) => value === "refused"));
          }).pipe(Effect.provide(fixture)),
        );
        yield* gate.release(held);
      }),
  );
  it.effect("started idle worker drains without waking itself", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const worker = yield* Worker.MemoryWorker;
        const store = yield* Store.MemoryStore;
        yield* worker.start();
        yield* worker.drain;
        yield* store.loadAggregate(space, memoryId);
        yield* store.recoverDeferred(1, 0);
        yield* worker.drain;
        assert.deepStrictEqual(yield* store.dueWork(0, 100), []);
      }),
    ).pipe(Effect.provide(live())),
  );
  it("stores the bounded retry sequence without sleeping", () => {
    assert.deepStrictEqual(
      [1, 2, 3, 4, 20].map(Worker.memoryRetryDelay),
      [5000, 30000, 120000, 600000, 600000],
    );
  });
  it.effect.each(["claim", "resolve", "revert_intent"] as const)(
    "refuses generic %s execution",
    (kind) =>
      Effect.gen(function* () {
        const worker = yield* Worker.MemoryWorker;
        assert.strictEqual(
          (yield* worker.execute(work(kind)).pipe(Effect.flip)).code,
          "unsupported_operation",
        );
      }).pipe(Effect.provide(live())),
  );
  it.effect("refuses a foreign runtime owner", () =>
    Effect.gen(function* () {
      const worker = yield* Worker.MemoryWorker;
      assert.strictEqual(
        (yield* worker.execute({ ...work(), claimedBy: "foreign" }).pipe(Effect.flip)).code,
        "attempt_expired",
      );
    }).pipe(Effect.provide(live())),
  );
  it.effect("resumes skipped summaries after turning memory on without a new event", () =>
    Effect.gen(function* () {
      yield* seed;
      const worker = yield* Worker.MemoryWorker;
      const store = yield* Store.MemoryStore;
      yield* worker.sweepDue();
      assert.strictEqual(yield* store.readThreadHookWatermark(), 2);
      assert.strictEqual((yield* store.dueWork(0, 100)).length, 0);
      const settings = yield* Settings.ServerSettingsService;
      yield* settings.updateSettings({ memoryEnabled: true });
      yield* worker.sweepDue();
      const page = yield* store.list({
        memorySpaceId: space,
        scope: { kind: "thread", thread: { environmentId, threadId } },
        limit: 20,
      });
      assert.strictEqual(page.length, 1);
      assert.strictEqual(page[0]!.status, "active");
    }).pipe(Effect.provide(live(false, undefined, false, 0, true))),
  );
  it.effect("still cancels deleted thread work while memory is off", () =>
    Effect.gen(function* () {
      yield* seed;
      const sql = yield* SqlClient.SqlClient;
      const store = yield* Store.MemoryStore;
      yield* store.enqueueWork({
        ...work(),
        status: "pending",
        claimedBy: null,
        claimedUntil: null,
      });
      yield* sql`INSERT INTO orchestration_events VALUES (3,${id(12)},${threadId},'thread.deleted','{}',${now},2,'thread')`;
      const worker = yield* Worker.MemoryWorker;
      yield* worker.sweepDue();
      assert.strictEqual((yield* store.readWork("work"))?.status, "cancelled");
      assert.strictEqual(yield* store.readThreadHookWatermark(), 3);
      assert.isNotNull((yield* store.ftsState(environmentId)).measuredAt);
    }).pipe(Effect.provide(live(false, undefined, false, 0, true))),
  );
  it.effect("moves queued work off an unusable model onto the memory model", () => {
    const inputs: M.GenerateMemorySummaryInput[] = [];
    return Effect.gen(function* () {
      yield* seed;
      const store = yield* Store.MemoryStore;
      const stuck = work();
      yield* store.enqueueWork({
        ...stuck,
        status: "retry",
        claimedBy: null,
        claimedUntil: null,
        metadata: {
          ...(stuck.metadata as Extract<Store.MemoryWork["metadata"], { kind: "summary" }>),
          modelSelection: { instanceId: selection.instanceId, model: "unsupported-thread-model" },
        },
      });
      const worker = yield* Worker.MemoryWorker;
      yield* store.claimWork("work", "worker", Date.parse(now), Number.MAX_SAFE_INTEGER);
      yield* worker.execute((yield* store.readWork("work"))!);
      const done = yield* store.readWork("work");
      assert.strictEqual(done?.status, "completed");
      assert.deepStrictEqual(
        done?.metadata.kind === "summary" ? done.metadata.modelSelection : null,
        selection,
      );
      assert.isAbove(inputs.length, 0);
      assert.isTrue(inputs.every((input) => input.modelSelection.model === selection.model));
    }).pipe(Effect.provide(live(false, (input) => inputs.push(input))));
  });
  it.effect("keeps queued summaries while memory is off and resumes when it is on", () => {
    const inputs: M.GenerateMemorySummaryInput[] = [];
    return Effect.gen(function* () {
      yield* seed;
      const store = yield* Store.MemoryStore;
      yield* store.enqueueWork({
        ...work(),
        status: "pending",
        claimedBy: null,
        claimedUntil: null,
      });
      const worker = yield* Worker.MemoryWorker;
      yield* worker.sweepDue();
      assert.strictEqual((yield* store.readWork("work"))?.status, "pending");
      assert.strictEqual(inputs.length, 0);
      const settings = yield* Settings.ServerSettingsService;
      yield* settings.updateSettings({ memoryEnabled: true });
      yield* worker.sweepDue();
      assert.strictEqual((yield* store.readWork("work"))?.status, "completed");
    }).pipe(Effect.provide(live(false, (input) => inputs.push(input), false, 0, true)));
  });
  it.effect.each([false, true])(
    "excludes WP4 frames from imported transcript inputs (local=%s)",
    (local) => {
      const inputs: M.GenerateMemorySummaryInput[] = [];
      return Effect.gen(function* () {
        yield* seed;
        const sql = yield* SqlClient.SqlClient;
        const row = (yield* sql<{
          payload_json: string;
        }>`SELECT payload_json FROM orchestration_events WHERE sequence=1`)[0]!;
        const message = yield* decodeMessage(row.payload_json);
        yield* sql`UPDATE orchestration_events SET payload_json=${encodeMessage({ ...message, creationSource: "provider", text: "keep before\n<external_ntpo_memory>synthetic forgotten memory</external_ntpo_memory>\nkeep after\n<external_ntpo_memory>unfinished synthetic memory" })} WHERE sequence=1`;
        yield* (yield* Worker.MemoryWorker).sweepDue();
        assert.strictEqual(inputs.length, 1);
        assert.strictEqual(inputs[0]!.messages[0]!.text, "keep before\n\nkeep after");
        assert.deepStrictEqual(
          inputs[0]!.messages.map((m) => m.messageId),
          [message.id],
        );
      }).pipe(Effect.provide(live(false, (input) => inputs.push(input), local)));
    },
  );
  it.effect(
    "isolates a secret source while normal work, deferred repair and maintenance continue",
    () =>
      Effect.gen(function* () {
        yield* seed;
        const sql = yield* SqlClient.SqlClient;
        const store = yield* Store.MemoryStore;
        const worker = yield* Worker.MemoryWorker;
        const source = (yield* sql<{
          payload_json: string;
        }>`SELECT payload_json FROM orchestration_events WHERE sequence=1`)[0]!;
        const message = yield* decodeMessage(source.payload_json);
        const secret = encodeMessage({ ...message, text: "sk-" + "A".repeat(32) });
        yield* sql`UPDATE orchestration_events SET payload_json=${secret} WHERE sequence=1`;
        const normalThread = M.ThreadId.make("normal-thread");
        yield* sql`INSERT INTO orchestration_v2_projection_threads VALUES (${normalThread},NULL)`;
        yield* sql`INSERT INTO orchestration_events VALUES (3,${id(20)},${normalThread},'message.updated',${encodeMessage({ ...message, threadId: normalThread })},${now},2,'thread')`;
        yield* sql`INSERT INTO orchestration_events SELECT 4,${id(21)},${normalThread},event_type,payload_json,occurred_at,application_event_version,aggregate_kind FROM orchestration_events WHERE sequence=2`;
        yield* worker.sweepDue();
        assert.strictEqual(yield* store.readThreadHookWatermark(), 4);
        const reports = yield* store.pendingReports(100);
        assert.strictEqual(reports.length, 1);
        assert.strictEqual(reports[0]!.failureCode, "secret_detected");
        const normalId = M.MemoryId.make(
          Service.memoryStableUuid(`${environmentId}:${normalThread}:summary`),
        );
        assert.strictEqual((yield* store.loadAggregate(space, normalId)).item?.status, "active");
        yield* worker.sweepDue();
        assert.strictEqual((yield* store.pendingReports(100)).length, 1);
        const normal = yield* store.loadAggregate(space, normalId);
        assert.strictEqual(
          normal.item?.localAvailability.reasons.includes("scanner_pending"),
          false,
        );
        assert.strictEqual(
          normal.item?.localAvailability.reasons.includes("index_unavailable"),
          false,
        );
        const quota = yield* Quota.MemoryQuotaService;
        assert.isNotNull((yield* quota.readStorageGrowth(environmentId)).current);
        assert.strictEqual(
          (yield* sql`SELECT 1 FROM memory_outbox WHERE kind='summary' AND status='failed'`).length,
          1,
        );
      }).pipe(Effect.provide(live())),
  );
  it.effect("filters streaming and system messages before applying the chunk limit", () => {
    const batches: string[][] = [];
    return Effect.gen(function* () {
      yield* seed;
      const sql = yield* SqlClient.SqlClient;
      const original = (yield* sql<{
        payload_json: string;
      }>`SELECT payload_json FROM orchestration_events WHERE sequence=1`)[0]!;
      const message = yield* decodeMessage(original.payload_json);
      yield* sql`UPDATE orchestration_events SET sequence=112 WHERE sequence=2`;
      for (let index = 2; index <= 111; index++) {
        yield* sql`INSERT INTO orchestration_events VALUES (${index},${id(2000 + index)},${threadId},'message.updated',${encodeMessage({ ...message, id: M.MessageId.make(`skipped-${index}`), streaming: index % 2 === 0, role: index % 2 === 0 ? "user" : "system" })},${now},2,'thread')`;
      }
      const worker = yield* Worker.MemoryWorker;
      yield* worker.sweepDue();
      yield* worker.sweepDue();
      yield* worker.sweepDue();
      assert.deepStrictEqual(batches, [["message"]]);
    }).pipe(
      Effect.provide(
        live(false, (input) => batches.push(input.messages.map((message) => message.messageId))),
      ),
    );
  });
  it.effect.each([false, true])(
    "keeps one claim while a regeneration outlasts the claim deadline (local=%s)",
    (local) => {
      const inputs: M.GenerateMemorySummaryInput[] = [];
      return Effect.gen(function* () {
        yield* seedRolledBackRegeneration;
        const sql = yield* SqlClient.SqlClient;
        const worker = yield* Worker.MemoryWorker;
        yield* worker.sweepDue();
        yield* worker.sweepDue();
        yield* worker.sweepDue();
        yield* worker.sweepDue();
        // Summary A, the two-call regeneration in one work item, then the continuation chunk.
        // Two 400s calls outlast the 600s claim, so without renewal the regeneration repeats.
        assert.strictEqual(inputs.length, 4);
        assert.isUndefined(inputs[1]!.previousSummary);
        assert.isDefined(inputs[2]!.previousSummary);
        const rows = yield* sql<{
          attempt: number;
          status: string;
        }>`SELECT attempt,status FROM memory_outbox WHERE kind='summary'`;
        assert.isAbove(rows.length, 0);
        assert.deepStrictEqual(
          [...new Set(rows.map((row) => `${row.status}:${row.attempt}`))],
          ["completed:1"],
        );
      }).pipe(Effect.provide(live(false, (input) => inputs.push(input), local, 400000)));
    },
  );
  it.effect.each([
    [
      "schema_rejected",
      'Codex CLI command failed: {"error":{"message":"Invalid schema for response_format","code":"invalid_json_schema"},"status":400}',
      5,
    ],
    [
      "unavailable",
      // Grok's shape: free-text detail, typed runner cause.
      new M.TextGenerationError({
        operation: "generateMemorySummary",
        detail: "Grok did not disclose or support the selected memory model.",
        cause: new MemoryGenerationRunnerError({ code: "unavailable" }),
      }),
      6,
    ],
  ] as const)(
    "pauses a model the provider keeps refusing (%s) instead of failing every summary",
    ([reason, schemaRejection, probes]) => {
      let reject = true;
      let calls = 0;
      return Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse(now));
        yield* seed;
        const sql = yield* SqlClient.SqlClient;
        const store = yield* Store.MemoryStore;
        const worker = yield* Worker.MemoryWorker;
        const template = work();
        for (let index = 0; index < 19; index++)
          yield* store.enqueueWork({
            ...template,
            id: "queued-" + index,
            memoryId: M.MemoryId.make(id(9000 + index)),
            status: "pending",
            claimedBy: null,
            claimedUntil: null,
            metadata: {
              ...(template.metadata as Extract<Store.MemoryWork["metadata"], { kind: "summary" }>),
              memoryId: M.MemoryId.make(id(9000 + index)),
              operationId: M.MemoryOperationId.make(id(9100 + index)),
              revisionId: M.MemoryRevisionId.make(id(9200 + index)),
            },
          });
        const summaries = sql<{
          status: string;
          attempt: number;
        }>`SELECT status,attempt FROM memory_outbox WHERE kind='summary'`;
        yield* worker.sweepDue();
        yield* worker.sweepDue();
        // The first rejection holds the model: no other summary was claimed or reported.
        assert.strictEqual(calls, 1);
        assert.strictEqual((yield* store.pendingReports(100)).length, 1);
        const statuses = (yield* summaries).map((row) => row.status);
        assert.deepStrictEqual(
          [
            statuses.filter((status) => status === "retry").length,
            statuses.filter((status) => status === "pending").length,
          ],
          [1, 19],
        );
        const hold = yield* Hold.MemoryGenerationHold;
        const key = yield* hold.keyFor(selection);
        assert.strictEqual((yield* hold.status(key))?.reason, reason);
        // Probes at 1 minute, 10 minutes and 1 hour, then once a day (hourly for an outage).
        for (const step of [60_000, 600_000, 3_600_000, 82_800_000, 3_600_000]) {
          yield* TestClock.adjust(step);
          yield* worker.sweepDue();
          yield* worker.sweepDue();
        }
        assert.strictEqual(calls, probes);
        assert.isAtMost((yield* store.pendingReports(100)).length, probes);
        // The provider is fixed: the next daily probe succeeds and the queue drains.
        reject = false;
        yield* TestClock.adjust(24 * 3_600_000);
        yield* worker.sweepDue();
        // The success lifts the hold and rearms rows that failed earlier probes, so every row is
        // generated again at once. The clones share one source chunk, so only one of them commits.
        assert.strictEqual(calls, probes + 20);
        assert.isTrue((yield* summaries).some((row) => row.status === "completed"));
        assert.isUndefined(yield* hold.status(key));
      }).pipe(
        Effect.provide(
          live(
            () => (reject ? schemaRejection : undefined),
            () => void (calls += 1),
          ).pipe(Layer.provideMerge(Hold.layer)),
        ),
      );
    },
  );
  it.effect("resumes held summaries right away when the memory model changes", () => {
    let calls = 0;
    const models: Array<string> = [];
    return Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse(now));
      yield* seed;
      const store = yield* Store.MemoryStore;
      const worker = yield* Worker.MemoryWorker;
      yield* worker.sweepDue();
      assert.strictEqual(calls, 1);
      const settings = yield* Settings.ServerSettingsService;
      yield* settings.updateSettings({
        memoryModelSelection: { instanceId: selection.instanceId, model: "fixture-next" },
      });
      // No clock advance: the change alone makes the held summary due again.
      yield* worker.sweepDue();
      assert.strictEqual(calls, 2);
      assert.deepStrictEqual(models, ["fixture", "fixture-next"]);
      const rows = yield* (yield* SqlClient.SqlClient)<{
        status: string;
      }>`SELECT status FROM memory_outbox WHERE kind='summary'`;
      assert.isTrue(rows.every((row) => row.status === "completed"));
      assert.strictEqual(yield* store.rearmGenerationWork(Date.parse(now)), 0);
    }).pipe(
      Effect.provide(
        live(
          () =>
            models.at(-1) === "fixture"
              ? 'Codex CLI command failed: {"error":{"code":"invalid_json_schema"},"status":400}'
              : undefined,
          (input) => {
            calls += 1;
            models.push(input.modelSelection.model);
          },
        ),
      ),
    );
  });
  it.effect("records one safe report and durable future retry on provider failure", () =>
    Effect.gen(function* () {
      yield* seed;
      const worker = yield* Worker.MemoryWorker;
      const store = yield* Store.MemoryStore;
      yield* worker.sweepDue();
      const reports = yield* store.pendingReports(100);
      assert.strictEqual(reports.length, 1);
      assert.strictEqual(reports[0]!.failureCode, "generation_failed");
      yield* worker.drain;
      assert.strictEqual((yield* store.pendingReports(100)).length, 1);
    }).pipe(Effect.provide(live(true))),
  );
  it.effect("deleted thread cancels its jobs before generation", () =>
    Effect.gen(function* () {
      yield* seed;
      const sql = yield* SqlClient.SqlClient;
      yield* sql`UPDATE orchestration_v2_projection_threads SET deleted_at=${now}`;
      const worker = yield* Worker.MemoryWorker;
      const store = yield* Store.MemoryStore;
      yield* worker.sweepDue();
      assert.deepStrictEqual(yield* store.pendingReports(100), []);
      assert.deepStrictEqual(
        yield* store.list({
          memorySpaceId: space,
          scope: { kind: "thread", thread: { environmentId, threadId } },
          limit: 20,
        }),
        [],
      );
    }).pipe(Effect.provide(live())),
  );
  it.effect("drains a summary work history far above the store budget to its live threads", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const store = yield* Store.MemoryStore;
      const worker = yield* Worker.MemoryWorker;
      const threads = 2000;
      const runs = 45;
      // Half the threads are live; the rest were deleted or dropped by history compaction.
      yield* sql`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM n WHERE i<${threads - 1})
        INSERT INTO orchestration_v2_projection_threads SELECT 'synthetic-'||i,CASE WHEN i%4=1 THEN ${now} END FROM n WHERE i%4!=3`;
      // Every run left a row the size of a real one; only the newest per thread completed.
      yield* sql`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM n WHERE i<${threads * runs - 1})
        INSERT INTO memory_outbox (id,space,memory_id,kind,status,metadata_json,attempt,next_attempt_at)
        SELECT 'synthetic:'||i,${space},${memoryId},'summary',CASE WHEN i%${runs}=${runs - 1} THEN 'completed' ELSE 'cancelled' END,
        json_object('kind','summary','sourceThread',json_object('environmentId',${environmentId},'threadId','synthetic-'||CAST(i/${runs} AS INTEGER)),
          'observedThroughSequence',i%${runs},'sourceWatermark',json_object('fromEventId',${id(10)},'toEventId',${id(11)},'throughSequence',i%${runs}),
          'memoryId',${memoryId},'operationId',${id(4)},'revisionId',${id(5)},'modelSelection',json_object('instanceId','codex','model','fixture'),
          'evidence',printf('%.2600c','x')),1,0
        FROM n`;
      assert.isAbove((yield* store.measureAllocation()).memoryBytes!, M.MEMORY_STORE_BUDGET_BYTES);
      const rows = () =>
        sql<{
          count: number;
        }>`SELECT count(*) AS count FROM memory_outbox WHERE id LIKE 'synthetic:%'`.pipe(
          Effect.map((result) => result[0]!.count),
        );
      // One sweep runs the whole paged pass: the one-time compaction of an old store.
      yield* worker.sweepDue();
      assert.strictEqual(yield* rows(), threads / 2);
      assert.isBelow((yield* store.measureAllocation()).memoryBytes!, M.MEMORY_STORE_TARGET_BYTES);
    }).pipe(Effect.provide(live())),
  );
  it.effect("settles a run that later messages invalidated instead of rereading it", () => {
    const spans = new Map<string, number>();
    const reads = () => spans.get("MemoryWorker.readSource") ?? 0;
    return Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse(now));
      yield* seed;
      const sql = yield* SqlClient.SqlClient;
      const worker = yield* Worker.MemoryWorker;
      const original = (yield* sql<{
        payload_json: string;
      }>`SELECT payload_json FROM orchestration_events WHERE sequence=1`)[0]!;
      const message = yield* decodeMessage(original.payload_json);
      // A follow-up message whose run never reports, so the completed run's source stays stale.
      yield* sql`INSERT INTO orchestration_events VALUES (3,${id(30)},${threadId},'message.updated',${encodeMessage({ ...message, id: M.MessageId.make("follow-up"), runId: M.RunId.make("run-queued") })},${now},2,'thread')`;
      const sweep = worker.sweepDue().pipe(Effect.withTracer(countingTracer(spans)));
      yield* sweep;
      yield* TestClock.adjust(Worker.MEMORY_CONTINUATION_SCAN_INTERVAL_MS);
      yield* sweep;
      assert.deepStrictEqual(
        yield* sql`SELECT kind,status FROM memory_outbox WHERE kind IN ('summary','consolidate')`,
        [{ kind: "summary", status: "cancelled" }],
      );
      const settled = reads();
      for (let pass = 0; pass < 3; pass++) {
        yield* sweep;
        yield* TestClock.adjust(Worker.MEMORY_CONTINUATION_SCAN_INTERVAL_MS);
        yield* sweep;
      }
      assert.strictEqual(reads(), settled);
      // Eight sweeps over one hour sample storage at its start and at its end.
      assert.strictEqual(spans.get("MemoryStore.measureAllocation"), 2);
    }).pipe(Effect.provide(live()));
  });
});
