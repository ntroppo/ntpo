import type {
  ModelSelection,
  OrchestrationV2CreationSource,
  ProjectId,
  ScheduledTask,
  ScheduledTaskUpsertInput,
  ThreadId,
} from "@ntpo/contracts";
import { ScheduledTaskId } from "@ntpo/contracts";

const CHECK_IN_TITLE = "Check in";

export const CHECK_IN_PROMPT =
  "Look over my ntpo bot tasks: anything failed, stuck, waiting on my answer, or finished since you last checked in. If something needs me, tell me in one short message. If nothing needs me, report no update.";

export const CHECK_IN_DEFAULT_TIME = "09:00";

export const CHECK_IN_DEFAULT_WEEKDAYS: readonly number[] = [1, 2, 3, 4, 5];

export type CheckInRoutineSource = Pick<ScheduledTask, "id" | "title" | "threadId">;

const checkInTaskId = (botThreadId: ThreadId) =>
  ScheduledTaskId.make(`ntpo-bot-check-in:${botThreadId}`);

export function checkInRoutineInput(input: {
  readonly bot: { readonly projectId: ProjectId; readonly threadId: ThreadId };
  readonly modelSelection: ModelSelection;
  readonly creationSource: OrchestrationV2CreationSource;
  readonly timeOfDay?: string;
  readonly weekdays?: readonly number[];
}): ScheduledTaskUpsertInput {
  return {
    id: checkInTaskId(input.bot.threadId),
    title: CHECK_IN_TITLE,
    prompt: CHECK_IN_PROMPT,
    enabled: true,
    notificationPolicy: "important_updates",
    schedule: {
      type: "fixed_time",
      timeOfDay: input.timeOfDay ?? CHECK_IN_DEFAULT_TIME,
      weekdays: [...new Set(input.weekdays ?? CHECK_IN_DEFAULT_WEEKDAYS)].sort((a, b) => a - b),
    },
    projectId: input.bot.projectId,
    threadId: input.bot.threadId,

    workspaceStrategy: { type: "root" },
    modelSelection: input.modelSelection,

    runtimeMode: "approval-required",
    interactionMode: "default",
    creationSource: input.creationSource,
  };
}

export function findCheckInRoutine<Task extends CheckInRoutineSource>(
  tasks: readonly Task[],
  botThreadId: ThreadId,
): Task | undefined {
  const id = checkInTaskId(botThreadId);
  return tasks.find((task) => task.id === id);
}
