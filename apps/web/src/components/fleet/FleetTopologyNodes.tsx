import { cn } from "~/lib/utils";

import { ProviderLogo } from "../chat/ProviderLogo";
import { providerLogoStyle } from "../chat/providerLogos";
import { BotIcon, CpuIcon, LaptopIcon } from "../solar";
import {
  fleetActivePhases,
  fleetWorkPhaseLabel,
  type FleetTopologyServer,
  type FleetTopologyWorkItem,
  type FleetWorkPhase,
} from "./fleetTopologyModel";

export const PHASE_DOT: Record<FleetWorkPhase, string> = {
  experiment: "bg-experiment",
  iterating: "bg-foreground/75",
  waiting: "bg-warning",
  reporting: "border border-foreground",
};

const FOCUS =
  "outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
const PORT = "absolute top-1/2 hidden size-1.5 -translate-y-1/2 rounded-full @3xl/topology:block";
const PORT_LEFT = "left-0 -translate-x-1/2";
const PORT_RIGHT = "right-0 translate-x-1/2";

export const HUB_PORT = "hub";
export const serverInPort = (server: FleetTopologyServer) => `in:${server.id}`;
export const serverOutPort = (server: FleetTopologyServer) => `out:${server.id}`;
export const lanePort = (laneId: string) => `lane:${laneId}`;
/** Work ids are unique within a server only. */
export const workPort = (server: FleetTopologyServer, item: FleetTopologyWorkItem) =>
  `work:${server.id}\n${item.id}`;

function Port({
  id,
  side,
  active,
  quiet = false,
}: {
  readonly id: string;
  readonly side: "left" | "right";
  readonly active: boolean;
  /** Ends the line without a dot, where the node's own status dot follows. */
  readonly quiet?: boolean;
}) {
  return (
    <span
      aria-hidden
      data-port={id}
      className={cn(
        PORT,
        side === "left" ? PORT_LEFT : PORT_RIGHT,
        quiet ? "bg-transparent" : active ? "bg-info" : "bg-muted-foreground",
      )}
    />
  );
}

export function PhaseDot({ phase }: { readonly phase: FleetWorkPhase }) {
  return <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", PHASE_DOT[phase])} />;
}

/** Null for a connected server, whose work or idle label says enough. */
function connectionNote(server: FleetTopologyServer, ko: boolean): string | null {
  switch (server.connectionState) {
    case "connected":
      return null;
    case "connecting":
      return ko ? "연결 중" : "Connecting";
    case "offline":
      return ko ? "오프라인" : "Offline";
    case "unknown":
      return ko ? "연결 확인" : "Check connection";
  }
}

const connectionDot = (server: FleetTopologyServer) => {
  if (server.connectionState === "unknown") return "border border-muted-foreground";
  if (server.connectionState === "offline") return "bg-destructive/60";
  if (server.connectionState === "connecting") return "bg-warning";
  return server.isIdle ? "bg-muted-foreground/40" : "bg-success";
};

export function serverStateText(server: FleetTopologyServer, ko: boolean): string | null {
  return connectionNote(server, ko) ?? (server.isIdle ? (ko ? "대기" : "Idle") : null);
}

interface NodeProps {
  readonly ko: boolean;
  readonly selected: boolean;
  /** On the highlighted path. */
  readonly active: boolean;
  readonly onSelect: () => void;
  readonly onHover: (hovered: boolean) => void;
}

export function FleetHubNode({
  local,
  connected,
  ko,
  selected,
  active,
  onSelect,
  onHover,
}: NodeProps & {
  readonly local: FleetTopologyServer | undefined;
  readonly connected: number;
}) {
  const own = ko ? "이 기기" : "This device";
  return (
    <div
      data-topology-node
      className="relative w-full shrink-0 @3xl/topology:w-44"
      onPointerEnter={() => onHover(true)}
      onPointerLeave={() => onHover(false)}
    >
      <button
        type="button"
        disabled={!local}
        aria-pressed={selected}
        onClick={onSelect}
        className={cn(
          "flex w-full flex-col gap-1 rounded-lg border bg-background px-3 py-2.5 text-left",
          selected ? "border-info" : "border-border enabled:hover:border-input",
          FOCUS,
        )}
      >
        <span className="flex w-full items-center gap-2">
          <LaptopIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate text-sm font-medium">{local?.label ?? own}</span>
          <span aria-hidden className="ml-auto size-1.5 shrink-0 rounded-full bg-success" />
        </span>
        <span className="flex w-full flex-wrap gap-x-2 text-meta text-muted-foreground tabular-nums">
          {local && local.label !== own ? <span>{own}</span> : null}
          <span>{ko ? `연결 ${connected}대` : `${connected} connected`}</span>
        </span>
      </button>
      <Port id={HUB_PORT} side="right" active={active} />
    </div>
  );
}

