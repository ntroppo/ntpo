import type { TaskMapTask } from "@ntpo/client-runtime/state/task-map";
import { useGT } from "gt-react";

import { tickTextContent } from "~/lib/tickTextContent";

const MINUTE = 60_000;

/** What a task's state means right now: how long it runs, or how it ended. */
export function TaskNote({
  task,
  short = false,
  took = false,
}: {
  readonly task: TaskMapTask;
  /** Where the full wording would leave no room for the title. */
  readonly short?: boolean;
  /** Also say how long a finished task took. */
  readonly took?: boolean;
}) {
  const gt = useGT();
  const { state, startedAt, completedAt } = task;
  if (state === "yours")
    return (
      <span className="shrink-0 font-medium text-warning-foreground">
        {short ? gt("Your turn") : gt("Waiting for your answer")}
      </span>
    );
  if (state === "failed")
    return <span className="shrink-0 text-destructive-foreground">{gt("Failed")}</span>;
  if (state === "stopped")
    return <span className="shrink-0 text-muted-foreground">{gt("Stopped")}</span>;
  if (state === "queued")
    return <span className="shrink-0 text-muted-foreground">{gt("Waiting to start")}</span>;
  const live = state === "running";
  if (startedAt === null || (!live && (!took || completedAt === null))) return null;
  const format = (now: number) => {
    const minutes = Math.max(
      0,
      Math.floor(((live ? now : (completedAt ?? now)) - startedAt) / MINUTE),
    );
    if (minutes < 1) return live ? gt("Just started") : gt("Under a minute");
    const hours = Math.floor(minutes / 60);
    if (hours < 1)
      return live ? gt("{minutes}m so far", { minutes }) : gt("{minutes}m", { minutes });
    const rest = minutes % 60;
    return live
      ? gt("{hours}h {minutes}m so far", { hours, minutes: rest })
      : gt("{hours}h {minutes}m", { hours, minutes: rest });
  };
  return (
    <span
      ref={tickTextContent(format, live)}
      className="shrink-0 tabular-nums text-muted-foreground"
    />
  );
}
