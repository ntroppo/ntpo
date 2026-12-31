import {
  isOrchestrationV2WorkActive,
  type NodeId,
  type OrchestrationV2Subagent,
  type OrchestrationV2ThreadShell,
} from "@ntpo/contracts";
import * as DateTime from "effect/DateTime";

import { formatSubagentDisplayTitle } from "./subagentDisplay.ts";

export type TaskMapState = "yours" | "running" | "queued" | "done" | "failed" | "stopped";

export interface TaskMapTask {
  /** The task's first record; follow-ups to the same agent stay on this one. */
  readonly id: NodeId;
  readonly title: string;
  readonly state: TaskMapState;
  readonly startedAt: number | null;
  readonly completedAt: number | null;
  readonly before: ReadonlyArray<NodeId>;
  /** Handed out again after the one task it builds on failed. */
  readonly retry: boolean;
  readonly record: OrchestrationV2Subagent;
}

type LiveChild = Pick<OrchestrationV2ThreadShell, "activityRunStatus" | "activityRunStartedAt">;

const millis = (value: DateTime.Utc | null | undefined) =>
  value ? DateTime.toEpochMillis(value) : null;

const byStart = (left: OrchestrationV2Subagent, right: OrchestrationV2Subagent) =>
  (millis(left.startedAt) ?? millis(left.updatedAt) ?? 0) -
    (millis(right.startedAt) ?? millis(right.updatedAt) ?? 0) || (left.id < right.id ? -1 : 1);

/** A continued review round is a step of its own; any other record of one agent is one task. */
function agentKey(record: OrchestrationV2Subagent): string {
  if (record.continuedFrom !== undefined) return record.id;
  if (record.childThreadId !== null) return record.childThreadId;
  return record.remote?.threadId ? `${record.remote.host}:${record.remote.threadId}` : record.id;
}

const childKey = (record: OrchestrationV2Subagent) =>
  record.childThreadId ??
  (record.remote?.threadId ? `${record.remote.host}:${record.remote.threadId}` : null);

function taskState(
  record: OrchestrationV2Subagent,
  live: LiveChild | undefined,
  asksPerson: boolean,
): TaskMapState {
  if (asksPerson) return "yours";
  if (live?.activityRunStatus) return "running";
  switch (record.status) {
    case "completed":
      return "done";
    case "failed":
      return "failed";
    case "cancelled":
    case "interrupted":
      return "stopped";
    case "idle":
    case "pending":
      return "queued";
    default:
      return "running";
  }
}

/** A client holds the latest turns and gets their updates; the older records come from one read. */
export function mergeTaskRecords(
  read: ReadonlyArray<OrchestrationV2Subagent>,
  held: ReadonlyArray<OrchestrationV2Subagent>,
): ReadonlyArray<OrchestrationV2Subagent> {
  const merged = new Map(read.map((record) => [record.id, record]));
  for (const record of held) {
    const known = merged.get(record.id);
    if (!known || (millis(record.updatedAt) ?? 0) >= (millis(known.updatedAt) ?? 0))
      merged.set(record.id, record);
  }
  return [...merged.values()];
}