export function FleetServerNode({
  server,
  activeLaneIds,
  ko,
  selected,
  active,
  onSelect,
  onHover,
}: NodeProps & {
  readonly server: FleetTopologyServer;
  readonly activeLaneIds: ReadonlySet<string>;
}) {
  const state = serverStateText(server, ko);
  return (
    <div
      data-topology-node
      data-topology-server={server.id}
      className={cn(
        "relative w-full shrink-0 rounded-lg border @3xl/topology:w-72",
        server.isIdle ? "border-transparent" : "bg-background",
        selected ? "border-info" : !server.isIdle && "border-border",
      )}
      onPointerEnter={() => onHover(true)}
      onPointerLeave={() => onHover(false)}
    >
      <div className="relative">
        <button
          type="button"
          aria-pressed={selected}
          onClick={onSelect}
          className={cn(
            "flex w-full flex-col gap-1 rounded-lg px-3 text-left hover:bg-accent/50",
            server.isIdle ? "py-1.5" : "py-2.5",
            FOCUS,
          )}
        >
          <span className="flex w-full items-center gap-2">
            <span
              aria-hidden
              className={cn("size-1.5 shrink-0 rounded-full", connectionDot(server))}
            />
            <span
              className={cn(
                "min-w-0 flex-1 truncate text-sm",
                server.isIdle ? "text-muted-foreground" : "font-medium text-foreground",
              )}
            >
              {server.label}
            </span>
            {state ? (
              <span className="shrink-0 text-meta text-muted-foreground">{state}</span>
            ) : null}
          </span>
          {server.isIdle ? null : (
            <span className="flex w-full flex-wrap gap-x-3 pl-3.5 text-meta text-muted-foreground tabular-nums">
              {fleetActivePhases(server.phaseCounts).map(({ phase, count }) => (
                <span key={phase} className="inline-flex items-center gap-1.5">
                  <PhaseDot phase={phase} />
                  {fleetWorkPhaseLabel(phase, ko)} {count}
                </span>
              ))}
            </span>
          )}
        </button>
        <Port id={serverInPort(server)} side="left" active={active} quiet={server.isIdle} />
        {server.workItems.length > 0 ? (
          <Port id={serverOutPort(server)} side="right" active={active} />
        ) : null}
      </div>
      {server.gpuLanes.length > 0 ? (
        <ul aria-label={ko ? "GPU 사용" : "GPU use"} className="border-t border-border py-1">
          {server.gpuLanes.map((lane) => (
            <li
              key={lane.id}
              data-gpu-lane={lane.gpuLabel}
              className="relative flex h-7 items-center gap-2 pr-3 pl-6.5 text-meta tabular-nums"
            >
              <span className="text-foreground">{lane.gpuLabel}</span>
              <Port id={lanePort(lane.id)} side="right" active={activeLaneIds.has(lane.id)} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Tmux names the program, threads name the driver. */
const DRIVER_OF: Readonly<Record<string, string>> = { claude: "claudeAgent", agy: "antigravity" };

/** The logo's driver for an agent program or thread provider, or null for one without a logo. */
export function logoDriver(provider: string): string | null {
  const driver = DRIVER_OF[provider] ?? provider;
  return providerLogoStyle(driver) ? driver : null;
}

function WorkGlyph({ item }: { readonly item: FleetTopologyWorkItem }) {
  const driver = logoDriver(item.provider ?? "");
  if (driver !== null) return <ProviderLogo driver={driver} className="size-4" />;
  const Icon = item.kind === "agent" ? BotIcon : CpuIcon;
  return <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />;
}

export function FleetPhasePill({
  phase,
  ko,
}: {
  readonly phase: FleetWorkPhase;
  readonly ko: boolean;
}) {
  return (
    <span
      data-phase={phase}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-muted px-2 py-0.5 text-meta"
    >
      <PhaseDot phase={phase} />
      <span className={phase === "experiment" ? "text-info-foreground" : "text-foreground"}>
        {fleetWorkPhaseLabel(phase, ko)}
      </span>
    </span>
  );
}

/** Work in no research phase: a failure in muted rose, anything quieter as plain text. */
export function FleetStatusText({
  label,
  failed = false,
}: {
  readonly label: string;
  readonly failed?: boolean;
}) {
  if (!failed) return <span className="shrink-0 text-meta text-muted-foreground">{label}</span>;
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-destructive/10 px-2 py-0.5 text-meta text-destructive-foreground">
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-destructive" />
      {label}
    </span>
  );
}

export function FleetWorkNode({
  server,
  item,
  laneLabel,
  ko,
  selected,
  active,
  onSelect,
  onHover,
}: NodeProps & {
  readonly server: FleetTopologyServer;
  readonly item: FleetTopologyWorkItem;
  /** A line shows the GPU in the wide layout; the stacked one and screen readers need its name. */
  readonly laneLabel: string | undefined;
}) {
  return (
    <li
      data-topology-node
      data-topology-work={item.id}
      className="relative"
      onPointerEnter={() => onHover(true)}
      onPointerLeave={() => onHover(false)}
    >
      <button
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
        className={cn(
          "flex h-9 w-full items-center gap-2 rounded-md px-3 text-left hover:bg-accent/50",
          selected && "bg-accent",
          FOCUS,
        )}
      >
        <WorkGlyph item={item} />
        <span className="min-w-0 flex-1 truncate text-sm text-foreground">{item.title}</span>
        {laneLabel ? (
          <span className="shrink-0 text-meta text-muted-foreground tabular-nums @3xl/topology:sr-only">
            {laneLabel}
          </span>
        ) : null}
        <FleetPhasePill phase={item.phase} ko={ko} />
      </button>
      <Port id={workPort(server, item)} side="left" active={active} />
    </li>
  );
}
