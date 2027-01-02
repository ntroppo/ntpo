import { assert, describe, it } from "@effect/vitest";
import * as M from "@ntpo/contracts";
import * as TestClock from "effect/testing/TestClock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as Store from "./MemoryStore.ts";
import * as Quota from "./MemoryQuotaService.ts";
import { decideMemoryOperation } from "./MemoryDecider.ts";
import * as Service from "./MemoryService.ts";
import * as Worker from "./MemoryWorker.ts";
import * as Snapshot from "./MemorySnapshot.ts";
import { threadProvenanceCases } from "./threadProvenance.testkit.ts";
import {
  id,
  environmentId,
  space,
  memoryId,
  threadId,
  selection,
  now,
  live,
  encodeMessage,
  decodeMessage,
  decodeOperation,
  decodeRun,
  encodeRun,
  seed,
  work,
  seedDerivedSummary,
  incrementalSummary,
  seedRolledBackRegeneration,
  lineageLive,
  lineagePolicy,
  lineageSetup,
  lineageUpsert,
} from "./MemoryWorker.testkit.ts";
describe("MemoryWorker", () => {
  it.effect("inherits summary lineage across incremental generation chunks", () => {
    const inputs: M.GenerateMemorySummaryInput[] = [];
    return Effect.gen(function* () {
      const { target, rA, d0 } = yield* seedDerivedSummary;
      const aggregate = yield* incrementalSummary(target);
      assert.strictEqual(inputs.length, 3);
      assert.deepStrictEqual(inputs[1]!.previousSummary!.derivedFromMemoryRevisions, [rA]);
      assert.deepStrictEqual(inputs[2]!.previousSummary!.derivedFromMemoryRevisions, [rA]);
      assert.notStrictEqual(aggregate.heads[0], d0);
      assert.deepStrictEqual(
        aggregate.revisions.find((p) => p.revision.revisionId === aggregate.heads[0])!.payload!
          .derivedFromMemoryRevisions,
        [rA],
      );
    }).pipe(Effect.provide(live(false, (input) => inputs.push(input))));
  });
  it.effect("forgets derived summaries after retention removes the previous payload", () =>
    Effect.gen(function* () {
      const { target, rA, d0 } = yield* seedDerivedSummary;
      const aggregate = yield* incrementalSummary(target);
      const service = yield* Service.MemoryService;
      const store = yield* Store.MemoryStore;
      const sql = yield* SqlClient.SqlClient;
      const unrelated = M.MemoryId.make(id(8104));
      yield* service.upsert(
        {
          memorySpaceId: space,
          memoryId: unrelated,
          operationId: M.MemoryOperationId.make(id(8105)),
          expectedHeads: [],
          scope: { kind: "thread", thread: { environmentId, threadId } },
          assertionKind: "inference",
          payload: {
            text: "unrelated synthetic summary",
            evidence: [],
            derivedFromMemoryRevisions: [],
          },
          baseBoundary: null,
        },
        Effect.void,
      );
      // Model an acknowledged, published retention boundary; deletion itself uses production Store.
      yield* sql`UPDATE memory_events SET receipt_json=json_set(receipt_json,'$.hubSequence',1) WHERE operation_id=${M.MemoryOperationId.make(id(8101))}`;
      yield* sql`UPDATE memory_outbox SET status='completed' WHERE space=${space} AND payload_ref=${d0}`;
      yield* sql`UPDATE memory_payloads SET purge_eligible_after=0 WHERE space=${space} AND payload_ref=${d0}`;
      yield* sql`INSERT INTO memory_compaction_state(space,published) VALUES (${space},1) ON CONFLICT(space) DO UPDATE SET published=1`;
      assert.strictEqual(yield* store.prunePayloads(Date.parse(now), 100), 1);
      assert.strictEqual(
        (yield* sql`SELECT 1 FROM memory_payloads WHERE payload_ref=${d0}`).length,
        0,
      );
      assert.strictEqual(
        (yield* sql`SELECT 1 FROM memory_payloads WHERE payload_ref=${aggregate.heads[0]!}`).length,
        1,
      );
      yield* service.forget(
        {
          memorySpaceId: space,
          memoryId,
          operationId: M.MemoryOperationId.make(id(8106)),
          expectedHeads: [rA],
        },
        Effect.void,
      );
      assert.strictEqual(
        (yield* sql`SELECT 1 FROM memory_payloads WHERE memory_id=${target}`).length,
        0,
      );
      const page = yield* store.list({
        memorySpaceId: space,
        scope: { kind: "thread", thread: { environmentId, threadId } },
        limit: 20,
      });
      assert.strictEqual(page.find((item) => item.memoryId === target)!.status, "blocked");
      assert.strictEqual(page.find((item) => item.memoryId === unrelated)!.status, "active");
      assert.strictEqual(
        (yield* sql`SELECT 1 FROM memory_payloads WHERE memory_id=${unrelated}`).length,
        1,
      );
    }).pipe(Effect.provide(live())),
  );
  it.effect("rejects a dependency invalidated inside the summary commit transaction", () =>
    Effect.gen(function* () {
      const { target, d0 } = yield* seedDerivedSummary;
      const service = yield* Service.MemoryService;
      const store = yield* Store.MemoryStore;
      const sql = yield* SqlClient.SqlClient;
      const current = yield* store.loadAggregate(space, target);
      const previousSummary = current.revisions.find((p) => p.revision.revisionId === d0)!.payload!;
      const template = work();
      if (template.metadata.kind !== "summary") throw new Error("Expected summary work");
      const queued = {
        ...template,
        id: "commit-fence",
        memoryId: target,
        metadata: { ...template.metadata, memoryId: target },
      };
      yield* store.enqueueWork(queued);
      const input: M.GenerateMemorySummaryInput = {
        cwd: "/tmp/synthetic-memory-generation",
        sourceThread: template.metadata.sourceThread,
        sourceWatermark: template.metadata.sourceWatermark,
        messages: [
          { messageId: M.MessageId.make("message"), text: "synthetic statement", completed: true },
        ],
        previousSummary,
        modelSelection: selection,
      };
      const failure = yield* service
        .commitSummary({
          work: queued,
          expectedHeads: [d0],
          input,
          generated: {
            result: {
              text: "synthetic newly generated summary",
              assertionKind: "inference",
              evidence: previousSummary.evidence,
            },
            execution: {
              environmentId,
              providerInstanceId: selection.instanceId,
              requestedModelSelection: selection,
              effectiveProvider: M.ProviderDriverKind.make("codex"),
              effectiveModel: "fixture",
            },
          },
          recheckSource:
            sql`UPDATE memory_items SET status='forgotten' WHERE space=${space} AND memory_id=${memoryId}`.pipe(
              Effect.orDie,
              Effect.asVoid,
            ),
        })
        .pipe(Effect.flip);
      if (failure._tag !== "MemoryStoreConflict") throw failure;
      assert.strictEqual(failure.code, "source_invalidated");
      assert.deepStrictEqual((yield* store.loadAggregate(space, target)).heads, [d0]);
      assert.isUndefined(yield* store.receipt(space, template.metadata.operationId));
    }).pipe(Effect.provide(live())),
  );
  it.effect.each(["forgotten", "missing", "held"] as const)(
    "does not generate from an invalid summary dependency: %s",
    (invalid) => {
      const inputs: M.GenerateMemorySummaryInput[] = [];
      return Effect.gen(function* () {
        const { target, rA, d0 } = yield* seedDerivedSummary;
        const sql = yield* SqlClient.SqlClient;
        // Preserve D's body to exercise pre-generation validation independently of purge.
        if (invalid === "missing") yield* sql`DELETE FROM memory_revisions WHERE revision_id=${rA}`;
        else if (invalid === "held")
          yield* sql`UPDATE memory_items SET availability_json=json_set(availability_json,'$.exposure','held') WHERE memory_id=${memoryId}`;
        else yield* sql`UPDATE memory_items SET status='forgotten' WHERE memory_id=${memoryId}`;
        const aggregate = yield* incrementalSummary(target);
        assert.strictEqual(inputs.length, 1);
        assert.deepStrictEqual(aggregate.heads, [d0]);
        assert.strictEqual(
          (yield* (yield* Store.MemoryStore).readWork("lineage-increment"))!.status,
          "cancelled",
        );
      }).pipe(Effect.provide(live(false, (input) => inputs.push(input))));
    },
  );
  it.effect("catches up committed termination and emits one stable summary", () =>
    Effect.gen(function* () {
      yield* seed;
      const worker = yield* Worker.MemoryWorker;
      const store = yield* Store.MemoryStore;
      yield* worker.sweepDue();
      assert.strictEqual(yield* store.readThreadHookWatermark(), 2);
      const page = yield* store.list({
        memorySpaceId: space,
        scope: { kind: "thread", thread: { environmentId, threadId } },
        limit: 20,
      });
      assert.strictEqual(page.length, 1);
      assert.strictEqual(page[0]!.status, "active");
      yield* worker.drain;
      assert.strictEqual(
        (yield* store.list({
          memorySpaceId: space,
          scope: { kind: "thread", thread: { environmentId, threadId } },
          limit: 20,
        })).length,
        1,
      );
    }).pipe(Effect.provide(live())),
  );
  it.effect("retries rejected forget excess without replaying the basic deletion", () =>
    Effect.gen(function* () {
      const service = yield* Service.MemoryService;
      const store = yield* Store.MemoryStore;
      const quota = yield* Quota.MemoryQuotaService;
      const sql = yield* SqlClient.SqlClient;
      yield* service.upsert(
        {
          memorySpaceId: space,
          memoryId,
          operationId: M.MemoryOperationId.make(id(1700)),
          expectedHeads: [],
          baseBoundary: null,
          scope: { kind: "user" },
          assertionKind: "inference",
          payload: { text: "synthetic memory", evidence: [], derivedFromMemoryRevisions: [] },
        },
        Effect.void,
      );
      const aggregate = yield* store.loadAggregate(space, memoryId);
      const operation = yield* decodeOperation({
        protocolVersion: 1,
        kind: "forget",
        memorySpaceId: space,
        memoryId,
        operationId: id(1701),
        originEnvironmentId: environmentId,
        expectedHeads: aggregate.heads,
        tombstone: {
          memorySpaceId: space,
          memoryId,
          deleteOperationId: id(1701),
          deletingEnvironmentId: environmentId,
          deletedAtUtc: now,
          suppressedSourceKeys: [],
          suppressedContent: [],
          sourceExclusions: [
            {
              sourceThread: { environmentId, threadId },
              sourceWatermark: { fromEventId: id(1702), toEventId: id(1703), throughSequence: 1 },
              messageIds: ["excess-message"],
            },
          ],
        },
      });
      const used = yield* store.usage(space, { kind: "user" });
      const filler = M.MEMORY_IMPORT_MAX_SOURCE_ITEMS - used.keys;
      yield* sql`WITH RECURSIVE n(v) AS (VALUES(1) UNION ALL SELECT v+1 FROM n WHERE v<${filler}) INSERT INTO memory_import_keys (space,key_kind,key,memory_id,record_json) SELECT ${space},'fixture',CAST(v AS TEXT),${id(1799)},'{}' FROM n`;
      // Exhaust intent slots as well; the basic deletion still commits and its rejected excess is recoverable.
      const intentLimit = M.MEMORY_PENDING_FORGET_INTENTS_MAX;
      yield* sql`WITH RECURSIVE n(v) AS (VALUES(1) UNION ALL SELECT v+1 FROM n WHERE v<${intentLimit}) INSERT INTO memory_pending_forget_intents (space,memory_id,operation_id,requested_at_utc,attempts,last_failure_code,operation_digest,submission_state) SELECT ${space},printf('00000000-0000-4000-8000-%012d',10000+v),printf('00000000-0000-4000-8000-%012d',20000+v),${now},0,'capacity_exceeded',NULL,'unsubmitted' FROM n`;
      const decision = decideMemoryOperation(aggregate, operation, Store.localIntent, {
        kind: "allowed",
      });
      const result = yield* quota.commit(decision, environmentId, Effect.void);
      assert.strictEqual(result.receipt.outcome, "deleted");
      assert.strictEqual(result.receipt.forgetExpansion?.status, "rejected");
      assert.strictEqual(
        (yield* sql`SELECT 1 FROM memory_pending_forget_intents WHERE memory_id=${memoryId}`)
          .length,
        0,
      );
      yield* sql`DELETE FROM memory_pending_forget_intents WHERE memory_id!=${memoryId}`;
      const intent = (yield* store.pendingForgetIntents(10))[0]!;
      yield* (yield* Worker.MemoryWorker).sweepDue();
      const failedRetryId = M.MemoryOperationId.make(
        Service.memoryStableUuid(`${intent.operationId}:0:retry`),
      );
      assert.strictEqual(yield* store.receipt(space, failedRetryId), undefined);
      assert.strictEqual((yield* store.pendingForgetIntents(10))[0]?.attempts, 1);
      yield* sql`DELETE FROM memory_import_keys WHERE key_kind='fixture'`;
      yield* (yield* Worker.MemoryWorker).sweepDue();
      const retryId = M.MemoryOperationId.make(
        Service.memoryStableUuid(`${intent.operationId}:1:retry`),
      );
      const retry = (yield* store.receipt(space, retryId))!;
      assert.strictEqual(retry.receipt.outcome, "deleted");
      assert.deepStrictEqual(retry.receipt.forgetRetryOf, {
        operationId: intent.operationId,
        operationDigest: intent.operationDigest,
      });
      assert.deepStrictEqual(yield* store.pendingForgetIntents(10), []);
      assert.strictEqual((yield* store.readSuppressions(space, memoryId)).length, 1);
      assert.deepStrictEqual(yield* quota.commit(decision, environmentId, Effect.void), result);
    }).pipe(Effect.provide(live())),
  );
  it.effect.each([false, true])(
    "preserves earlier chunks and later updates (local=%s)",
    (local) => {
      const batches: string[][] = [];
      const previous: Array<M.MemoryPayload | undefined> = [];
      return Effect.gen(function* () {
        yield* seed;
        const sql = yield* SqlClient.SqlClient;
        const original = (yield* sql<{
          payload_json: string;
        }>`SELECT payload_json FROM orchestration_events WHERE sequence=1`)[0]!;
        const message = yield* decodeMessage(original.payload_json);
        yield* sql`UPDATE orchestration_events SET sequence=102 WHERE sequence=2`;
        for (let index = 2; index <= 101; index++) {
          yield* sql`INSERT INTO orchestration_events VALUES (${index},${id(1000 + index)},${threadId},'message.updated',${encodeMessage({ ...message, id: M.MessageId.make(`message-${index}`) })},${now},2,'thread')`;
        }
        const worker = yield* Worker.MemoryWorker;
        const store = yield* Store.MemoryStore;
        yield* worker.sweepDue();
        yield* worker.sweepDue();
        yield* worker.sweepDue();
        assert.deepStrictEqual(
          batches.map((batch) => batch.length),
          [100, 1],
        );
        assert.strictEqual(new Set(batches.flat()).size, 101);
        assert.deepStrictEqual(yield* store.pendingReports(100), []);
        const run = (yield* sql<{
          payload_json: string;
        }>`SELECT payload_json FROM orchestration_events WHERE sequence=102`)[0]!;
        yield* sql`INSERT INTO orchestration_events VALUES (103,${id(1200)},${threadId},'message.updated',${encodeMessage({ ...message, id: M.MessageId.make("later") })},${now},2,'thread')`;
        yield* sql`INSERT INTO orchestration_events VALUES (104,${id(1201)},${threadId},'run.updated',${run.payload_json},${now},2,'thread')`;
        yield* worker.sweepDue();
        assert.deepStrictEqual(batches.at(-1), ["later"]);
        assert.strictEqual(previous[0], undefined);
        assert.include(previous[1]!.text, "message-100");
        assert.strictEqual(previous[1]!.evidence[0]!.messageIds.length, 100);
        assert.include(previous[2]!.text, "message-101");
        const summaryId = M.MemoryId.make(
          Service.memoryStableUuid(`${environmentId}:${threadId}:summary`),
        );
        const aggregate = local ? undefined : yield* store.loadAggregate(space, summaryId);
        const final = local
          ? yield* store.readLocalSummaryPayload(
              environmentId,
              `${environmentId}:${threadId}:summary`,
            )
          : aggregate?.revisions.find((pair) => pair.revision.revisionId === aggregate.heads[0])
              ?.payload;
        if (!final) throw new Error("Missing summary");
        assert.include(final.text, "message-100");
        assert.include(final.text, "message-101");
        assert.include(final.text, "later");
        assert.strictEqual(new Set(final.evidence.flatMap((entry) => entry.messageIds)).size, 102);
      }).pipe(
        Effect.provide(
          live(
            false,
            (input) => {
              batches.push(input.messages.map((message) => message.messageId));
              previous.push(input.previousSummary);
            },
            local,
          ),
        ),
      );
    },
  );
  it.effect.each([
    { local: false, consolidate: false },
    { local: true, consolidate: false },
    { local: false, consolidate: true },
    { local: true, consolidate: true },
  ])(
    "rebuilds cumulative summaries after rollback (local=$local, consolidate=$consolidate)",
    ({ local, consolidate }) => {
      const inputs: M.GenerateMemorySummaryInput[] = [];
      return Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse(now));
        yield* seedRolledBackRegeneration;
        if (consolidate) yield* TestClock.adjust(86_400_000);
        const worker = yield* Worker.MemoryWorker;
        const store = yield* Store.MemoryStore;
        assert.include(
          inputs[0]!.messages.map((m) => m.messageId),
          M.MessageId.make("message"),
        );
        // The hook itself is bounded to 100 events per sweep.
        yield* worker.sweepDue();
        yield* worker.sweepDue();
        yield* worker.sweepDue();
        yield* worker.sweepDue();
        if (consolidate) {
          const sql = yield* SqlClient.SqlClient;
          assert.deepStrictEqual(
            yield* sql`SELECT status FROM memory_outbox WHERE kind='consolidate'`,
            [{ status: "completed" }],
          );
        }
        assert.strictEqual(inputs[1]!.previousSummary, undefined);
        assert.isTrue(inputs.slice(1).every((input) => input.messages.length <= 100));
        assert.isFalse(
          inputs
            .slice(1)
            .some(
              (input) =>
                input.messages.some((m) => m.messageId === "message") ||
                input.previousSummary?.text.includes("message"),
            ),
        );
        const summaryId = M.MemoryId.make(
          Service.memoryStableUuid(`${environmentId}:${threadId}:summary`),
        );
        const aggregate = local ? undefined : yield* store.loadAggregate(space, summaryId);
        const final = local
          ? yield* store.readLocalSummaryPayload(
              environmentId,
              `${environmentId}:${threadId}:summary`,
            )
          : aggregate?.revisions.find((pair) => pair.revision.revisionId === aggregate.heads[0])
              ?.payload;
        if (!final) throw new Error("Missing rebuilt summary");
        assert.notInclude(final.text, "message");
        assert.include(final.text, "run-b-100");
        const evidenceIds = new Set(final.evidence.flatMap((e) => e.messageIds));
        assert.isFalse(evidenceIds.has(M.MessageId.make("message")));
        assert.isTrue(evidenceIds.has(M.MessageId.make("survivor")));
        assert.strictEqual(evidenceIds.size, 102);
      }).pipe(Effect.provide(live(false, (input) => inputs.push(input), local)));
    },
  );
  it.effect.each([false, true])(
    "consolidates only new messages while carrying the completed summary (local=%s)",
    (local) => {
      const inputs: M.GenerateMemorySummaryInput[] = [];
      return Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse(now));
        yield* seed;
        const worker = yield* Worker.MemoryWorker;
        yield* worker.sweepDue();
        yield* laterLineageTurn;
        yield* TestClock.adjust(86400000);
        yield* worker.sweepDue();
        assert.deepStrictEqual(
          inputs.map((input) => input.messages.map((m) => m.messageId)),
          [["message"], ["paraphrase"]],
        );
        assert.strictEqual(inputs[1]?.previousSummary?.text, "message");
        const sql = yield* SqlClient.SqlClient;
        assert.deepStrictEqual(
          yield* sql`SELECT status,json_extract(metadata_json,'$.fromSequence') AS start FROM memory_outbox WHERE kind='consolidate'`,
          [{ status: "completed", start: 2 }],
        );
      }).pipe(Effect.provide(live(false, (input) => inputs.push(input), local)));
    },
  );
  it.effect.each(["empty", "other space"] as const)(
    "replays the unconsolidated range without a usable summary (%s)",
    (reason) => {
      const inputs: M.GenerateMemorySummaryInput[] = [];
      return Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse(now));
        yield* seed;
        const worker = yield* Worker.MemoryWorker;
        const sql = yield* SqlClient.SqlClient;
        yield* worker.sweepDue();
        if (reason === "other space")
          yield* sql`UPDATE memory_outbox SET space=${id(9090)} WHERE kind='summary'`;
        yield* laterLineageTurn;
        yield* TestClock.adjust(86400000);
        yield* worker.sweepDue();
        assert.deepStrictEqual(
          inputs[1]?.messages.map((m) => m.messageId),
          ["message", "paraphrase"],
        );
        assert.deepStrictEqual(
          yield* sql`SELECT status,json_extract(metadata_json,'$.fromSequence') AS start FROM memory_outbox WHERE kind='consolidate'`,
          [{ status: "completed", start: 0 }],
        );
      }).pipe(
        Effect.provide(
          live(
            false,
            (input) => inputs.push(input),
            false,
            0,
            false,
            () => reason === "empty" && inputs.length === 1,
          ),
        ),
      );
    },
  );
  it.effect.each([false, true])(
    "settles a fully summarized run on the first scan after 24 hours without replay (local=%s)",
    (local) => {
      const inputs: M.GenerateMemorySummaryInput[] = [];
      return Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse(now));
        yield* seed;
        const worker = yield* Worker.MemoryWorker;
        const sql = yield* SqlClient.SqlClient;
        const progress = sql`SELECT status,json_extract(metadata_json,'$.fromSequence') AS start FROM memory_outbox WHERE kind='consolidate'`;
        yield* worker.sweepDue();
        yield* TestClock.setTime(Date.parse(now) + 86_400_000 - 1);
        yield* worker.sweepDue();
        assert.deepStrictEqual(yield* progress, []);
        yield* TestClock.adjust(1);
        yield* worker.sweepDue();
        // The scan just before the boundary found nothing; the next scheduled one consolidates.
        assert.deepStrictEqual(yield* progress, []);
        yield* TestClock.adjust(Worker.MEMORY_CONTINUATION_SCAN_INTERVAL_MS);
        yield* worker.sweepDue();
        assert.deepStrictEqual(yield* progress, [{ status: "completed", start: 2 }]);
        yield* worker.sweepDue();
        assert.deepStrictEqual(yield* progress, [{ status: "completed", start: 2 }]);
        assert.deepStrictEqual(
          inputs.map((input) => input.messages.length),
          local ? [1] : [1, 0],
        );
        if (!local) {
          assert.strictEqual(inputs[1]?.previousSummary?.text, "message");
          assert.isTrue(inputs[1]?.promote);
        }
      }).pipe(Effect.provide(live(false, (input) => inputs.push(input), local)));
    },
  );
  it.effect("consolidates delayed terminal events using the processing clock", () =>
    Effect.gen(function* () {
      yield* seed;
      const sql = yield* SqlClient.SqlClient;
      const terminalAt = DateTime.formatIso(DateTime.add(DateTime.makeUnsafe(now), { hours: 1 }));
      yield* sql`UPDATE orchestration_events SET occurred_at=${terminalAt} WHERE sequence=2`;
      yield* TestClock.setTime(Date.parse(now) + 25 * 3600000);
      const worker = yield* Worker.MemoryWorker;
      yield* worker.sweepDue();
      const rows = yield* sql<{
        kind: string;
        status: string;
      }>`SELECT kind,status FROM memory_outbox WHERE kind='consolidate'`;
      assert.deepStrictEqual(rows, [{ kind: "consolidate", status: "completed" }]);
    }).pipe(Effect.provide(live())),
  );
});