/** The tasks a thread handed out, oldest first, each with the earlier tasks it builds on. */
export function deriveTaskMap(input: {
  readonly subagents: ReadonlyArray<OrchestrationV2Subagent>;
  readonly child: (record: OrchestrationV2Subagent) => LiveChild | undefined;
  readonly asksPerson: (record: OrchestrationV2Subagent) => boolean;
}): ReadonlyArray<TaskMapTask> {
  const records = [...input.subagents]
    .filter(
      (record) =>
        record.promotedAt === undefined &&
        (record.childThreadId !== null || record.remote !== undefined),
    )
    .sort(byStart);
  const groups = new Map<string, OrchestrationV2Subagent[]>();
  const newest = new Map<string, NodeId>();
  for (const record of records) {
    const key = agentKey(record);
    const group = groups.get(key);
    if (group) group.push(record);
    else groups.set(key, [record]);
    const child = childKey(record);
    if (child !== null) newest.set(child, record.id);
  }
  const taskOf = new Map<NodeId, NodeId>();
  const tasks: Array<Omit<TaskMapTask, "before" | "retry"> & { readonly links: NodeId[] }> = [];
  for (const group of groups.values()) {
    const first = group[0];
    const record = group.at(-1);
    if (first === undefined || record === undefined) continue;
    for (const { id } of group) taskOf.set(id, first.id);
    const child = childKey(record);
    // Only the newest round speaks for the agent's thread; earlier rounds keep their own outcome.
    const current = child === null || newest.get(child) === record.id;
    const live = current ? input.child(record) : undefined;
    const state = taskState(record, live, current && input.asksPerson(record));
    const active = state === "yours" || state === "running";
    tasks.push({
      id: first.id,
      title: formatSubagentDisplayTitle(record.title || record.prompt).split("\n", 1)[0] ?? "",
      state,
      startedAt: (active ? millis(live?.activityRunStartedAt) : null) ?? millis(record.startedAt),
      completedAt:
        active || isOrchestrationV2WorkActive(record.status) ? null : millis(record.completedAt),
      record,
      links: group.flatMap((entry) => [
        ...(entry.buildsOn ?? []),
        ...(entry.continuedFrom === undefined ? [] : [entry.continuedFrom]),
      ]),
    });
  }
  const order = new Map(tasks.map((task, index) => [task.id, index]));
  const byId = new Map(tasks.map((task) => [task.id, task]));
  return tasks.map(({ links, ...task }, index) => {
    // Only earlier tasks count, so merged records can never make a loop.
    const before = [
      ...new Set(
        links.flatMap((id) => {
          const target = taskOf.get(id);
          return target !== undefined && (order.get(target) ?? index) < index ? [target] : [];
        }),
      ),
    ];
    const only = before.length === 1 ? before[0] : undefined;
    const state = only === undefined ? undefined : byId.get(only)?.state;
    return { ...task, before, retry: state === "failed" || state === "stopped" };
  });
}

/** The task and everything it was built on. */
export function taskMapPath(
  tasks: ReadonlyArray<TaskMapTask>,
  id: NodeId | null,
): ReadonlySet<NodeId> {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const path = new Set<NodeId>();
  const pending = id === null || !byId.has(id) ? [] : [id];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (path.has(next)) continue;
    path.add(next);
    pending.push(...(byId.get(next)?.before ?? []));
  }
  return path;
}

/** The newest tasks plus those still open, with everything they build on; older ones stay listed. */
export function recentTaskMapTasks(
  tasks: ReadonlyArray<TaskMapTask>,
  limit: number,
): ReadonlyArray<TaskMapTask> {
  if (tasks.length <= limit) return tasks;
  const kept = new Set<NodeId>();
  for (const [index, task] of tasks.entries()) {
    const open = task.state === "yours" || task.state === "running" || task.state === "queued";
    if (open || index >= tasks.length - limit)
      for (const id of taskMapPath(tasks, task.id)) kept.add(id);
  }
  return tasks.filter((task) => kept.has(task.id));
}

export interface TaskMapPlace {
  readonly row: number;
  readonly column: number;
}

/** Row 0 is the conversation; a step with more tasks than columns continues on the next row. */
export function placeTaskMap(
  tasks: ReadonlyArray<TaskMapTask>,
  columns: number,
): ReadonlyMap<NodeId, TaskMapPlace> {
  const steps: TaskMapTask[][] = [];
  const stepOf = new Map<NodeId, number>();
  for (const task of tasks) {
    const step = Math.max(-1, ...task.before.map((id) => stepOf.get(id) ?? -1)) + 1;
    stepOf.set(task.id, step);
    (steps[step] ??= []).push(task);
  }
  const places = new Map<NodeId, TaskMapPlace>();
  let row = 1;
  for (const step of steps) {
    const wanted = step.map((task) => ({
      task,
      column: task.before.length
        ? Math.min(...task.before.map((id) => places.get(id)?.column ?? 0))
        : 0,
    }));
    let free = new Set(Array.from({ length: columns }, (_, column) => column));
    for (const { task, column } of wanted.sort((a, b) => a.column - b.column)) {
      if (free.size === 0) {
        row += 1;
        free = new Set(Array.from({ length: columns }, (_, index) => index));
      }
      const nearest = [...free].reduce((best, candidate) =>
        Math.abs(candidate - column) < Math.abs(best - column) ? candidate : best,
      );
      free.delete(nearest);
      places.set(task.id, { row, column: nearest });
    }
    row += 1;
  }
  return places;
}
