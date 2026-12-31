// @effect-diagnostics-next-line nodeBuiltinImport:off -- Incremental hashing includes bytes beyond the capture limit.
import * as NodeCrypto from "node:crypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { type ScheduledTask, ScheduledTaskPrecheck, type ScheduledTaskRun } from "@ntpo/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as SqlClient from "effect/sql/SqlClient";
import { iso, nextRunAt } from "./Schedule.ts";
import { taskError } from "./scheduledTaskError.ts";
import type { ScheduledTaskPrecheckRow } from "./ScheduledTaskRow.ts";

export const encodePrecheck = Schema.encodeSync(Schema.fromJsonString(ScheduledTaskPrecheck));

const OUTPUT_LIMIT = 64 * 1024;
const DELTA_LIMIT = 4096;
const OPEN = "<precheck_delta>\n";
const CLOSE = "\n</precheck_delta>";

function bounded(text: string, bytes: number) {
  const buffer = Buffer.from(text);
  if (buffer.length <= bytes) return text;
  return new TextDecoder().decode(buffer.subarray(0, bytes - 3), { stream: true }) + "…";
}

function lineDelta(previous: string, output: string) {
  const before = previous.split("\n");
  const after = output.split("\n");
  let start = 0;
  while (start < before.length && before[start] === after[start]) start++;
  while (before.length > start && after.length > start && before.at(-1) === after.at(-1)) {
    before.pop();
    after.pop();
  }
  const removed = before
    .slice(start)
    .map((line) => "- " + line)
    .join("\n");
  const added = after
    .slice(start)
    .map((line) => "+ " + line)
    .join("\n");
  return [removed, added]
    .filter(Boolean)
    .map((part) => bounded(part, 2000))
    .join("\n");
}

function delta(previous: string | null, output: string) {
  const text = previous === null ? output : lineDelta(previous, output);
  const escaped = (
    text || (previous === null ? "(empty output)" : "(change beyond captured output)")
  )
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  return OPEN + bounded(escaped, DELTA_LIMIT - OPEN.length - CLOSE.length) + CLOSE;
}

function capture() {
  const digest = NodeCrypto.createHash("sha256");
  let text = "";
  let pendingCR = false;
  let bytes = 0;
  function append(chunk: string) {
    digest.update(chunk);
    if (bytes < OUTPUT_LIMIT) text += chunk.slice(0, OUTPUT_LIMIT - bytes);
    bytes += Buffer.byteLength(chunk);
  }
  return {
    write(chunk: string) {
      const full = (pendingCR ? "\r" : "") + chunk;
      pendingCR = full.endsWith("\r");
      append((pendingCR ? full.slice(0, -1) : full).replace(/\r\n?/g, "\n"));
    },
    finish() {
      if (pendingCR) append("\n");
      return {
        text: bounded(text, OUTPUT_LIMIT),
        hash: digest.digest("hex"),
        truncated: bytes > OUTPUT_LIMIT,
      };
    },
  };
}

const failed = (error: string, output = "") =>
  ({ status: "failed", error, outputExcerpt: bounded(output, DELTA_LIMIT) }) as const;

interface PrecheckInput {
  readonly precheck: ScheduledTaskPrecheck;
  readonly runtimeMode: ScheduledTask["runtimeMode"];
  readonly cwd: string | null;
  readonly previousHash: string | null;
  readonly previousOutput: string | null;
  readonly trigger: "scheduled" | "manual" | "webhook";
}

export const runScheduledTaskPrecheck = Effect.fn("ScheduledTaskPrecheck.run")(function* (
  input: PrecheckInput,
) {
  if (input.runtimeMode !== "full-access")
    return failed("Scheduled prechecks require full-access mode.");
  const { cwd, precheck } = input;
  if (!cwd) return failed("Could not resolve the scheduled precheck workspace.");
  const timeoutMs = precheck.timeoutMs ?? 15_000;
  const stdout = capture();
  const stderr = capture();
  const execute = Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const child = yield* spawner.spawn(
      ChildProcess.make(precheck.command, {
        cwd,
        shell: true,
        stdin: "ignore",
        forceKillAfter: "500 millis",
      }),
    );
    const [code] = yield* Effect.all(
      [
        child.exitCode,
        child.stdout.pipe(
          Stream.decodeText(),
          Stream.runForEach((chunk) => Effect.sync(() => stdout.write(chunk))),
        ),
        child.stderr.pipe(
          Stream.decodeText(),
          Stream.runForEach((chunk) => Effect.sync(() => stderr.write(chunk))),
        ),
      ],
      { concurrency: 3 },
    );
    return code;
  }).pipe(Effect.scoped);
  const spawner = yield* Effect.serviceOption(ChildProcessSpawner.ChildProcessSpawner);
  const result = yield* (
    Option.isSome(spawner)
      ? execute.pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner.value))
      : execute.pipe(Effect.provide(NodeServices.layer))
  ).pipe(
    Effect.timeout(timeoutMs),
    Effect.catchDefect(() => Effect.succeed("Could not start the scheduled precheck.")),
    Effect.catch((error) =>
      Effect.succeed(
        error._tag === "TimeoutError"
          ? `Scheduled precheck timed out after ${timeoutMs} ms.`
          : "Could not run the scheduled precheck.",
      ),
    ),
  );
  const out = stdout.finish();
  const err = stderr.finish();
  const combined = [out.text, err.text].filter(Boolean).join("\n");
  const output = bounded(combined, OUTPUT_LIMIT);
  if (typeof result === "string") return failed(result, output);
  if (result !== 0) return failed(`Scheduled precheck exited with code ${result}.`, output);
  const hash = NodeCrypto.createHash("sha256")
    .update(out.truncated || err.truncated ? out.hash + ":" + err.hash : combined)
    .digest("hex");
  if (input.trigger === "scheduled" && hash === input.previousHash)
    return { status: "no_change", hash } as const;
  const previous = hash === input.previousHash ? null : input.previousOutput;
  return { status: "changed", hash, output, delta: delta(previous, output) } as const;
});