const head = (store: Store.MemoryStore["Service"], target: M.MemoryId) =>
  store.loadAggregate(space, target).pipe(Effect.map((a) => a.heads[0]!));
const summaryMemoryId = M.MemoryId.make(
  Service.memoryStableUuid(`${environmentId}:${threadId}:summary`),
);
const laterLineageTurn = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const original = (yield* sql<{
    payload_json: string;
  }>`SELECT payload_json FROM orchestration_events WHERE sequence=1`)[0]!;
  const message = yield* decodeMessage(original.payload_json);
  const runRow = (yield* sql<{
    payload_json: string;
  }>`SELECT payload_json FROM orchestration_events WHERE sequence=2`)[0]!;
  const run = yield* decodeRun(runRow.payload_json);
  yield* sql`INSERT INTO orchestration_events VALUES (3,${id(9300)},${threadId},'message.updated',${encodeMessage({ ...message, id: M.MessageId.make("paraphrase"), role: "assistant", runId: M.RunId.make("later"), text: "synthetic memory paraphrase without a frame" })},${now},2,'thread')`;
  yield* sql`INSERT INTO orchestration_events VALUES (4,${id(9301)},${threadId},'run.updated',${encodeRun({ ...run, id: M.RunId.make("later"), ordinal: 2 })},${now},2,'thread')`;
});
it.effect.each([false, true, "multi"] as const)(
  "r4 injected context survives later turns and derived body pruning (derived=%s)",
  (derived) => {
    let generated = 0;
    return Effect.gen(function* () {
      yield* lineageSetup;
      const service = yield* Service.MemoryService;
      const store = yield* Store.MemoryStore;
      const snapshot = yield* Snapshot.MemorySnapshot;
      const worker = yield* Worker.MemoryWorker;
      const sql = yield* SqlClient.SqlClient;
      const a: M.MemoryUpsertInput = {
        ...lineageUpsert(9200),
        ...(derived
          ? {
              scope: {
                kind: "thread" as const,
                thread: { environmentId, threadId: M.ThreadId.make("unrelated") },
              },
            }
          : {}),
      };
      yield* service.upsert(a, Effect.void);
      const rA = yield* head(store, a.memoryId);
      const unrelated = {
        ...lineageUpsert(9250),
        scope: {
          kind: "thread" as const,
          thread: { environmentId, threadId: M.ThreadId.make("unrelated") },
        },
      };
      yield* service.upsert(unrelated, Effect.void);
      const unrelatedRevision = yield* head(store, unrelated.memoryId);
      yield* store.appendThreadLineage(
        { environmentId, threadId: M.ThreadId.make("other-owner") },
        space,
        [unrelatedRevision],
      );
      let rD: M.MemoryRevisionId | undefined;
      let rB: M.MemoryRevisionId | undefined;
      if (derived === "multi") {
        const b = { ...lineageUpsert(9202, [rA]), scope: a.scope };
        yield* service.upsert(b, Effect.void);
        rB = yield* head(store, b.memoryId);
      }
      if (derived) {
        const d = lineageUpsert(9201, [rB ?? rA]);
        yield* service.upsert(d, Effect.void);
        rD = yield* head(store, d.memoryId);
      }
      const selected = yield* snapshot.forThread(
        threadId,
        lineagePolicy,
        Effect.succeed(lineagePolicy),
      );
      assert.isDefined(selected);
      if (derived)
        assert.deepStrictEqual(
          selected!.items.map((i) => i.revisionId),
          [rD],
        );
      const lineage = yield* store.readThreadLineage({ environmentId, threadId }, space);
      assert.include(lineage.revisions, rA);
      if (rD) assert.include(lineage.revisions, rD);
      if (rB) assert.include(lineage.revisions, rB);
      for (const n of derived ? (rB ? [9202, 9201] : [9201]) : []) {
        const d = { ...lineageUpsert(n), ...(n === 9202 ? { scope: a.scope } : {}) };
        const aggregate = yield* store.loadAggregate(space, d.memoryId);
        const oldHead = aggregate.heads[0]!;
        const old = aggregate.revisions.find((p) => p.revision.revisionId === oldHead)!;
        yield* service.upsert(
          { ...d, operationId: M.MemoryOperationId.make(id(n + 11000)), expectedHeads: [oldHead] },
          Effect.void,
        );
        yield* sql`UPDATE memory_events SET receipt_json=json_set(receipt_json,'$.hubSequence',1) WHERE operation_id=${old.revision.operationId}`;
        yield* sql`UPDATE memory_outbox SET status='completed' WHERE space=${space} AND payload_ref=${old.revision.payloadRef}`;
        yield* sql`UPDATE memory_payloads SET purge_eligible_after=0 WHERE space=${space} AND payload_ref=${old.revision.payloadRef}`;
        yield* sql`INSERT INTO memory_compaction_state(space,published) VALUES (${space},1) ON CONFLICT(space) DO UPDATE SET published=1`;
        yield* store.prunePayloads(Date.parse(now), 100);
        assert.lengthOf(
          yield* sql`SELECT 1 FROM memory_payloads WHERE payload_ref=${old.revision.payloadRef}`,
          0,
        );
      }
      // Exclude the first run's source. The only usable message is a later native
      // paraphrase, yet its summary must retain the earlier injection's lineage.
      yield* laterLineageTurn;
      yield* sql`DELETE FROM orchestration_events WHERE sequence IN (1,2)`;
      yield* worker.sweepDue();
      assert.strictEqual(generated, 1);
      const summary = yield* store.loadAggregate(space, summaryMemoryId);
      const payload = summary.revisions.find(
        (p) => p.revision.revisionId === summary.heads[0],
      )!.payload!;
      assert.include(payload.derivedFromMemoryRevisions, rA);
      if (rD) assert.include(payload.derivedFromMemoryRevisions, rD);
      const fresh = yield* store.readThreadLineage(
        { environmentId, threadId: M.ThreadId.make("clean") },
        space,
      );
      assert.deepStrictEqual(fresh.revisions, []);
      assert.strictEqual(fresh.state, "tracked");
      yield* service.forget(
        {
          memorySpaceId: space,
          memoryId: a.memoryId,
          operationId: M.MemoryOperationId.make(id(10204)),
          expectedHeads: [yield* head(store, a.memoryId)],
        },
        Effect.void,
      );
      assert.lengthOf(
        yield* sql`SELECT 1 FROM memory_payloads WHERE memory_id=${summaryMemoryId}`,
        0,
      );
      // A source rebuild must fail before asking the generation transport again.
      const retry = work();
      const candidate = {
        ...retry,
        id: "r3-after-forget",
        memoryId: M.MemoryId.make(id(9299)),
        metadata: {
          ...retry.metadata,
          ...(retry.metadata.kind === "summary"
            ? {
                sourceWatermark: {
                  fromEventId: M.EventId.make(id(9300)),
                  toEventId: M.EventId.make(id(9301)),
                  throughSequence: 4,
                },
                memoryId: M.MemoryId.make(id(9299)),
                operationId: M.MemoryOperationId.make(id(10205)),
              }
            : {}),
        },
      };
      yield* store.enqueueWork(candidate);
      yield* worker.execute(candidate);
      assert.strictEqual(generated, 1);
      assert.strictEqual((yield* store.readWork(candidate.id))?.status, "cancelled");
      assert.include(
        (yield* store.readThreadLineage({ environmentId, threadId }, space)).revisions,
        rA,
      );
      assert.strictEqual(
        (yield* store.loadAggregate(space, unrelated.memoryId)).item?.status,
        "active",
      );
      assert.deepStrictEqual(
        (yield* store.readThreadLineage(
          { environmentId, threadId: M.ThreadId.make("other-owner") },
          space,
        )).revisions,
        [unrelatedRevision],
      );
      yield* sql`UPDATE orchestration_v2_projection_threads SET deleted_at=${now} WHERE thread_id=${threadId}`;
      yield* sql`INSERT INTO orchestration_events VALUES (5,${id(9302)},${threadId},'thread.deleted','{}',${now},2,'thread')`;
      yield* worker.sweepDue();
      assert.lengthOf(
        yield* sql`SELECT 1 FROM memory_thread_lineages WHERE thread_id=${threadId}`,
        0,
      );
      assert.deepStrictEqual(
        (yield* store.readThreadLineage(
          { environmentId, threadId: M.ThreadId.make("other-owner") },
          space,
        )).revisions,
        [unrelatedRevision],
      );
    }).pipe(
      Effect.provide(
        lineageLive(() => {
          generated++;
        }),
      ),
    );
  },
);
it.effect.each(["fork", "import", "transfer", "overflow"] as const)(
  "r3 unknown %s history never reaches generation",
  (kind) => {
    let generated = 0;
    return Effect.gen(function* () {
      yield* lineageSetup;
      const sql = yield* SqlClient.SqlClient;
      const payload =
        kind === "fork"
          ? { forkedFrom: { type: "provider_thread", providerThreadId: "missing" } }
          : kind === "import"
            ? {
                status: "not_loaded",
                nativeThreadRef: { nativeId: "synthetic" },
                providerSessionId: null,
              }
            : { sourceThreadId: "missing", targetThreadId: threadId };
      const event =
        kind === "fork"
          ? "thread.created"
          : kind === "import"
            ? "provider-thread.updated"
            : "context-transfer.created";
      yield* sql`INSERT INTO orchestration_events VALUES (0,${id(9400)},${threadId},${event},${JSON.stringify(payload)},${now},2,'thread')`;
      const store = yield* Store.MemoryStore;
      if (kind === "overflow") {
        yield* sql`DELETE FROM orchestration_events WHERE sequence=0`;
        yield* store.appendThreadLineage(
          { environmentId, threadId },
          space,
          Array.from({ length: 1000 }, (_, n) => M.MemoryRevisionId.make(id(9800 + n))),
        );
        yield* store.appendThreadLineage({ environmentId, threadId }, space, [
          M.MemoryRevisionId.make(id(10800)),
        ]);
      }
      assert.strictEqual(
        (yield* store.readThreadLineage({ environmentId, threadId }, space)).state,
        kind === "overflow" ? "overflow" : "unknown",
      );
      const service = yield* Service.MemoryService;
      yield* service.upsert(lineageUpsert(14900), Effect.void);
      const snapshot = yield* Snapshot.MemorySnapshot;
      assert.isDefined(
        yield* snapshot.forThread(threadId, lineagePolicy, Effect.succeed(lineagePolicy)),
      );
      const worker = yield* Worker.MemoryWorker;
      yield* worker.sweepDue();
      assert.strictEqual(generated, 0);
      assert.lengthOf(
        yield* sql`SELECT 1 FROM memory_payloads WHERE memory_id=${summaryMemoryId}`,
        0,
      );
    }).pipe(
      Effect.provide(
        lineageLive(() => {
          generated++;
        }),
      ),
    );
  },
);
it.effect.each([false, true])(
  "refuses ineligible generation inputs (unverified=%s)",
  (unverified) => {
    let generated = 0;
    return Effect.gen(function* () {
      yield* lineageSetup;
      const worker = yield* Worker.MemoryWorker;
      const service = yield* Service.MemoryService;
      const store = yield* Store.MemoryStore;
      yield* worker.sweepDue();
      assert.strictEqual(generated, 1);
      if (unverified) {
        const sql = yield* SqlClient.SqlClient;
        yield* sql`INSERT INTO memory_revision_marks VALUES (${space},${yield* head(store, summaryMemoryId)},'unverified')`;
        yield* laterLineageTurn;
        yield* worker.sweepDue();
        assert.strictEqual(generated, 1);
        return;
      }
      const deps: M.MemoryRevisionId[] = [];
      for (let n = 10000; n <= 10100; n++) {
        const value = lineageUpsert(n);
        yield* service.upsert(value, Effect.void);
        deps.push(yield* head(store, value.memoryId));
      }
      const current = yield* store.loadAggregate(space, summaryMemoryId);
      const previous = current.revisions.find(
        (p) => p.revision.revisionId === current.heads[0],
      )!.payload!;
      yield* service.upsert(
        {
          memorySpaceId: space,
          memoryId: summaryMemoryId,
          expectedHeads: current.heads,
          operationId: M.MemoryOperationId.make(id(12000)),
          scope: { kind: "thread", thread: { environmentId, threadId } },
          assertionKind: "inference",
          payload: { ...previous, derivedFromMemoryRevisions: deps.slice(0, 100) },
          baseBoundary: null,
        },
        Effect.void,
      );
      yield* store.appendThreadLineage({ environmentId, threadId }, space, [deps[100]!]);
      yield* laterLineageTurn;
      yield* worker.sweepDue();
      assert.strictEqual(generated, 1);
    }).pipe(
      Effect.provide(
        lineageLive(() => {
          generated++;
        }),
      ),
    );
  },
);

