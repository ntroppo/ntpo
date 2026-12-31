import type { TaskMapState } from "@ntpo/client-runtime/state/task-map";

import { cn } from "~/lib/utils";

const TONE: Record<TaskMapState, string> = {
  yours: "text-warning",
  running: "text-info",
  queued: "text-muted-foreground",
  done: "text-success",
  failed: "text-destructive",
  stopped: "text-muted-foreground",
};

const GLYPH: Partial<Record<TaskMapState, string>> = {
  done: "M5.8 9.2 8 11.4 12.3 6.9",
  failed: "M6.6 6.6 11.4 11.4 M11.4 6.6 6.6 11.4",
  stopped: "M6 9 H12",
};

/** A task's state at a glance; the text beside it names the state for screen readers. */
export function TaskStateMark({
  state,
  className = "size-4.5",
}: {
  readonly state: TaskMapState;
  readonly className?: string;
}) {
  const glyph = GLYPH[state];
  return (
    <svg
      aria-hidden
      viewBox="0 0 18 18"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      data-task-state={state}
      className={cn("shrink-0", TONE[state], className)}
    >
      {state === "yours" ? (
        <>
          <circle cx={9} cy={9} r={8} fill="currentColor" stroke="none" />
          <path d="M9 5 V9.6 M9 12.7 V12.8" className="stroke-background" strokeWidth={1.8} />
        </>
      ) : (
        <circle
          cx={9}
          cy={9}
          r={7.25}
          className={state === "running" ? "stroke-muted-foreground/35" : undefined}
          strokeDasharray={state === "queued" ? "2.5 3.2" : undefined}
        />
      )}
      {state === "running" ? <path d="M9 1.75 A7.25 7.25 0 0 1 16.25 9" /> : null}
      {glyph ? <path d={glyph} /> : null}
    </svg>
  );
}
