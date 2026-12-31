import { WsRpcGroup, WS_METHODS } from "./rpc.ts";
import { MemoryCurrentAccess, MemoryTaskGrantCeilingField } from "./memory.ts";
import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";

import {
  ForwardCompatibleArray,
  ForwardCompatibleOptional,
  IsoDateTime,
  ProjectId,
  ScheduledTaskId,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";
import { ModelSelection } from "./modelSelection.ts";
import {
  OrchestrationV2Actor,
  OrchestrationV2CreationSource,
  OrchestrationV2ThreadLaunchWorkspaceStrategy,
} from "./orchestrationV2.ts";
import { ProviderInteractionMode, RuntimeMode } from "./providerPolicy.ts";
import {
  MIN_SCHEDULED_TASK_INTERVAL_MS,
  ScheduledTask,
  ScheduledTaskListResult,
  ScheduledTaskRun,
  ScheduledTaskRunStatus,
  ScheduledTaskUpsertInput,
  ScheduledTaskSchedule,
  ScheduledTaskUpsertSchedule,
  ScheduledTaskWebhookEndpoint,
} from "./scheduledTask.ts";

import { ScheduledTaskRecentRun } from "./scheduledTaskRecentRuns.ts";

// ScheduledTask as clients shipped before recentRuns decode it, frozen at f74894c1a2e.
const ShippedScheduledTask = Schema.Struct({
  memoryGrantCeiling: MemoryTaskGrantCeilingField,
  currentMemoryAccess: Schema.optionalKey(MemoryCurrentAccess),
  id: ScheduledTaskId,
  title: TrimmedNonEmptyString,
  prompt: TrimmedNonEmptyString,
  enabled: Schema.Boolean,
  notificationPolicy: Schema.optional(Schema.String),
  schedule: ScheduledTaskSchedule,
  projectId: ProjectId,
  threadId: Schema.NullOr(ThreadId),
  workspaceStrategy: OrchestrationV2ThreadLaunchWorkspaceStrategy,
  modelSelection: ModelSelection,
  runtimeMode: RuntimeMode,
  interactionMode: ProviderInteractionMode,
  createdBy: OrchestrationV2Actor,
  creationSource: OrchestrationV2CreationSource,
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
  nextRunAt: Schema.NullOr(IsoDateTime),
  lastRunAt: Schema.NullOr(IsoDateTime),
  lastRunStatus: ScheduledTaskRunStatus,
  lastRun: ForwardCompatibleOptional(ScheduledTaskRun),
  lastRunError: Schema.NullOr(Schema.String),
  runCount: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  webhook: Schema.optional(ScheduledTaskWebhookEndpoint),
  ntpoBotRoutine: Schema.optionalKey(Schema.Literal(true)),
});
const decodeShippedList = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      tasks: ForwardCompatibleArray(ShippedScheduledTask),
      timeZone: Schema.optional(TrimmedNonEmptyString),
    }),
  ),
);

const taskJson = Schema.fromJsonString(ScheduledTask);
const encodeTaskJson = Schema.encodeSync(taskJson);
const decodeTaskJson = Schema.decodeSync(taskJson);
const decodeTask = Schema.decodeUnknownSync(ScheduledTask);
const decodeRecentRun = Schema.decodeUnknownSync(ScheduledTaskRecentRun);
const decodePolicy = Schema.decodeUnknownSync(ScheduledTask.fields.notificationPolicy);
const decodeUpsert = Schema.decodeUnknownSync(ScheduledTaskUpsertInput);
const decodeSchedule = Schema.decodeUnknownSync(ScheduledTaskSchedule);
const decodeUpsertSchedule = Schema.decodeUnknownSync(ScheduledTaskUpsertSchedule);

describe("ScheduledTaskSchedule", () => {
  it("keeps legacy sub-minute persisted schedules readable", () => {
    expect(
      decodeSchedule({
        type: "interval",
        everyMs: MIN_SCHEDULED_TASK_INTERVAL_MS - 1,
      }),
    ).toEqual({
      type: "interval",
      everyMs: MIN_SCHEDULED_TASK_INTERVAL_MS - 1,
    });
  });
});