it.effect.each(threadProvenanceCases(threadId))(
  "production origin $name: $state lineage and delegation gate summary generation",
  (origin) => {
    let generated = 0;
    // Delegated children report to their parent; the parent's summary keeps what lasts.
    const summarized =
      origin.state === "tracked" &&
      !origin.createdJson.includes('"relationshipToParent":"subagent"');
    return Effect.gen(function* () {
      yield* lineageSetup;
      const sql = yield* SqlClient.SqlClient;
      const store = yield* Store.MemoryStore;
      const service = yield* Service.MemoryService;
      yield* sql`INSERT INTO orchestration_events VALUES (-10,${id(14500)},${threadId},'thread.created',${origin.createdJson},${now},2,'thread')`;
      for (const [i, event] of origin.events.entries())
        yield* sql`INSERT INTO orchestration_events VALUES (${i - 9},${id(14510 + i)},${event.streamId},${event.type},${event.payloadJson},${now},2,'thread')`;
      assert.strictEqual(
        (yield* store.readThreadLineage({ environmentId, threadId }, space)).state,
        origin.state,
      );
      yield* service.upsert(lineageUpsert(14501), Effect.void);
      assert.isDefined(
        yield* (yield* Snapshot.MemorySnapshot).forThread(
          threadId,
          lineagePolicy,
          Effect.succeed(lineagePolicy),
        ),
      );
      yield* (yield* Worker.MemoryWorker).sweepDue();
      assert.strictEqual(generated, summarized ? 1 : 0);
      assert.strictEqual(
        (yield* store.loadAggregate(space, summaryMemoryId)).heads.length,
        summarized ? 1 : 0,
      );
    }).pipe(
      Effect.provide(
        lineageLive(() => {
          generated++;
        }),
      ),
    );
  },
);

