import { NodeId, ThreadId, type OrchestrationV2Subagent } from "@ntpo/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  deriveTaskMap,
  mergeTaskRecords,
  placeTaskMap,
  recentTaskMapTasks,
  taskMapPath,
  type TaskMapTask,
} from "./taskMap.ts";

const id = (value: string) => NodeId.make(value);
const at = (minute: number) => DateTime.makeUnsafe(Date.UTC(2026, 11, 31, 9, minute));

/** Only the fields the map reads; ids double as titles and child threads. */
function task(
  name: string,
  minute: number,
  fields: Partial<OrchestrationV2Subagent> = {},
): OrchestrationV2Subagent {
  return {
    id: id(name),
    title: name,
    prompt: name,
    childThreadId: ThreadId.make(name),
    status: "completed",
    startedAt: at(minute),
    completedAt: at(minute + 1),
    updatedAt: at(minute + 1),
    ...fields,
  } as OrchestrationV2Subagent;
}

function derive(
  subagents: ReadonlyArray<OrchestrationV2Subagent>,
  options: { readonly asks?: string; readonly working?: string } = {},
) {
  return deriveTaskMap({
    subagents,
    child: (record) =>
      record.childThreadId === options.working
        ? { activityRunStatus: "running", activityRunStartedAt: at(50) }
        : undefined,
    asksPerson: (record) => record.childThreadId === options.asks,
  });
}

const summary = (tasks: ReadonlyArray<TaskMapTask>) =>
  tasks.map(({ id, state, before }) => [id, state, before]);

describe("task map", () => {
  it("keeps the newer of a read record and a held one", () => {
    const merged = mergeTaskRecords(
      [task("old", 1), task("a", 2), task("b", 3, { status: "running" })],
      [task("a", 2, { status: "running", updatedAt: at(1) }), task("b", 3), task("c", 4)],
    );
    expect(merged.map(({ id, status }) => [id, status])).toEqual([
      ["old", "completed"],
      ["a", "completed"],
      ["b", "completed"],
      ["c", "completed"],
    ]);
  });

  it("orders tasks by start and links each to the earlier tasks it builds on", () => {
    const tasks = derive([
      task("table", 5, { buildsOn: [id("a"), id("b"), id("gone")], status: "running" }),
      task("a", 1),
      task("b", 2, { status: "failed" }),
    ]);
    expect(summary(tasks)).toEqual([
      ["a", "done", []],
      ["b", "failed", []],
      ["table", "running", ["a", "b"]],
    ]);
    expect(tasks.map((entry) => entry.retry)).toEqual([false, false, false]);
  });

  it("marks a task that builds only on a failed one as handed out again", () => {
    const tasks = derive([
      task("run", 1, { status: "failed" }),
      task("again", 2, { status: "running", buildsOn: [id("run")] }),
    ]);
    expect(tasks.map((entry) => entry.retry)).toEqual([false, true]);
  });

  it("shows a question for the person over the running state it interrupts", () => {
    const [asking] = derive([task("a", 1, { status: "running" })], { asks: "a", working: "a" });
    expect(asking?.state).toBe("yours");
  });

  it("keeps a follow-up to the same agent on its first task without a loop", () => {
    const thread = ThreadId.make("a");
    const tasks = derive([
      task("a", 1),
      task("b", 2, { buildsOn: [id("a")] }),
      task("a-again", 3, { childThreadId: thread, buildsOn: [id("b")], status: "running" }),
    ]);
    expect(summary(tasks)).toEqual([
      ["a", "running", []],
      ["b", "done", ["a"]],
    ]);
  });

  it("keeps review rounds in one thread as separate steps with their own outcome", () => {
    const thread = ThreadId.make("review");
    const tasks = derive(
      [
        task("review", 1),
        task("fix", 2, { buildsOn: [id("review")] }),
        task("round-2", 3, {
          childThreadId: thread,
          continuedFrom: id("review"),
          buildsOn: [id("fix")],
          status: "running",
        }),
      ],
      { working: "review" },
    );
    expect(summary(tasks)).toEqual([
      ["review", "done", []],
      ["fix", "done", ["review"]],
      ["round-2", "running", ["fix", "review"]],
    ]);
  });

  it("follows everything a task was built on and nothing beside it", () => {
    const tasks = derive([
      task("a", 1),
      task("b", 2),
      task("c", 3, { buildsOn: [id("a")] }),
      task("d", 4, { buildsOn: [id("c")] }),
    ]);
    expect([...taskMapPath(tasks, id("d"))].toSorted()).toEqual(["a", "c", "d"]);
    expect(taskMapPath(tasks, id("missing")).size).toBe(0);
  });

  it("drops old finished tasks but keeps open ones and what they were built on", () => {
    const old = Array.from({ length: 5 }, (_, index) => task(`old-${index}`, index));
    const tasks = derive([
      ...old,
      task("open", 6, { status: "running", buildsOn: [id("old-1")] }),
      task("new", 7),
    ]);
    expect(recentTaskMapTasks(tasks, 1).map((entry) => entry.id)).toEqual(["old-1", "open", "new"]);
  });

  it("puts a task under what it builds on and wraps a step wider than the panel", () => {
    const tasks = derive([
      task("a", 1),
      task("b", 2),
      task("c", 3),
      task("d", 4),
      task("under-b", 5, { buildsOn: [id("b")] }),
    ]);
    const places = placeTaskMap(tasks, 3);
    expect(Object.fromEntries(places)).toEqual({
      a: { row: 1, column: 0 },
      b: { row: 1, column: 1 },
      c: { row: 1, column: 2 },
      d: { row: 2, column: 0 },
      "under-b": { row: 3, column: 1 },
    });
  });
});
