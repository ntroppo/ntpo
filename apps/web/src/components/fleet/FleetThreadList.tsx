import type { FleetThread } from "@ntpo/client-runtime/state/fleet";
import { Link } from "@tanstack/react-router";

import { cn } from "../../lib/utils";
import { buildThreadRouteParams } from "../../threadRoutes";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { useThreadContextDragHandle } from "../sidebar/useThreadContextDrag";
import { FleetSubagents } from "./FleetSubagents";

export const STATE_LABEL: Record<FleetThread["state"], string> = {
  running: "Running",
  attention: "Needs you",
  reported: "Reported",
};

const STATE_KO: typeof STATE_LABEL = {
  running: "실행 중",
  attention: "확인 필요",
  reported: "보고됨",
};

const STATE_DOT: Record<FleetThread["state"], string> = {
  running: "bg-info",
  attention: "bg-warning",
  reported: "border border-muted-foreground bg-transparent",
};

/** One machine's threads, in the order buildFleet gives: oldest first, so rows hold still. */
export function FleetThreadList({
  threads,
  korean = false,
}: {
  readonly threads: ReadonlyArray<FleetThread>;
  readonly korean?: boolean;
}) {
  return (
    <ul className="flex flex-col">
      {threads.map((thread) => (
        <li key={thread.key}>
          <FleetThreadRow thread={thread} korean={korean} />
        </li>
      ))}
    </ul>
  );
}

function FleetThreadRow({
  thread,
  korean,
}: {
  readonly thread: FleetThread;
  readonly korean: boolean;
}) {
  const dragHandle = useThreadContextDragHandle({
    threadKey: thread.key,
    title: thread.title,
    disabled: thread.ref === null,
    refs: thread.ref === null ? [] : [thread.ref],
    unrestricted: true,
  });
  const titleClass = "min-w-0 truncate";
  return (
    // The link stretches over the row so the subagent chip can be its own button beside the title.
    <div
      className={cn(
        "relative flex items-center gap-2 rounded-md px-2 py-1.5 text-sm",
        thread.ref !== null && "hover:bg-accent",
      )}
    >
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", STATE_DOT[thread.state])} />
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        {thread.ref === null ? (
          <span className={titleClass}>{thread.title}</span>
        ) : (
          <Link
            {...dragHandle}
            draggable={false}
            to="/$environmentId/$threadId"
            params={buildThreadRouteParams(thread.ref)}
            className={cn(
              titleClass,
              "outline-hidden after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset",
            )}
          >
            {thread.title}
          </Link>
        )}
        <FleetSubagents subagents={thread.subagents} />
      </span>
      <span className="flex max-w-[35%] items-center gap-1.5 truncate text-xs text-muted-foreground">
        {thread.agentDriver ? (
          <ProviderInstanceIcon
            driverKind={thread.agentDriver}
            displayName={thread.agentLabel}
            iconClassName="size-3.5"
            focusable
          />
        ) : null}
        {thread.ref === null && thread.reportedBy !== null
          ? korean
            ? thread.reportedBy + "에서 마지막 보고"
            : "Last reported by " + thread.reportedBy
          : thread.agentLabel}
      </span>
      <span className="w-20 shrink-0 text-right text-xs text-muted-foreground">
        {(korean ? STATE_KO : STATE_LABEL)[thread.state]}
      </span>
    </div>
  );
}
