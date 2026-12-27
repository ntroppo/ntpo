import type { ScopedThreadRef } from "@ntpo/contracts";
import { useRef, useState } from "react";

import { useResearchLocale } from "~/research/i18n";
import { cn } from "~/lib/utils";

import { FleetTopologyEdges, type FleetTopologyEdge } from "./FleetTopologyEdges";
import {
  FleetHubNode,
  FleetServerNode,
  FleetWorkNode,
  HUB_PORT,
  PhaseDot,
  lanePort,
  serverInPort,
  serverOutPort,
  workPort,
} from "./FleetTopologyNodes";
import { FleetTopologySelection } from "./FleetTopologySelection";
import {
  fleetServerItems,
  fleetWorkPhaseLabel,
  type FleetTopologyServer,
  type FleetTopologyWorkItem,
} from "./fleetTopologyModel";

/** A server, or one piece of its work. */
interface Target {
  readonly serverId: string;
  readonly itemId: string | null;
}

const covers = (target: Target, server: FleetTopologyServer, item: FleetTopologyWorkItem) =>
  target.serverId === server.id && (target.itemId === null || target.itemId === item.id);

/** Hub to server, then server or GPU lane to each piece of work. */
function topologyEdges(
  servers: ReadonlyArray<FleetTopologyServer>,
  highlighted: ReadonlyArray<Target>,
): ReadonlyArray<FleetTopologyEdge> {
  return servers.flatMap((server) => {
    const dashed = server.connectionState === "unknown" || server.connectionState === "offline";
    const work = (from: string, item: FleetTopologyWorkItem): FleetTopologyEdge => {
      const to = workPort(server, item);
      return {
        id: `${from}>${to}`,
        from,
        to,
        active: highlighted.some((target) => covers(target, server, item)),
        dashed,
      };
    };
    const entry = serverInPort(server);
    return [
      {
        id: `${HUB_PORT}>${entry}`,
        from: HUB_PORT,
        to: entry,
        active: highlighted.some((target) => target.serverId === server.id),
        dashed,
      },
      ...server.gpuLanes.flatMap((lane) => lane.items.map((item) => work(lanePort(lane.id), item))),
      ...server.workItems.map((item) => work(serverOutPort(server), item)),
    ];
  });
}

const LEGEND = ["experiment", "iterating", "waiting", "reporting"] as const;

function TopologyLegend({ ko }: { readonly ko: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border px-4 py-2.5 text-meta text-muted-foreground">
      {LEGEND.map((phase) => (
        <span key={phase} className="inline-flex items-center gap-1.5">
          <PhaseDot phase={phase} />
          {fleetWorkPhaseLabel(phase, ko)}
        </span>
      ))}
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden className="size-1.5 rounded-full bg-muted-foreground/40" />
        {ko ? "대기" : "Idle"}
      </span>
      <span className="@3xl/topology:ml-auto">
        {ko
          ? "서버를 눌러 대화·터미널을 열 수 있어요"
          : "Select a server to open a chat or terminal"}
      </span>
    </div>
  );
}

