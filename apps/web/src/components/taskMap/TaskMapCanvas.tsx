import { placeTaskMap, taskMapPath, type TaskMapTask } from "@ntpo/client-runtime/state/task-map";
import type { NodeId } from "@ntpo/contracts";
import { useGT } from "gt-react";
import { useState } from "react";

import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import {
  TASK_NODE_INSET,
  TASK_ROW_HEIGHT,
  layoutTaskMapLines,
  type TaskMapLine,
} from "./taskMapPaths";
import { TaskNote } from "./TaskNote";
import { TaskStateMark } from "./TaskStateMark";

const COLUMN_MIN = 168;
const COLUMN_MAX = 340;
const COLUMNS_MAX = 4;
const FULL_NOTE_MIN = 270;

/** Stable, so it runs when a task becomes the selected one and leaves later scrolling alone. */
const reveal = (element: HTMLLIElement | null) => element?.scrollIntoView({ block: "nearest" });

export function TaskMapCanvas({
  title,
  tasks,
  selected,
  onSelect,
}: {
  readonly title: string;
  readonly tasks: ReadonlyArray<TaskMapTask>;
  readonly selected: NodeId | null;
  readonly onSelect: (id: NodeId) => void;
}) {
  const gt = useGT();
  const [width, setWidth] = useState(0);
  const measure = (element: HTMLDivElement | null) => {
    if (!element) return;
    let frame = 0;
    // Measuring a frame later keeps the state update out of the observer's own delivery.
    const stop = observeResize(element, () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setWidth(element.clientWidth));
    });
    return () => {
      stop();
      cancelAnimationFrame(frame);
    };
  };
  const maxColumns = Math.min(COLUMNS_MAX, Math.max(1, Math.floor(width / COLUMN_MIN)));
  const places = placeTaskMap(tasks, maxColumns);
  const usedColumns = Math.max(1, ...[...places.values()].map((place) => place.column + 1));
  const columnWidth = Math.min(COLUMN_MAX, Math.floor(width / usedColumns));
  const { height, rowTops, lines } = layoutTaskMapLines(tasks, places, columnWidth);
  const path = taskMapPath(tasks, selected);
  const onPath = (line: TaskMapLine) =>
    path.has(line.to) && (line.from !== null || line.to === selected);
  const drawLine = (line: TaskMapLine) => (
    <g key={line.id} data-task-line={line.id} data-active={onPath(line) || undefined}>
      <path d={line.path} strokeDasharray={line.retry ? "4 4" : undefined} />
      <path d={line.head} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
  return (
    <div ref={measure} className="relative w-full" style={{ height }}>
      {width === 0 ? null : (
        <>
          <p
            className="absolute flex max-w-full items-center gap-2 text-sm"
            style={{ left: TASK_NODE_INSET, height: TASK_ROW_HEIGHT }}
          >
            <span aria-hidden className="ms-2 size-2.5 shrink-0 rounded-full bg-foreground" />
            <span className="min-w-0 truncate ps-1">{title}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{gt("This thread")}</span>
          </p>
          <ul className="contents">
            {tasks.map((task) => {
              const place = places.get(task.id);
              if (!place) return null;
              const aside = path.size > 1 && !path.has(task.id) && task.state === "done";
              return (
                <li
                  key={task.id}
                  ref={task.id === selected ? reveal : undefined}
                  className="absolute"
                  style={{
                    top: rowTops[place.row],
                    left: place.column * columnWidth + TASK_NODE_INSET,
                    maxWidth: columnWidth - TASK_NODE_INSET,
                  }}
                >
                  <button
                    type="button"
                    aria-pressed={task.id === selected}
                    onClick={() => onSelect(task.id)}
                    style={{ height: TASK_ROW_HEIGHT }}
                    className={cn(
                      "flex max-w-full cursor-pointer items-center gap-2 rounded-md px-1 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                      task.id === selected && "font-semibold",
                      aside && "opacity-60",
                    )}
                  >
                    <TaskStateMark state={task.state} />
                    <span className="min-w-0 truncate">{task.title}</span>
                    <span className="flex shrink-0 text-xs font-normal">
                      <TaskNote task={task} short={columnWidth < FULL_NOTE_MIN} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {/* After the tasks, so a selected one does not cover the arrow that ends on it. */}
          <svg aria-hidden className="pointer-events-none absolute inset-0 size-full" fill="none">
            {/* One opacity for the whole group, so shared stretches do not add up to a darker line. */}
            <g strokeWidth={1.5} className="stroke-muted-foreground opacity-45">
              {lines.filter((line) => !onPath(line)).map(drawLine)}
            </g>
            <g strokeWidth={1.5} className="stroke-info">
              {lines.filter(onPath).map(drawLine)}
            </g>
          </svg>
        </>
      )}
    </div>
  );
}