it.each([
  "literal",
  " ",
  "\t\n",
  "{{body.bad",
  "{{unknown.field}}",
  "{{body.issue..id}}",
  "{{body.issue. .id}}",
  "{{query.foo.}}",
  "{{query. }}",
])("rejects invalid dedupe template %s", (replayKey) => {
  expect(() => decodeUpsertSchedule({ type: "webhook", dedupe: { replayKey } })).toThrow();
  expect(() =>
    decodeUpsertSchedule({ type: "webhook", dedupe: { coalesceKey: replayKey } }),
  ).toThrow();
});
it("accepts dedupe templates whose key names contain spaces", () => {
  const dedupe = {
    replayKey: "{{query.pull request}}",
    coalesceKey: "pr-{{ body.pull request.id }}",
  };
  expect(decodeUpsertSchedule({ type: "webhook", dedupe })).toEqual({ type: "webhook", dedupe });
});
describe("webhook filters", () => {
  const accepts = (filters: unknown) => {
    try {
      decodeUpsertSchedule({ type: "webhook", filters });
      return true;
    } catch {
      return false;
    }
  };

  it("rejects empty or unknown paths, unknown ops, and values that do not fit the op", () => {
    expect(accepts([{ path: "", op: "exists" }])).toBe(false);
    expect(accepts([{ path: "  ", op: "exists" }])).toBe(false);
    expect(accepts([{ path: "request", op: "exists" }])).toBe(false);
    expect(accepts([{ path: "header.x-github-event", op: "exists" }])).toBe(false);
    expect(accepts([{ path: "body.action", op: "in", value: "opened" }])).toBe(false);
    expect(accepts([{ path: "body.action", op: "in", value: [] }])).toBe(false);
    for (const value of ["", " opened", "opened ", "a,b"]) {
      expect(accepts([{ path: "body.action", op: "in", value: [value] }])).toBe(false);
    }
    expect(accepts([{ path: "body.label.name", op: "in", value: ["needs review"] }])).toBe(true);
    expect(accepts([{ path: "body.action", op: "equals" }])).toBe(false);
    expect(accepts([{ path: "body.action", op: "matches", value: "^opened$" }])).toBe(false);
  });
});

describe("persisted task memory ceiling", () => {
  it("omits default ceilings from JSON and preserves explicit access ceilings", () => {
    const row = {
      id: "task",
      title: "Synthetic schedule",
      prompt: "Synthetic prompt",
      enabled: true,
      schedule: { type: "interval", everyMs: 60000 },
      projectId: "project",
      threadId: null,
      workspaceStrategy: { type: "root" },
      modelSelection: { instanceId: "codex", model: "model" },
      runtimeMode: "full-access",
      interactionMode: "default",
      createdBy: "agent",
      creationSource: "mcp",
      createdAt: "2026-10-15T00:00:00.000Z",
      updatedAt: "2026-10-15T00:00:00.000Z",
      nextRunAt: null,
      lastRunAt: null,
      lastRunStatus: "never",
      lastRunError: null,
      runCount: 0,
    };
    const persisted = decodeTask(row);
    expect(persisted.memoryGrantCeiling).toBe("none");
    expect(persisted).not.toHaveProperty("currentMemoryAccess");
    const assessment = { access: "read", reason: "read_only_destination" } as const;
    const current = decodeTask({
      ...row,
      currentMemoryAccess: assessment,
    });
    expect(decodeTaskJson(encodeTaskJson(current)).currentMemoryAccess).toEqual(assessment);
    expect(() =>
      decodeTask({
        ...row,
        currentMemoryAccess: { access: "write", reason: "ceiling" },
      }),
    ).toThrow();
    expect(() =>
      decodeTask({
        ...row,
        currentMemoryAccess: { access: "none", reason: "/private/path" },
      }),
    ).toThrow();
    expect(decodeTaskJson(encodeTaskJson(persisted)).memoryGrantCeiling).toBe("none");
    expect(() =>
      decodeUpsert({
        ...row,
        memoryGrantCeiling: "read_write",
      }),
    ).toThrow();
    const codec = Schema.Struct({ memoryGrantCeiling: MemoryTaskGrantCeilingField });
    expect(Schema.decodeSync(codec)({})).toEqual({ memoryGrantCeiling: "none" });
    expect(Schema.encodeSync(codec)({})).toEqual({});
    expect(JSON.parse(encodeTaskJson(persisted))).not.toHaveProperty("memoryGrantCeiling");
    for (const memoryGrantCeiling of ["none", "read", "read_write"] as const) {
      expect(Schema.decodeSync(codec)({ memoryGrantCeiling })).toEqual({
        memoryGrantCeiling,
      });
      expect(Schema.encodeSync(codec)({ memoryGrantCeiling })).toEqual(
        memoryGrantCeiling === "none" ? {} : { memoryGrantCeiling },
      );
      const task = decodeTask({ ...row, memoryGrantCeiling });
      const encoded = encodeTaskJson(task);
      if (memoryGrantCeiling === "none") {
        expect(JSON.parse(encoded)).not.toHaveProperty("memoryGrantCeiling");
      } else {
        expect(JSON.parse(encoded)).toHaveProperty("memoryGrantCeiling", memoryGrantCeiling);
      }
      expect(decodeTaskJson(encoded).memoryGrantCeiling).toBe(memoryGrantCeiling);
    }
    const rpc = WsRpcGroup.requests.get(WS_METHODS.scheduledTasksUpsert)!;
    const decodeRpc = Schema.decodeUnknownSync(Schema.fromJsonString(rpc.payloadSchema));
    const publicInput = {
      title: row.title,
      prompt: row.prompt,
      enabled: true,
      schedule: row.schedule,
      projectId: row.projectId,
      workspaceStrategy: row.workspaceStrategy,
      modelSelection: row.modelSelection,
      runtimeMode: row.runtimeMode,
      interactionMode: row.interactionMode,
    };
    expect(decodeRpc(JSON.stringify(publicInput))).toHaveProperty("title", row.title);
    for (const memoryGrantCeiling of ["none", "read", "read_write"])
      expect(() => decodeRpc(JSON.stringify({ ...publicInput, memoryGrantCeiling }))).toThrow();
    expect(() => Schema.decodeUnknownSync(codec)({ memoryGrantCeiling: "full-access" })).toThrow();
  });
});

