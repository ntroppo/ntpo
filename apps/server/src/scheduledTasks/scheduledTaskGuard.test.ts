import { assert, it } from "@effect/vitest";
import { ThreadId } from "@ntpo/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import { webhookTaskInput, withWebhookService } from "./ScheduledRunFixture.testkit.ts";

const interval = () =>
  webhookTaskInput({
    prompt: "Check build",
    threadMode: "new_thread",
    schedule: { type: "interval", everyMs: 60_000 },
  });

function nextMinute(workers: Map<string, Effect.Effect<void>>) {
  return TestClock.adjust("1 minute").pipe(
    Effect.andThen(workers.get("scheduled-tasks") ?? Effect.die("Missing scheduler")),
  );
}

it.effect.each(["queued", "running"] as const)(
  "skips the next new_thread interval while the previous firing is %s but allows Run now",
  (runStatus) => {
    const workers = new Map<string, Effect.Effect<void>>();
    return withWebhookService(
      ({ service }) =>
        Effect.gen(function* () {
          const { task } = yield* service.upsert(yield* interval());
          yield* nextMinute(workers);
          const [first] = (yield* service.list()).tasks;
          assert.equal(first?.lastRun?.status, runStatus);
          yield* nextMinute(workers);
          const [skipped] = (yield* service.list()).tasks;
          assert.equal(skipped?.runCount, 1);
          assert.notEqual(skipped?.nextRunAt, first?.nextRunAt);
          assert.equal((yield* service.runNow({ id: task.id })).task.runCount, 2);
        }),
      { workers, runStatus },
    );
  },
);

it.effect(
  "a continue routine skips a running firing and resumes on the interval after completion",
  () => {
    const workers = new Map<string, Effect.Effect<void>>();
    return withWebhookService(
      ({ service, sql, runs }) =>
        Effect.gen(function* () {
          const threadId = ThreadId.make("bot-thread");
          const now = DateTime.now.pipe(Effect.map(DateTime.formatIso));
          yield* sql`INSERT INTO channel_runtime_state (key, value_json, updated_at)
      VALUES ('bot:environment:test', ${JSON.stringify({ bot: { threadId } })}, ${yield* now})`;
          const { task } = yield* service.upsert(
            {
              ...(yield* interval()),
              threadId,
              threadMode: "continue",
              runtimeMode: "approval-required",
            },
            {
              memoryGrantCeiling: "none",
              owner: { principalId: "person", grantedScopes: ["orchestration:read"] },
            },
          );
          yield* nextMinute(workers);
          const [first] = (yield* service.list()).tasks;
          const firingId = first?.lastRun?.firingId;
          if (!firingId) return assert.fail("Expected an admitted routine");
          yield* runs.finishChannelFiring({
            firingId,
            outcome: { type: "accepted", threadId },
            at: yield* now,
          });
          yield* nextMinute(workers);
          assert.equal((yield* service.list()).tasks[0]?.runCount, 1);
          yield* runs.finishChannelFiring({
            firingId,
            outcome: { type: "completed" },
            at: yield* now,
          });
          yield* nextMinute(workers);
          const [resumed] = (yield* service.list()).tasks;
          assert.equal(resumed?.id, task.id);
          assert.equal(resumed?.runCount, 2);
        }),
      { workers },
    );
  },
);

it.effect("pauses after five failed turns and starts a fresh streak on re-enable", () => {
  const workers = new Map<string, Effect.Effect<void>>();
  return withWebhookService(
    ({ service, sql }) =>
      Effect.gen(function* () {
        const { task } = yield* service.upsert(yield* interval());
        const state = sql`SELECT enabled,next_run_at,run_count FROM scheduled_tasks WHERE task_id=${task.id}`;
        for (let period = 1; period <= 2; period++) {
          for (let i = 0; i < 4; i++) yield* nextMinute(workers);
          assert.equal((yield* service.list()).tasks[0]?.enabled, true);
          yield* nextMinute(workers);
          assert.deepStrictEqual(yield* state, [
            { enabled: 0, next_run_at: null, run_count: 5 * period },
          ]);
          if (period === 1) yield* service.setEnabled({ id: task.id, enabled: true });
        }
        yield* nextMinute(workers);
        assert.equal((yield* service.list()).tasks[0]?.runCount, 10);
      }),
    { workers, runStatus: "failed" },
  );
});

it.effect("a completed turn breaks a streak of rejected dispatches", () => {
  const workers = new Map<string, Effect.Effect<void>>();
  const failLaunches = { remaining: 4 };
  return withWebhookService(
    ({ service }) =>
      Effect.gen(function* () {
        yield* service.upsert(yield* interval());
        for (let i = 0; i < 5; i++) yield* nextMinute(workers);
        assert.equal((yield* service.list()).tasks[0]?.lastRun?.status, "completed");
        failLaunches.remaining = 5;
        for (let i = 0; i < 4; i++) yield* nextMinute(workers);
        assert.equal((yield* service.list()).tasks[0]?.enabled, true);
        yield* nextMinute(workers);
        assert.equal((yield* service.list()).tasks[0]?.enabled, false);
      }),
    { workers, failLaunches },
  );
});