/** This device, its servers, and the work on each, joined by lines that follow the layout. */
export function FleetLiveTopology({
  servers,
  selectedMachineId,
  onSelectMachine,
  loading = false,
  onOpenThread,
  onOpenStudy,
}: {
  readonly servers: ReadonlyArray<FleetTopologyServer>;
  readonly selectedMachineId: string | null;
  /** Null clears the selection. */
  readonly onSelectMachine: (machineId: string | null) => void;
  readonly loading?: boolean;
  readonly onOpenThread?: ((ref: ScopedThreadRef) => void) | undefined;
  readonly onOpenStudy?: ((studyId: string) => void) | undefined;
}) {
  const ko = useResearchLocale() === "ko";
  const canvasRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<Target | null>(null);
  const [pickedWork, setPickedWork] = useState<Target | null>(null);

  const selectedServer = servers.find((server) => server.id === selectedMachineId);
  // The machine is the page's selection, so picked work counts only while its server is selected.
  const selectedItem =
    selectedServer && pickedWork?.serverId === selectedServer.id
      ? fleetServerItems(selectedServer).find((item) => item.id === pickedWork.itemId)
      : undefined;
  const highlighted: Target[] = hovered ? [hovered] : [];
  if (selectedServer)
    highlighted.push({ serverId: selectedServer.id, itemId: selectedItem?.id ?? null });

  const local = servers.find((server) => server.isLocal);
  // The hub already stands for this device, which joins the servers only once it has work.
  const listed = servers.filter((server) => !server.isLocal || !server.isIdle);
  const connected = servers.filter(
    (server) => !server.isLocal && server.connectionState === "connected",
  ).length;

  const select = (server: FleetTopologyServer, item: FleetTopologyWorkItem | null) => {
    const again =
      server.id === selectedServer?.id && (item?.id ?? null) === (selectedItem?.id ?? null);
    setPickedWork(again || !item ? null : { serverId: server.id, itemId: item.id });
    onSelectMachine(again ? null : server.id);
  };
  const clear = () => {
    setPickedWork(null);
    onSelectMachine(null);
  };
  const hover = (target: Target) => (inside: boolean) => setHovered(inside ? target : null);

  return (
    <section
      aria-label={ko ? "장비 구성도" : "Fleet graph"}
      className="@container/topology overflow-hidden rounded-xl border border-border bg-card/40"
      onKeyDown={(event) => {
        if (event.key === "Escape" && selectedServer) clear();
      }}
    >
      <div
        ref={canvasRef}
        className="relative flex flex-col gap-4 p-4 @3xl/topology:flex-row @3xl/topology:items-center @3xl/topology:gap-14 @3xl/topology:p-6"
      >
        <FleetTopologyEdges canvasRef={canvasRef} edges={topologyEdges(listed, highlighted)} />
        <FleetHubNode
          local={local}
          connected={connected}
          ko={ko}
          selected={selectedServer?.isLocal === true && !selectedItem}
          active={highlighted.length > 0}
          onSelect={() => {
            if (local) select(local, null);
          }}
          onHover={(inside) =>
            setHovered(inside && local ? { serverId: local.id, itemId: null } : null)
          }
        />
        {listed.length === 0 ? (
          <p role="status" className="text-sm text-muted-foreground">
            {loading
              ? ko
                ? "서버를 확인하고 있어요."
                : "Checking servers."
              : ko
                ? "표시할 서버가 없어요. 연결 설정에서 서버를 추가해 주세요."
                : "No servers to show. Add one in connection settings."}
          </p>
        ) : (
          <ul
            aria-label={ko ? "서버" : "Servers"}
            className="flex min-w-0 flex-1 flex-col gap-3 @3xl/topology:gap-2"
          >
            {listed.map((server) => {
              const items = fleetServerItems(server);
              const active = highlighted.some((target) => target.serverId === server.id);
              const activeItems = new Set(
                items
                  .filter((item) => highlighted.some((target) => covers(target, server, item)))
                  .map((item) => item.id),
              );
              return (
                <li
                  key={server.id}
                  className={cn(
                    "flex min-w-0 flex-col gap-1 @3xl/topology:flex-row @3xl/topology:items-center @3xl/topology:gap-14",
                    !server.isIdle && "@3xl/topology:py-1",
                  )}
                >
                  <FleetServerNode
                    server={server}
                    activeLaneIds={
                      new Set(
                        server.gpuLanes
                          .filter((lane) => lane.items.some((item) => activeItems.has(item.id)))
                          .map((lane) => lane.id),
                      )
                    }
                    ko={ko}
                    selected={server.id === selectedServer?.id && !selectedItem}
                    active={active}
                    onSelect={() => select(server, null)}
                    onHover={hover({ serverId: server.id, itemId: null })}
                  />
                  {items.length > 0 ? (
                    <ul
                      aria-label={ko ? `${server.label} 작업` : `Work on ${server.label}`}
                      className="ml-4 flex min-w-0 flex-1 flex-col border-l border-border pl-2 @3xl/topology:max-w-md @3xl/topology:ml-0 @3xl/topology:border-l-0 @3xl/topology:pl-0"
                    >
                      {items.map((item) => (
                        <FleetWorkNode
                          key={item.id}
                          server={server}
                          item={item}
                          laneLabel={
                            server.gpuLanes.find((lane) => lane.items.includes(item))?.gpuLabel
                          }
                          ko={ko}
                          selected={selectedItem?.id === item.id && server === selectedServer}
                          active={activeItems.has(item.id)}
                          onSelect={() => select(server, item)}
                          onHover={hover({ serverId: server.id, itemId: item.id })}
                        />
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <TopologyLegend ko={ko} />
      {selectedServer ? (
        <FleetTopologySelection
          key={selectedServer.id}
          server={selectedServer}
          item={selectedItem}
          ko={ko}
          onClear={clear}
          onOpenThread={onOpenThread}
          onOpenStudy={onOpenStudy}
        />
      ) : null}
    </section>
  );
}
