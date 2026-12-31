import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@ntpo/client-runtime/environment";
import {
  deriveTaskMap,
  mergeTaskRecords,
  recentTaskMapTasks,
  taskMapPath,
} from "@ntpo/client-runtime/state/task-map";
import type { NodeId, OrchestrationV2Subagent, ScopedThreadRef } from "@ntpo/contracts";
import { useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { useState } from "react";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useThreadContextHosts } from "~/lib/useThreadContextHosts";
import { decisionInbox } from "~/state/decisionInbox";
import { useQuietThreadProjection, useThreadShells } from "~/state/entities";
import { orchestrationEnvironment } from "~/state/orchestration";
import { useEnvironmentQuery } from "~/state/query";
import { buildThreadRouteParams } from "~/threadRoutes";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { TaskDetail } from "./TaskDetail";
import { TaskList } from "./TaskList";
import { TaskMapCanvas } from "./TaskMapCanvas";

const MAP_LIMIT = 60;
const TaskView = Schema.Literals(["list", "map"]);

/** The right panel's task tab: what this thread handed out, in order, and what waits on you. */
export function TaskMapPanel({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const navigate = useNavigate();
  const [view, setView] = useLocalStorage("ntpo:task-map-view:v1", "map", TaskView);
  const [onlyYours, setOnlyYours] = useState(false);
  // undefined follows the first question; null is a selection the person cleared.
  const [picked, setPicked] = useState<NodeId | null | undefined>(undefined);
  const projection = useQuietThreadProjection(threadRef)?.projection ?? null;
  const earlier = useEnvironmentQuery(
    orchestrationEnvironment.threadTasks({
      environmentId: threadRef.environmentId,
      input: { threadId: threadRef.threadId },
    }),
  );
  const hosts = useThreadContextHosts(threadRef.environmentId);
  const shells = useThreadShells();
  const waitingItems = useAtomValue(decisionInbox.itemsAtom).items;

  const childRef = (record: OrchestrationV2Subagent): ScopedThreadRef | null => {
    if (record.childThreadId !== null)
      return scopeThreadRef(threadRef.environmentId, record.childThreadId);
    const environmentId = record.remote ? hosts.resolve(record.remote.host) : undefined;
    return environmentId && record.remote?.threadId
      ? scopeThreadRef(environmentId, record.remote.threadId)
      : null;
  };
  const shellByKey = new Map(
    shells.map((shell) => [scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id)), shell]),
  );
  const childShell = (record: OrchestrationV2Subagent) => {
    const ref = childRef(record);
    return ref ? shellByKey.get(scopedThreadKey(ref)) : undefined;
  };
  const itemsOf = (record: OrchestrationV2Subagent) => {
    const ref = childRef(record);
    return ref
      ? waitingItems.filter(
          (item) =>
            item.ref.threadId === ref.threadId && item.ref.environmentId === ref.environmentId,
        )
      : [];
  };
  if (projection === null) return null;

  const tasks = deriveTaskMap({
    subagents: mergeTaskRecords(earlier.data?.subagents ?? [], projection.subagents),
    child: (record) => childShell(record)?.source,
    asksPerson: (record) => {
      // The inbox knows who is asked first; until it has the request, the thread's own flag counts.
      const items = itemsOf(record);
      if (items.length > 0) return items.some((item) => item.routing.routedTo === "person");
      const shell = childShell(record);
      return shell !== undefined && (shell.hasPendingApprovals || shell.hasPendingUserInput);
    },
  });
  if (tasks.length === 0 && earlier.isPending) return null;
  const unread = earlier.error ? (
    <p role="alert" className="text-xs text-destructive-foreground">
      {gt("Earlier tasks could not be loaded.")}
    </p>
  ) : null;
  if (tasks.length === 0)
    return (
      <div className="p-6">
        {unread ?? (
          <p className="text-sm text-muted-foreground">
            {gt("When the agent hands work to other agents, you see it here as a map.")}
          </p>
        )}
      </div>
    );

  const count = (state: string) => tasks.filter((task) => task.state === state).length;
  const yours = tasks.filter((task) => task.state === "yours");
  const running = count("running");
  const failed = count("failed");
  const filtered = onlyYours && yours.length > 0;
  const selectedId = picked === undefined ? (yours[0]?.id ?? null) : picked;
  const selected = tasks.find((task) => task.id === selectedId);
  const towardYours = new Set(yours.flatMap(({ id }) => [...taskMapPath(tasks, id)]));
  const mapped = filtered
    ? tasks.filter((task) => towardYours.has(task.id))
    : recentTaskMapTasks(tasks, MAP_LIMIT);
  const select = (id: NodeId) => setPicked(id === selectedId ? null : id);
  const openRef = selected ? childRef(selected.record) : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1.5">
        <ToggleGroup
          aria-label={gt("View")}
          value={[view]}
          onValueChange={([next]) => {
            if (next === "list" || next === "map") setView(next);
          }}
        >
          <ToggleGroupItem value="list">
            {gt("List", { $context: "view toggle, next to Map" })}
          </ToggleGroupItem>
          <ToggleGroupItem value="map">{gt("Map")}</ToggleGroupItem>
        </ToggleGroup>
        {yours.length > 0 ? (
          <ToggleGroup
            variant="default"
            size="segmented"
            aria-label={gt("Filter")}
            value={[filtered ? "yours" : "all"]}
            onValueChange={([next]) => {
              if (next) setOnlyYours(next === "yours");
            }}
          >
            <ToggleGroupItem value="all">
              {gt("All {count}", { count: tasks.length })}
            </ToggleGroupItem>
            <ToggleGroupItem value="yours">
              <span className="text-warning-foreground">
                {gt("Your turn {count}", { count: yours.length })}
              </span>
            </ToggleGroupItem>
          </ToggleGroup>
        ) : null}
        <p className="ms-auto text-xs text-muted-foreground tabular-nums">
          {[
            running > 0 ? gt("{count} running", { count: running }) : null,
            failed > 0 ? gt("{count} failed", { count: failed }) : null,
          ]
            .filter((part) => part !== null)
            .join(" · ")}
        </p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {unread ? <div className="pb-3">{unread}</div> : null}
        {view === "map" ? (
          <>
            <TaskMapCanvas
              title={projection.thread.title}
              tasks={mapped}
              selected={selectedId}
              onSelect={select}
            />
            {!filtered && mapped.length < tasks.length ? (
              <p className="pt-4 text-xs text-muted-foreground">
                {gt("{count} earlier finished tasks are in the list.", {
                  count: tasks.length - mapped.length,
                })}
              </p>
            ) : null}
          </>
        ) : (
          <TaskList tasks={filtered ? yours : tasks} selected={selectedId} onSelect={select} />
        )}
      </div>
      {selected ? (
        <TaskDetail
          key={selected.id}
          task={selected}
          before={tasks.filter((task) => selected.before.includes(task.id))}
          waiting={
            selected.state === "yours"
              ? itemsOf(selected.record).find((item) => item.routing.routedTo === "person")
              : undefined
          }
          onOpen={
            openRef
              ? () =>
                  void navigate({
                    to: "/$environmentId/$threadId",
                    params: buildThreadRouteParams(openRef),
                  })
              : undefined
          }
          onSelect={setPicked}
        />
      ) : null}
    </div>
  );
}
