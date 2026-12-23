import { CheckIcon, ListTodoIcon } from "~/components/solar";
import { memo, type ComponentProps } from "react";

import { formatDuration } from "../../session-logic";
import { cn } from "~/lib/utils";
import { Spinner } from "../ui/spinner";
import { ComposerBanner } from "./ComposerBanner";

export interface ComposerTasksProgress {
  readonly step: string;
  readonly completedSteps: number;
  readonly totalSteps: number;
  readonly live: boolean;
}

export interface ComposerTaskStep {
  readonly durationMs?: number;
  readonly step: string;
  readonly status: "pending" | "inProgress" | "completed";
}

const MAX_TASK_SEGMENTS = 10;

const taskStatusLabels = {
  pending: "Pending",
  inProgress: "Running",
  completed: "Completed",
} satisfies Record<ComposerTaskStep["status"], string>;

function keyedTaskSteps(steps: readonly ComposerTaskStep[]) {
  const occurrences = new Map<string, number>();
  return steps.map((step) => {
    const occurrence = occurrences.get(step.step) ?? 0;
    occurrences.set(step.step, occurrence + 1);
    return { key: `${step.step}:${occurrence}`, step };
  });
}

function TaskSegments({
  className,
  steps,
}: {
  readonly className?: string;
  readonly steps: readonly ComposerTaskStep[];
}) {
  if (steps.length <= 1 || steps.length > MAX_TASK_SEGMENTS) return null;

  return (
    <span aria-hidden className={cn("flex w-10 shrink-0 items-center gap-0.5", className)}>
      {keyedTaskSteps(steps).map(({ key, step }) => (
        <span
          key={key}
          className={cn(
            "h-[3px] min-w-0 flex-1 rounded-full",
            step.status === "completed"
              ? "bg-success"
              : step.status === "inProgress"
                ? "bg-primary"
                : "bg-muted-foreground/25",
          )}
        />
      ))}
    </span>
  );
}

function TaskStatusMark({ status }: { readonly status: ComposerTaskStep["status"] }) {
  if (status === "completed") {
    return (
      <span className="grid size-4 place-items-center rounded-full bg-success/16 text-success">
        <CheckIcon className="size-2.5" />
      </span>
    );
  }
  if (status === "inProgress") {
    return (
      <span className="flex text-primary">
        <Spinner size="xs" />
      </span>
    );
  }
  return <span className="size-3.5 rounded-full border border-dashed border-muted-foreground/45" />;
}

function TaskSummary({
  progress,
  steps,
}: {
  readonly progress: ComposerTasksProgress;
  readonly steps: readonly ComposerTaskStep[];
}) {
  return (
    <>
      <ComposerBanner.Icon>
        <ListTodoIcon />
      </ComposerBanner.Icon>
      <ComposerBanner.Content>
        <span className="shrink-0 text-muted-foreground">Tasks</span>
        <span
          className="min-w-0 flex-1 truncate text-left font-medium text-foreground/80"
          data-composer-task-current="true"
        >
          {progress.step}
        </span>
      </ComposerBanner.Content>
      <ComposerBanner.Actions>
        <ComposerBanner.Count
          className={progress.completedSteps >= progress.totalSteps ? "text-success" : undefined}
          data-composer-task-progress="true"
        >
          {progress.completedSteps}/{progress.totalSteps}
        </ComposerBanner.Count>
        <TaskSegments className="hidden w-20 @min-[560px]:flex" steps={steps} />
      </ComposerBanner.Actions>
    </>
  );
}

export const ComposerTasksContent = memo(function ComposerTasksContent({
  progress,
  steps,
}: {
  readonly progress: ComposerTasksProgress;
  readonly steps: readonly ComposerTaskStep[];
}) {
  return (
    <div data-chat-composer-collapsed-controls="true" data-chat-composer-tasks-drawer="true">
      <ComposerBanner.Row data-composer-tasks-badge="true">
        <TaskSummary progress={progress} steps={steps} />
      </ComposerBanner.Row>
      <ComposerBanner.Scroll data-composer-tasks-scroll="true">
        <ComposerBanner.Children
          render={<ul role="list" />}
          aria-label={`Task list. ${progress.completedSteps} of ${progress.totalSteps} complete.`}
          data-composer-tasks-list="true"
        >
          {keyedTaskSteps(steps).map(({ key, step }) => (
            <ComposerBanner.Row key={key} render={<li />} className="items-start py-1 pe-2">
              <ComposerBanner.Icon className="h-4">
                <TaskStatusMark status={step.status} />
              </ComposerBanner.Icon>
              <ComposerBanner.Content
                className={cn(
                  "block wrap-anywhere",
                  step.status === "completed"
                    ? "text-muted-foreground/55 dark:text-muted-foreground/60"
                    : step.status === "inProgress"
                      ? "text-foreground/90"
                      : "text-muted-foreground/70",
                )}
              >
                <span className="sr-only">{taskStatusLabels[step.status]}: </span>
                {step.step}
              </ComposerBanner.Content>
              <ComposerBanner.Actions>
                <span
                  className="min-w-12 text-right text-3xs/4 whitespace-nowrap text-muted-foreground/45 dark:text-muted-foreground/60 tabular-nums"
                  data-composer-task-duration="true"
                >
                  {step.durationMs !== undefined
                    ? formatDuration(step.durationMs)
                    : step.status === "inProgress" && progress.live
                      ? "now"
                      : null}
                </span>
              </ComposerBanner.Actions>
            </ComposerBanner.Row>
          ))}
        </ComposerBanner.Children>
      </ComposerBanner.Scroll>
    </div>
  );
});

export const ComposerTasksDrawer = memo(function ComposerTasksDrawer(
  props: ComponentProps<typeof ComposerTasksContent>,
) {
  return (
    <ComposerBanner.Attachment>
      <ComposerBanner.Root>
        <ComposerTasksContent {...props} />
      </ComposerBanner.Root>
    </ComposerBanner.Attachment>
  );
});
