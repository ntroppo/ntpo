import {
  OrchestrationV2GetThreadProjectionError,
  type OrchestrationV2GetThreadTasksResult,
  type OrchestrationV2Subagent,
  type ThreadId,
} from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import { truncateDetail } from "../WireProjection.ts";

const MAX_TASKS = 500;
const MAX_BODY_BYTES = 2_048;

/** The newest tasks a thread handed to other threads, settled ones included, oldest first. */
export const readThreadTasks = Effect.fn("ThreadTasks.read")(function* <E>(
  threads: {
    readonly getThreadRecords: (
      threadId: ThreadId,
      fields: ReadonlyArray<"subagents">,
    ) => Effect.Effect<{ readonly subagents: ReadonlyArray<OrchestrationV2Subagent> }, E>;
  },
  threadId: ThreadId,
) {
  const { subagents } = yield* threads.getThreadRecords(threadId, ["subagents"]).pipe(
    Effect.mapError(
      (cause) =>
        new OrchestrationV2GetThreadProjectionError({
          threadId,
          message: "Failed to load the thread's tasks",
          cause,
        }),
    ),
  );
  return {
    subagents: subagents
      .filter((task) => task.childThreadId !== null || task.remote !== undefined)
      .slice(-MAX_TASKS)
      .map((task) => {
        const progress = truncateDetail(task.progress, MAX_BODY_BYTES);
        return {
          ...task,
          prompt: truncateDetail(task.prompt, MAX_BODY_BYTES) ?? "",
          result: truncateDetail(task.result ?? undefined, MAX_BODY_BYTES) ?? null,
          ...(progress === undefined ? {} : { progress }),
        };
      }),
  } satisfies OrchestrationV2GetThreadTasksResult;
});