it.effect("r5 MCP body consumption reaches Worker summary and forget purges summary", () => {
  let generated = 0;
  return Effect.gen(function* () {
    yield* lineageSetup;
    const service = yield* Service.MemoryService;
    const store = yield* Store.MemoryStore;
    const sql = yield* SqlClient.SqlClient;
    const a = lineageUpsert(24000);
    yield* service.upsert(a, Effect.void);
    const rA = yield* head(store, a.memoryId);
    // The MCP read service boundary, without automatic snapshot injection.
    yield* service.read({ memorySpaceId: space, memoryId: a.memoryId }, Effect.void, {
      environmentId,
      threadId,
    });
    assert.deepStrictEqual(
      (yield* store.readThreadLineage({ environmentId, threadId }, space)).revisions,
      [rA],
    );
    yield* (yield* Worker.MemoryWorker).sweepDue();
    assert.strictEqual(generated, 1);
    const summary = yield* store.loadAggregate(space, summaryMemoryId);
    assert.include(
      summary.revisions.find((p) => p.revision.revisionId === summary.heads[0])!.payload!
        .derivedFromMemoryRevisions,
      rA,
    );
    yield* service.forget(
      {
        memorySpaceId: space,
        memoryId: a.memoryId,
        operationId: M.MemoryOperationId.make(id(24001)),
        expectedHeads: [rA],
      },
      Effect.void,
    );
    assert.lengthOf(
      yield* sql`SELECT 1 FROM memory_payloads WHERE memory_id=${summaryMemoryId}`,
      0,
    );
  }).pipe(
    Effect.provide(
      lineageLive(() => {
        generated++;
      }),
    ),
  );
});
