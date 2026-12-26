import type { FleetThread } from "@ntpo/client-runtime/state/fleet";

import { FleetThreadList } from "./FleetThreadList";
import { PhaseDot } from "./FleetTopologyNodes";
import {
  fleetPhaseSummary,
  fleetServerItems,
  fleetWorkPhaseLabel,
  type FleetTopologyServer,
} from "./fleetTopologyModel";

function emptyText(server: FleetTopologyServer, ko: boolean): string {
  if (server.connectionState !== "connected")
    return ko
      ? "연결을 확인하지 못해 진행 중인 작업을 알 수 없어요."
      : "The connection is not confirmed, so its work is unknown.";
  if (server.isLocal)
    return ko ? "이 기기에서 진행 중인 작업이 없어요." : "Nothing running on this device.";
  return ko ? "이 서버에서 진행 중인 작업이 없어요." : "Nothing running on this server.";
}

/** One server's ntpo threads, then its study runs and SSH tasks. */
export function FleetServerWork({
  server,
  threads,
  subtitle = null,
  panesListed = false,
  ko,
}: {
  readonly server: FleetTopologyServer;
  readonly threads: ReadonlyArray<FleetThread>;
  readonly subtitle?: string | null;
  /** The tmux list is shown beside this one, so its panes are left out. */
  readonly panesListed?: boolean;
  readonly ko: boolean;
}) {
  const tasks = fleetServerItems(server).filter(
    (item) => !item.id.startsWith("thread:") && !(panesListed && item.paneKey !== undefined),
  );
  if (panesListed && tasks.length === 0 && threads.length === 0) return null;
  return (
    <section aria-label={server.label} className="flex flex-col gap-1">
      <header className="flex flex-wrap items-baseline gap-x-2">
        <h3 className="min-w-0 truncate text-sm font-medium">{server.label}</h3>
        {subtitle !== null ? (
          <span className="text-xs text-muted-foreground">{subtitle}</span>
        ) : null}
        <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
          {fleetPhaseSummary(server.phaseCounts, ko)}
        </span>
      </header>
      {threads.length > 0 ? <FleetThreadList korean={ko} threads={threads} /> : null}
      {tasks.length > 0 ? (
        <ul className="flex flex-col">
          {tasks.map((item) => (
            <li key={item.id} className="flex items-center gap-2 px-2 py-1.5 text-sm">
              <PhaseDot phase={item.phase} />
              <span className="min-w-0 truncate">{item.title}</span>
              {item.detail ? (
                <span className="min-w-0 truncate text-xs text-muted-foreground">
                  {item.detail}
                </span>
              ) : null}
              <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                {fleetWorkPhaseLabel(item.phase, ko)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {tasks.length === 0 && threads.length === 0 ? (
        <p className="text-sm text-muted-foreground">{emptyText(server, ko)}</p>
      ) : null}
    </section>
  );
}