export const makeTaskPrecheck = Effect.fn("ScheduledTaskPrecheck.make")(function* () {
  const sql = yield* SqlClient.SqlClient;
  return Effect.fn("ScheduledTaskPrecheck.prepare")(
    function* (task: ScheduledTask, trigger: PrecheckInput["trigger"]) {
      if (!task.precheck) return null;
      const config = encodePrecheck(task.precheck);
      const existingPath =
        task.workspaceStrategy.type === "existing_worktree"
          ? task.workspaceStrategy.worktreePath
          : null;
      const [row] = yield* sql<
        Pick<ScheduledTaskPrecheckRow, "last_precheck_hash" | "last_precheck_output"> & {
          cwd: string | null;
        }
      >`
      SELECT s.last_precheck_hash, s.last_precheck_output,
        CASE
          WHEN t.thread_id IS NOT NULL THEN coalesce(json_extract(t.payload_json,'$.worktreePath'),p.workspace_root)
          WHEN s.thread_id IS NULL AND p.project_id IS NOT NULL THEN coalesce(${existingPath},p.workspace_root)
        END AS cwd
      FROM scheduled_tasks s
      LEFT JOIN projection_projects p ON p.project_id=s.project_id AND p.deleted_at IS NULL
      LEFT JOIN orchestration_v2_projection_threads t ON t.thread_id=s.thread_id AND t.project_id=p.project_id AND t.deleted_at IS NULL
      WHERE s.task_id=${task.id} AND s.created_at=${task.createdAt} AND s.updated_at=${task.updatedAt}
        AND s.enabled=${Number(task.enabled)} AND s.next_run_at IS ${task.nextRunAt}
        AND s.runtime_mode=${task.runtimeMode} AND s.thread_id IS ${task.threadId} AND s.project_id=${task.projectId}
        AND s.precheck_json=${config}`;
      if (!row) return yield* taskError("Schedule task changed before precheck.");
      const check = yield* runScheduledTaskPrecheck({
        precheck: task.precheck,
        trigger,
        runtimeMode: task.runtimeMode,
        cwd: row.cwd,
        previousHash: row.last_precheck_hash,
        previousOutput: row.last_precheck_output,
      });
      const now = yield* DateTime.withCurrentZoneLocal(DateTime.nowInCurrentZone);
      const updated = yield* sql`UPDATE scheduled_tasks SET last_precheck_checked_at=${iso(now)}
      ${check.status === "no_change" ? sql`, next_run_at=${nextRunAt(task, now)}` : sql``}
      WHERE task_id=${task.id} AND created_at=${task.createdAt} AND updated_at=${task.updatedAt}
        AND runtime_mode=${task.runtimeMode} AND precheck_json=${config}
        AND enabled=${Number(task.enabled)} AND next_run_at IS ${task.nextRunAt} AND last_run_at IS ${task.lastRunAt}
        AND thread_id IS ${task.threadId} AND project_id=${task.projectId}
      RETURNING task_id`;
      if (!updated.length) return yield* taskError("Schedule task changed during precheck.");
      return check;
    },
    Effect.catchTags({
      SqlError: (cause) =>
        Effect.fail(taskError("Could not record scheduled precheck.", { cause })),
    }),
  );
});

export const settlePrecheck = Effect.fn("ScheduledTaskPrecheck.settle")(function* (
  sql: SqlClient.SqlClient,
  row: {
    readonly task_id: string;
    readonly firing_id: string;
    readonly pending_precheck_json: string | null;
  },
  status: ScheduledTaskRun["dispatchStatus"],
) {
  const pending = row.pending_precheck_json;
  if (!pending || (status !== "accepted" && status !== "failed")) return;
  if (status === "accepted")
    yield* sql`UPDATE scheduled_tasks SET
    last_precheck_hash=json_extract(${pending},'$.hash'),
    last_precheck_output=json_extract(${pending},'$.output')
    WHERE task_id=${row.task_id} AND last_firing_id=${row.firing_id}
      AND json_extract(precheck_json,'$.command')=json_extract(${pending},'$.command')`;
  yield* sql`UPDATE scheduled_task_runs SET pending_precheck_json=NULL WHERE firing_id=${row.firing_id}`;
});
