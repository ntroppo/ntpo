import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { ThreadId } from "@ntpo/contracts";
import * as DateTime from "effect/DateTime";
import * as NodeSqliteClient from "@ntpo/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Queue from "effect/Queue";
import * as SqlClient from "effect/sql/SqlClient";
import * as TestClock from "effect/testing/TestClock";
import { runMigrations } from "../persistence/Migrations.ts";
import { webhookTaskInput, withWebhookService } from "./ScheduledRunFixture.testkit.ts";

const interval = (command: string) =>
  webhookTaskInput({
    prompt: "Review the changes.",
    schedule: { type: "interval", everyMs: 60_000 },
    precheck: { command },
  });

const readState = (sql: SqlClient.SqlClient) =>
  sql<{
    hash: string | null;
    output: string | null;
    checked: string | null;
  }>`SELECT last_precheck_hash AS hash, last_precheck_output AS output,
  last_precheck_checked_at AS checked FROM scheduled_tasks`.pipe(Effect.map((rows) => rows[0]));

const project = (sql: SqlClient.SqlClient, cwd: string) =>
  sql`INSERT INTO projection_projects(project_id,title,workspace_root,scripts_json,created_at,updated_at)
      VALUES ('project-webhook','project',${cwd},'[]','t','t')`;

const tick = (workers: Map<string, Effect.Effect<void>>) =>
  TestClock.adjust("1 minute").pipe(
    Effect.andThen(workers.get("scheduled-tasks") ?? Effect.die("Missing scheduler")),
  );

it.effect("migration 220 keeps existing schedules and starts without a precheck baseline", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* runMigrations({ toMigrationInclusive: 219 });
    yield* sql`INSERT INTO scheduled_tasks (task_id,title,prompt,enabled,schedule_json,project_id,workspace_strategy_json,model_selection_json,runtime_mode,interaction_mode,created_by,creation_source,created_at,updated_at,last_run_status,run_count)
      VALUES ('old','title','prompt',1,'{}','project','{}','{}','full-access','default','user','web','t','t','never',0)`;
    expect(yield* runMigrations({ toMigrationInclusive: 220 })).toEqual([
      [220, "ScheduledTaskPrecheck"],
    ]);
    expect(yield* readState(sql)).toEqual({ hash: null, output: null, checked: null });
    expect(yield* sql`SELECT task_id, precheck_json FROM scheduled_tasks`).toEqual([
      { task_id: "old", precheck_json: null },
    ]);
    expect(yield* runMigrations({ toMigrationInclusive: 220 })).toEqual([]);
  }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
);

