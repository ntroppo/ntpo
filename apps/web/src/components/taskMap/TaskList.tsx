import type { TaskMapState, TaskMapTask } from "@ntpo/client-runtime/state/task-map";
import type { NodeId } from "@ntpo/contracts";
import { useGT } from "gt-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { TaskNote } from "./TaskNote";
import { TaskStateMark } from "./TaskStateMark";

const PAGE = 30;
const OPEN: ReadonlySet<TaskMapState> = new Set(["running", "queued"]);

export function TaskList({
  tasks,
  selected,
  onSelect,
}: {
  readonly tasks: ReadonlyArray<TaskMapTask>;
  readonly selected: NodeId | null;
  readonly onSelect: (id: NodeId) => void;
}) {
  const gt = useGT();
  const [shown, setShown] = useState(PAGE);
  const newest = tasks.toReversed();
  const finished = newest.filter((task) => task.state !== "yours" && !OPEN.has(task.state));
  const groups = [
    { label: gt("Your turn"), tasks: newest.filter((task) => task.state === "yours") },
    { label: gt("In progress"), tasks: newest.filter((task) => OPEN.has(task.state)) },
    { label: gt("Finished"), tasks: finished.slice(0, shown) },
  ].filter((group) => group.tasks.length > 0);
  return (
    <div className="flex flex-col gap-4">
      {groups.map((group) => (
        <section key={group.label} aria-label={group.label}>
          <h3 className="px-2 pb-1 text-xs text-muted-foreground">{group.label}</h3>
          <ul>
            {group.tasks.map((task) => (
              <li key={task.id}>
                <button
                  type="button"
                  aria-pressed={task.id === selected}
                  onClick={() => onSelect(task.id)}
                  className={cn(
                    "flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-md px-2 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    task.id === selected && "bg-accent",
                  )}
                >
                  <TaskStateMark state={task.state} />
                  <ProviderInstanceIcon
                    driverKind={task.record.driver}
                    displayName={task.record.driver}
                    size="compact"
                    iconClassName="size-4"
                  />
                  <span className="min-w-0 flex-1 truncate">{task.title}</span>
                  <span className="flex shrink-0 text-xs">
                    <TaskNote task={task} took />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {finished.length > shown ? (
        <div>
          <Button variant="ghost-muted" size="sm" onClick={() => setShown(shown + PAGE)}>
            {gt("Show {count} more", { count: Math.min(PAGE, finished.length - shown) })}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