describe("scheduled run outcomes", () => {
  const task = {
    id: "task",
    title: "Synthetic schedule",
    prompt: "Synthetic prompt",
    enabled: true,
    schedule: { type: "interval", everyMs: 60000 },
    projectId: "project",
    threadId: null,
    workspaceStrategy: { type: "root" },
    modelSelection: { instanceId: "codex", model: "model" },
    runtimeMode: "full-access",
    interactionMode: "default",
    createdBy: "user",
    creationSource: "web",
    createdAt: "2026-10-15T00:00:00.000Z",
    updatedAt: "2026-10-15T00:00:00.000Z",
    nextRunAt: null,
    lastRunAt: null,
    lastRunStatus: "running",
    lastRunError: null,
    runCount: 1,
  };
  it("validates precheck writes while keeping old and future task lists readable", () => {
    const precheck = { command: "git status", timeoutMs: 1000 };
    expect(decodeUpsert({ ...task, precheck }).precheck).toEqual(precheck);
    expect(decodeUpsert({ ...task, precheck: null }).precheck).toBeNull();
    for (const invalid of [
      { command: " " },
      ...[999, 1000.5, 60001].map((timeoutMs) => ({ ...precheck, timeoutMs })),
    ]) {
      expect(() => decodeUpsert({ ...task, precheck: invalid })).toThrow();
    }
    const encoded = encodeTaskJson(decodeTask({ ...task, precheck }));
    expect(decodeTaskJson(encoded).precheck).toEqual(precheck);
    const wire = `{"tasks":[${encoded}]}`;
    expect(decodeShippedList(wire).tasks[0]?.id).toBe(task.id);
    expect(decodeTask({ ...task, precheck: { future: true } })).not.toHaveProperty("precheck");
  });
  it("accepts a legacy task without lastRun", () => {
    expect(decodeTask(task)).not.toHaveProperty("lastRun");
  });
  it.each([
    "dispatching",
    "queued",
    "running",
    "completed",
    "failed",
    "interrupted",
    "cancelled",
    "rolled_back",
    "unknown",
  ])("round-trips scheduled outcome %s through task JSON", (status) => {
    const lastRun = {
      firingId: "firing",
      dispatchStatus: "accepted",
      status,
      threadId: "thread",
      runId: "run",
      requestedAt: task.createdAt,
      dispatchedAt: task.createdAt,
      startedAt: null,
      completedAt: null,
    };
    const decoded = decodeTask({ ...task, lastRun });
    const old = ScheduledTask.mapFields(({ lastRun: _lastRun, ...fields }) => fields);
    expect(
      Schema.decodeUnknownSync(Schema.fromJsonString(old))(encodeTaskJson(decoded)).lastRunStatus,
    ).toBe("running");
    expect(decodeTaskJson(encodeTaskJson(decoded)).lastRun).toEqual(lastRun);
  });
  it("keeps a task when a future nested outcome is unknown", () => {
    expect(decodeTask({ ...task, lastRun: { status: "future" } }).lastRun).toBeUndefined();
  });
  it("ignores client-supplied lastRun on task mutation", () => {
    const input = decodeUpsert({
      ...task,
      lastRun: { status: "completed" },
      firingId: "forged",
    });
    expect(input).not.toHaveProperty("lastRun");
    expect(input).not.toHaveProperty("firingId");
  });
  it("old schema decodes new-server output", () => {
    const old = ScheduledTask.mapFields(({ lastRun: _lastRun, ...fields }) => fields);
    const output = decodeTask(task);
    expect(
      Schema.decodeUnknownSync(Schema.fromJsonString(old))(encodeTaskJson(output)).lastRunStatus,
    ).toBe("running");
  });

  const run = (index: number, overrides: Record<string, unknown> = {}) => ({
    firingId: `scheduled-task:ntpo-bot-check-in:thread:${index}:manual`,
    status: "completed",
    requestedAt: task.createdAt,
    completedAt: task.updatedAt,
    ...overrides,
  });
  const routine = {
    ...task,
    ntpoBotRoutine: true,
    recentRuns: [
      run(2, { quiet: true, conversation: { threadId: "bot-thread", inputId: "input-2" } }),
      run(1, { status: "failed", dispatchFailed: true }),
    ],
  };
  const decodeList = Schema.decodeUnknownSync(Schema.fromJsonString(ScheduledTaskListResult));
  it("a routine's recent runs decode, and older clients ignore them", () => {
    const wire = JSON.stringify({ tasks: [routine], timeZone: "Asia/Seoul" });
    const [decoded] = decodeList(wire).tasks;
    expect(decoded?.recentRuns).toEqual(routine.recentRuns);
    const { recentRuns: _recent, ...shipped } = decoded ?? {};
    expect(decodeShippedList(wire).tasks).toEqual([shipped]);
  });
  it("preserves base run fields across versions with and without provenance", () => {
    const baseRun = ScheduledTaskRecentRun.mapFields(
      ({ origin: _origin, taskThreadId: _taskThreadId, ...fields }) => fields,
    );
    const oldRun = routine.recentRuns[0];
    const newRun = { ...oldRun, origin: "event", taskThreadId: "work" };

    expect(Schema.decodeUnknownSync(baseRun)(newRun)).toEqual(oldRun);
    expect(decodeRecentRun(oldRun)).toEqual(oldRun);
    expect(
      decodeList(
        JSON.stringify({
          tasks: [{ ...routine, recentRuns: [newRun], recentRunsIncomplete: true }],
        }),
      ).tasks[0],
    ).toMatchObject({ recentRuns: [newRun], recentRunsIncomplete: true });
  });
  it("a recentRuns that is not an array drops the history and keeps the routine", () => {
    const [decoded] = decodeList(
      JSON.stringify({ tasks: [{ ...routine, recentRuns: { firingId: "firing" } }] }),
    ).tasks;
    expect(decoded).toHaveProperty("id", "task");
    expect(decoded).not.toHaveProperty("recentRuns");
  });
  it("keeps every readable run: more than seven, and a status added later", () => {
    const runs = Array.from({ length: 9 }, (_, index) => run(index));
    const future = run(9, { status: "paused_by_policy" });
    const [decoded] = decodeList(
      JSON.stringify({
        tasks: [
          {
            ...routine,
            recentRuns: [future, { status: 1 }, { ...run(10), dispatchFailed: false }, ...runs],
          },
        ],
      }),
    ).tasks;
    expect(decoded?.recentRuns).toEqual([future, ...runs]);
  });
});

it("accepts only known policy writes and keeps future policies on task reads", () => {
  const base = {
    title: "Task",
    prompt: "Run",
    enabled: true,
    schedule: { type: "interval", everyMs: 60000 },
    projectId: "project",
    workspaceStrategy: { type: "root" },
    modelSelection: { instanceId: "codex", model: "model" },
    runtimeMode: "full-access",
    interactionMode: "default",
  };
  for (const notificationPolicy of ["all_runs", "failed_runs_only", "important_updates"])
    expect(decodeUpsert({ ...base, notificationPolicy })).toHaveProperty(
      "notificationPolicy",
      notificationPolicy,
    );
  for (const notificationPolicy of [null, "future"])
    expect(() => decodeUpsert({ ...base, notificationPolicy })).toThrow();
  expect(decodePolicy("future")).toBe("future");
});