it.effect(
  "dispatches a bounded first excerpt and changed lines, skips identical ticks, and honors Run now",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const cwd = yield* fs.makeTempDirectoryScoped();
      const workers = new Map<string, Effect.Effect<void>>();
      const tail = "\n" + "가".repeat(2000);
      yield* withWebhookService(
        ({ service, launches, sql }) =>
          Effect.gen(function* () {
            yield* project(sql, cwd);
            yield* fs.writeFileString(cwd + "/report", "old" + tail);
            const input = yield* interval(
              `node -e "process.stdout.write(require('fs').readFileSync('report'))"`,
            );
            const { task } = yield* service.upsert(input);
            expect(task.precheck?.command).toContain("report");
            yield* tick(workers);
            const [first] = yield* Queue.takeAll(launches);
            const text = first?.initialMessage?.text ?? "";
            expect(text).toContain("<precheck_delta>\nold");
            expect(text).toContain("</precheck_delta>");
            expect(Buffer.byteLength(text)).toBeLessThanOrEqual(4096 + task.prompt.length + 2);
            const stored = yield* readState(sql);
            expect(stored?.hash).toMatch(/^[0-9a-f]{64}$/);
            expect(stored?.output).toBe("old" + tail);
            const { precheck: _ignored, ...legacy } = input;
            expect((yield* service.upsert(legacy)).task.precheck).toEqual(task.precheck);
            yield* tick(workers);
            expect(yield* Queue.size(launches)).toBe(0);
            const [skipped] = (yield* service.list()).tasks;
            expect(skipped).toMatchObject({
              runCount: 1,
              lastRunStatus: "succeeded",
              lastRunError: null,
              nextRunAt: "1970-01-01T00:03:00.000Z",
            });
            expect((yield* readState(sql))?.checked).not.toBe(stored?.checked);
            yield* fs.writeFileString(cwd + "/report", "new" + tail);
            yield* tick(workers);
            const [changed] = yield* Queue.takeAll(launches);
            expect(changed?.initialMessage?.text).toContain(
              "<precheck_delta>\n- old\n+ new\n</precheck_delta>",
            );
            expect((yield* readState(sql))?.hash).not.toBe(stored?.hash);
            expect((yield* readState(sql))?.output).toBe("new" + tail);
            expect((yield* service.runNow({ id: task.id })).task.runCount).toBe(3);
            expect(yield* Queue.size(launches)).toBe(1);
            yield* service.upsert({ ...input, precheck: { command: "echo replacement" } });
            expect(yield* readState(sql)).toEqual({ hash: null, output: null, checked: null });
            yield* tick(workers);
            expect((yield* readState(sql))?.hash).toBeTruthy();
            expect(
              (yield* service.upsert({ ...input, precheck: null })).task.precheck,
            ).toBeUndefined();
            expect(yield* readState(sql)).toEqual({ hash: null, output: null, checked: null });
          }),
        { workers },
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("retries the same output after a dispatch rejection", () => {
  const workers = new Map<string, Effect.Effect<void>>();
  return withWebhookService(
    ({ service, launches, sql }) =>
      Effect.gen(function* () {
        yield* project(sql, process.cwd());
        yield* service.upsert(yield* interval("echo retry"));
        yield* tick(workers);
        expect((yield* service.list()).tasks[0]?.lastRunStatus).toBe("failed");
        expect((yield* readState(sql))?.hash).toBeNull();
        yield* tick(workers);
        expect(yield* Queue.size(launches)).toBe(2);
        expect((yield* readState(sql))?.hash).toBeTruthy();
      }),
    { workers, failLaunches: { remaining: 1 } },
  );
});

it.effect("reports denied checks as failures, pausing after five without a launch", () => {
  const workers = new Map<string, Effect.Effect<void>>();
  return withWebhookService(
    ({ service, launches, sql }) =>
      Effect.gen(function* () {
        yield* project(sql, process.cwd());
        yield* service.upsert({
          ...(yield* interval("echo denied")),
          runtimeMode: "approval-required",
        });
        for (let index = 0; index < 5; index++) yield* tick(workers);
        const [task] = (yield* service.list()).tasks;
        expect(task).toMatchObject({ enabled: false, runCount: 5, lastRunStatus: "failed" });
        expect(task?.lastRunError).toContain("full-access");
        expect((yield* readState(sql))?.checked).toBeTruthy();
        expect(yield* Queue.size(launches)).toBe(0);
      }),
    { workers },
  );
});

it.effect("uses the bound worktree and advances the baseline only after channel acceptance", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const cwd = yield* fs.makeTempDirectoryScoped();
    yield* fs.writeFileString(cwd + "/report", "from worktree");
    const workers = new Map<string, Effect.Effect<void>>();
    yield* withWebhookService(
      ({ service, sql, runs }) =>
        Effect.gen(function* () {
          yield* project(sql, process.cwd());
          const threadId = ThreadId.make("bot-thread");
          yield* sql`INSERT INTO channel_runtime_state (key, value_json, updated_at)
        VALUES ('bot:environment:test', json_object('bot',json_object('threadId',${threadId})), 't')`;
          yield* sql`INSERT INTO orchestration_v2_projection_threads
        (thread_id,project_id,title,default_provider,runtime_mode,interaction_mode,created_at,updated_at,payload_json)
        VALUES (${threadId},'project-webhook','bot','codex','full-access','default','t','t',json_object('worktreePath',${cwd}))`;
          const input = yield* interval(
            `node -e "process.stdout.write(require('fs').readFileSync('report'))"`,
          );
          yield* service.upsert(
            { ...input, threadId, threadMode: "continue" },
            {
              memoryGrantCeiling: "none",
              owner: { principalId: "person", grantedScopes: ["orchestration:read"] },
            },
          );
          yield* tick(workers);
          const [linked] = yield* sql<{
            text: string;
          }>`SELECT json_extract(payload_json,'$.text') AS text FROM scheduled_task_channel_inputs`;
          expect(linked?.text).toContain("<precheck_delta>\nfrom worktree");
          expect((yield* readState(sql))?.hash).toBeNull();
          const firingId = (yield* service.list()).tasks[0]?.lastRun?.firingId;
          if (!firingId) throw new Error("Missing scheduled firing");
          yield* runs.finishChannelFiring({
            firingId,
            outcome: { type: "accepted", threadId },
            at: DateTime.formatIso(yield* DateTime.now),
          });
          expect((yield* readState(sql))?.output).toBe("from worktree");
        }),
      { workers },
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("a non-zero check records the failure without replacing the last accepted output", () => {
  const workers = new Map<string, Effect.Effect<void>>();
  return withWebhookService(
    ({ service, launches, sql }) =>
      Effect.gen(function* () {
        yield* project(sql, process.cwd());
        const input = yield* interval(`node -e "console.log('partial'); process.exitCode=9"`);
        yield* service.upsert(input);
        yield* sql`UPDATE scheduled_tasks SET last_precheck_hash='prior',last_precheck_output='ready'`;
        yield* tick(workers);
        const [task] = (yield* service.list()).tasks;
        expect(task?.lastRunStatus).toBe("failed");
        expect(task?.lastRunError).toContain("code 9");
        expect(yield* readState(sql)).toMatchObject({
          hash: "prior",
          output: "ready",
          checked: expect.any(String),
        });
        expect(yield* Queue.size(launches)).toBe(0);
      }),
    { workers },
  );
});
