import { isConfigHost } from "./configuredGraph";
import { useGT } from "gt-react";
import type { FleetMachine, FleetSnapshot, FleetThread } from "@ntpo/client-runtime/state/fleet";
import {
  NO_FLEET_HEAT,
  type FleetHeatTier,
  formatFleetHeatSummary,
  type FleetMachineHeat,
} from "@ntpo/client-runtime/state/fleet-heat";
import {
  memo,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

import { useMediaQuery } from "../../hooks/useMediaQuery";
import { observeResize } from "../../lib/observeResize";
import { cn } from "../../lib/utils";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { NtpoWordmark } from "../NtpoWordmark";
import { renderProviderGlyph } from "../chat/ProviderInstanceIcon";
import {
  fleetMachineSubtitle,
  fleetMachineWork,
} from "@ntpo/client-runtime/state/fleet-machine-description";
import {
  fleetConnectionVisual,
  isFleetConnectionReachable,
  UNKNOWN_FLEET_CONNECTION,
  type FleetConnection,
} from "./fleetConnection";
import { FleetConnectionGlyph } from "./FleetConnectionGlyph";
import { AGENT_TONE, ArchSummary, GraphGuide, LABEL_HALO, truncate } from "./FleetGraphGuide";
import { providerInstanceInitials } from "@ntpo/client-runtime/state/provider-instance-display";
import {
  rubberBand,
  stepSpring,
  ZERO_VECTOR,
  type FleetSpring,
  type FleetVector,
} from "./fleetDrag";
import {
  fleetGraphLayout,
  orbitEdge,
  type FleetLayout,
  type FleetLayoutAgent,
  type FleetLayoutMachine,
  type FleetPoint,
} from "@ntpo/client-runtime/state/fleet-layout";

const MAX_PARTICLES = 24;
const PARTICLE_SECONDS = 3.6;

const PULL_REACH = 110;

const AGENT_FOLLOW = 0.7;

const CLICK_SLOP = 4;
const MACHINE_RADIUS = 21;
const DISC_RADIUS = 17;
const AGENT_RADIUS = 11;
const RING_LENGTH = 2 * Math.PI * MACHINE_RADIUS;
const PLACEHOLDER_HEIGHT = 360;

const STATUS_OFFSET = Math.round(DISC_RADIUS * Math.SQRT1_2);

type HeatedTier = Exclude<FleetHeatTier, "normal">;

const HEAT_TINT: Record<HeatedTier, string> = {
  warm: "fill-heat-warm/15",
  hot: "fill-heat-hot/20",
  burning: "fill-heat-burning/25",
};
const HEAT_STROKE: Record<HeatedTier, string> = {
  warm: "stroke-heat-warm",
  hot: "stroke-heat-hot",
  burning: "stroke-heat-burning",
};

const FLAME_PATH = "M0 0C-6.5 0-8-7-4.5-12.5C-3-15-1.5-18.5 0-24C2.5-18.5 7-14 7-8C7-3 4 0 0 0Z";
const FLAME_CORE_PATH =
  "M0 0C-3.5 0-4.5-4-2.5-7.5C-1.5-9.5-.5-11.5 0-14C1.5-11 4-8.5 4-5C4-2 2.2 0 0 0Z";

const CROWN_BASE = -11;
const FLAMES = [
  { x: -8, y: 0, rotate: -24, scale: 0.62 },
  { x: 8.5, y: 0, rotate: 22, scale: 0.68 },
  { x: 0, y: -2, rotate: 0, scale: 1 },
] as const;

const EMBERS = [
  { x: -4.5, y: -30, size: 2.6, tilt: -8, delay: 0 },
  { x: 3.5, y: -33, size: 2.2, tilt: 10, delay: -1.2 },
] as const;

interface HeatPaint {
  readonly flame: string;
  readonly core: string;
}

function useHeatPaint(): HeatPaint {
  const base = "fleet-heat-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return { flame: base + "-flame", core: base + "-core" };
}

function HeatDefs({ paint }: { readonly paint: HeatPaint }) {
  return (
    <defs>
      <linearGradient id={paint.flame} x1="0" y1="1" x2="0" y2="0">
        <stop offset="0" style={{ stopColor: "var(--heat-burning)", stopOpacity: 0.95 }} />
        <stop offset="0.55" style={{ stopColor: "var(--heat-hot)", stopOpacity: 0.85 }} />
        <stop offset="1" style={{ stopColor: "var(--heat-ember)", stopOpacity: 0.2 }} />
      </linearGradient>
      <linearGradient id={paint.core} x1="0" y1="1" x2="0" y2="0">
        <stop offset="0" style={{ stopColor: "var(--heat-ember)", stopOpacity: 0.9 }} />
        <stop offset="1" style={{ stopColor: "var(--heat-ember)", stopOpacity: 0.35 }} />
      </linearGradient>
    </defs>
  );
}

interface HeatSpot {
  readonly id: string;
  readonly at: FleetPoint;
  readonly tier: "hot" | "burning";
}

function HeatLayer(props: { readonly spots: ReadonlyArray<HeatSpot>; readonly paint: HeatPaint }) {
  const { spots, paint } = props;
  return (
    <div
      aria-hidden
      className="fleet-heat-layer pointer-events-none absolute inset-0 overflow-hidden"
    >
      {spots.map((spot) => (
        <div
          key={spot.id}
          data-tier={spot.tier}
          className="fleet-heat"
          style={{ transform: "translate(" + spot.at.x + "px, " + spot.at.y + "px)" }}
        >
          <div className="fleet-heat-glow" />
          {spot.tier === "burning" ? (
            <>
              <div
                className="fleet-heat-spot"
                style={{ transform: "translateY(" + CROWN_BASE + "px)" }}
              >
                <div className="fleet-flames">
                  {FLAMES.map((flame) => (
                    <svg
                      key={flame.x}
                      viewBox="-7.5 -24 15 24"
                      className="fleet-flame"
                      style={{
                        transform:
                          "translate(" +
                          flame.x +
                          "px, " +
                          flame.y +
                          "px) rotate(" +
                          flame.rotate +
                          "deg) scale(" +
                          flame.scale +
                          ")",
                      }}
                    >
                      <path d={FLAME_PATH} fill={"url(#" + paint.flame + ")"} />
                      <path d={FLAME_CORE_PATH} fill={"url(#" + paint.core + ")"} />
                    </svg>
                  ))}
                </div>
              </div>
              {EMBERS.map((ember) => (
                <div
                  key={ember.x}
                  className="fleet-heat-spot"
                  style={{
                    transform:
                      "translate(" +
                      ember.x +
                      "px, " +
                      ember.y +
                      "px) rotate(" +
                      ember.tilt +
                      "deg)",
                  }}
                >
                  <span
                    className="fleet-ember"
                    style={{
                      width: ember.size,
                      height: ember.size,
                      animationDelay: ember.delay + "s",
                    }}
                  />
                </div>
              ))}
            </>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function useElementWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (element === null) return;
    // Layout also changes the observed height. Commit outside the current resize delivery.
    let frame = 0;
    let latestWidth = 0;
    const stop = observeResize(element, (entries) => {
      const next = Math.round(entries.at(-1)!.contentRect.width);
      if (next === latestWidth) return;
      latestWidth = next;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setWidth(next));
    });
    return () => {
      stop();
      cancelAnimationFrame(frame);
    };
  }, []);
  return [ref, width] as const;
}

function usePauseWhileHidden(svg: React.RefObject<SVGSVGElement | null>) {
  useEffect(() => {
    const sync = () => {
      const element = svg.current;
      if (element === null) return;
      if (document.hidden) element.pauseAnimations();
      else element.unpauseAnimations();
      element.toggleAttribute("data-paused", document.hidden);

      element.parentElement?.toggleAttribute("data-paused", document.hidden);
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, [svg]);
}

type Offsets = ReadonlyMap<string, FleetVector>;

function usePullableNodes(
  svg: React.RefObject<SVGSVGElement | null>,
  width: number,
  reduced: boolean,
) {
  const [offsets, setOffsets] = useState<Offsets>(() => new Map());
  const held = useRef<{
    key: string;
    pointerId: number;
    startX: number;
    startY: number;
    base: FleetVector;
    moved: boolean;
  } | null>(null);
  const springs = useRef(new Map<string, FleetSpring>());
  const frame = useRef<number | null>(null);
  const lastTick = useRef(0);

  const tick = function tick(now: number) {
    const seconds = lastTick.current === 0 ? 1 / 60 : (now - lastTick.current) / 1000;
    lastTick.current = now;
    const next = new Map<string, FleetVector>();
    for (const [key, spring] of springs.current) {
      const stepped = stepSpring(spring, seconds);
      if (stepped === null) springs.current.delete(key);
      else {
        springs.current.set(key, stepped);
        next.set(key, stepped.offset);
      }
    }
    setOffsets((current) => {
      const merged = new Map(current);
      for (const key of current.keys()) {
        if (key !== held.current?.key && !next.has(key)) merged.delete(key);
      }
      for (const [key, offset] of next) merged.set(key, offset);
      return merged;
    });
    frame.current = springs.current.size > 0 ? requestAnimationFrame(tick) : null;
    if (frame.current === null) lastTick.current = 0;
  };

  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    [],
  );

  const press = (key: string, event: PointerEvent<SVGGElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    springs.current.delete(key);
    held.current = {
      key,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      base: offsets.get(key) ?? ZERO_VECTOR,
      moved: false,
    };
  };

  const move = (event: PointerEvent<SVGGElement>) => {
    const current = held.current;
    if (current === null || current.pointerId !== event.pointerId) return;
    const rect = svg.current?.getBoundingClientRect();
    const scale = rect && rect.width > 0 ? width / rect.width : 1;
    const dx = (event.clientX - current.startX) * scale;
    const dy = (event.clientY - current.startY) * scale;
    if (!current.moved && Math.hypot(dx, dy) < CLICK_SLOP) return;
    current.moved = true;
    const offset = rubberBand({ x: current.base.x + dx, y: current.base.y + dy }, PULL_REACH);
    setOffsets((previous) => new Map(previous).set(current.key, offset));
  };

  const release = (event: PointerEvent<SVGGElement>): boolean => {
    const current = held.current;
    if (current === null || current.pointerId !== event.pointerId) return false;
    held.current = null;
    if (!current.moved) return true;
    const offset = offsets.get(current.key) ?? ZERO_VECTOR;
    if (reduced) {
      setOffsets((previous) => {
        const next = new Map(previous);
        next.delete(current.key);
        return next;
      });
      return false;
    }
    springs.current.set(current.key, { offset, velocity: ZERO_VECTOR });
    if (frame.current === null) frame.current = requestAnimationFrame(tick);
    return false;
  };

  return { offsets, press, move, release };
}

const add = (point: FleetPoint, offset: FleetVector | undefined, share = 1): FleetPoint =>
  offset === undefined ? point : { x: point.x + offset.x * share, y: point.y + offset.y * share };

const truncateName = (text: string, max: number) =>
  text.length > max
    ? text.slice(0, Math.ceil((max - 1) / 2)) + "…" + text.slice(-Math.floor((max - 1) / 2))
    : text;

const machineKey = (machineId: string) => "machine\u0000" + machineId;
const agentKey = (machineId: string, agent: string) => "agent\u0000" + machineId + "\u0000" + agent;

interface PlacedAgent {
  readonly key: string;
  readonly layout: FleetLayoutAgent;
  readonly at: FleetPoint;
}

interface PlacedMachine {
  readonly layout: FleetLayoutMachine;
  readonly at: FleetPoint;
  readonly edge: string;
  readonly agents: ReadonlyArray<PlacedAgent>;
}

function useFleetLayout(
  machines: FleetSnapshot["machines"],
  connections: ReadonlyMap<string, FleetConnection>,
) {
  const [wrapperRef, containerWidth] = useElementWidth();
  const layout =
    containerWidth > 0
      ? fleetGraphLayout(
          machines.map((machine) => ({
            ...machine,
            away:
              isConfigHost(machine) ||
              !isFleetConnectionReachable(
                (connections.get(machine.id) ?? UNKNOWN_FLEET_CONNECTION).state,
              ),
          })),
          containerWidth,
        )
      : null;
  const width = layout?.width ?? containerWidth;
  const height = layout?.height ?? PLACEHOLDER_HEIGHT;
  return { wrapperRef, containerWidth, width, height, layout };
}

export const FleetGraph = memo(function FleetGraph(props: {
  readonly snapshot: FleetSnapshot;
  readonly connections: ReadonlyMap<string, FleetConnection>;
  readonly currentMachineId: string | null;
  readonly selectedMachineId: string | null;
  readonly onSelectMachine: (machineId: string) => void;

  readonly heat?: ReadonlyMap<string, FleetMachineHeat>;

  readonly slowMachineIds?: ReadonlySet<string>;
}) {
  const gt = useGT();
  const { snapshot, connections, currentMachineId, selectedMachineId, onSelectMachine, heat } =
    props;
  const slow = props.slowMachineIds;
  const { wrapperRef, containerWidth, width, height, layout } = useFleetLayout(
    snapshot.machines,
    connections,
  );
  const svgRef = useRef<SVGSVGElement>(null);
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  const paint = useHeatPaint();
  usePauseWhileHidden(svgRef);
  const { offsets, press, move, release } = usePullableNodes(svgRef, width, reduced);

  function centerGraph(graph: HTMLDivElement | null) {
    const viewport = graph?.parentElement;
    if (viewport) viewport.scrollLeft = (width - containerWidth) / 2;
  }
  const machinesById = new Map(snapshot.machines.map((machine) => [machine.id, machine]));

  const placed =
    layout === null
      ? []
      : layout.machines.map((node): PlacedMachine => {
          const id = node.id ?? "more";
          const machineOffset = offsets.get(machineKey(id));
          const at = add(node, machineOffset);
          return {
            layout: node,
            at,
            edge: machineOffset === undefined ? node.edge : orbitEdge(node.anchor, at),
            agents: node.agents.map((agentNode) => {
              const key = agentKey(id, agentNode.key);
              return {
                key,
                layout: agentNode,
                at: add(add(agentNode, machineOffset, AGENT_FOLLOW), offsets.get(key)),
              };
            }),
          };
        });
  const placedById = new Map(
    placed.flatMap((entry) =>
      entry.layout.id === null ? [] : [[entry.layout.id, entry] as const],
    ),
  );
  const heatSpots = reduced
    ? []
    : placed.flatMap((entry): HeatSpot[] => {
        const tier = entry.layout.id === null ? null : heat?.get(entry.layout.id)?.tier;
        return tier === "hot" || tier === "burning"
          ? [{ id: entry.layout.id!, at: entry.at, tier }]
          : [];
      });

  const nodeHandlers = (key: string, onClick?: () => void) => ({
    onPointerDown: (event: PointerEvent<SVGGElement>) => press(key, event),
    onPointerMove: move,
    onPointerUp: (event: PointerEvent<SVGGElement>) => {
      if (release(event)) onClick?.();
    },
    onPointerCancel: (event: PointerEvent<SVGGElement>) => {
      release(event);
    },
  });

  const graph = (
    <div
      ref={centerGraph}
      className="fleet-graph relative w-full"
      style={containerWidth > 0 && width > containerWidth ? { width } : undefined}
    >
      {layout === null ? (
        <div style={{ height }} />
      ) : (
        <>
          {heatSpots.length > 0 ? <HeatLayer spots={heatSpots} paint={paint} /> : null}
          <svg
            ref={svgRef}
            viewBox={"0 0 " + width + " " + height}
            className="relative block h-auto w-full select-none"
            role="group"
            aria-label={gt(
              "{machines, plural, one {# machine} other {# machines}}, {running} running, {attention} need you",
              {
                machines: snapshot.totals.machines,
                running: snapshot.totals.running,
                attention: snapshot.totals.attention,
              },
            )}
          >
            <HeatDefs paint={paint} />
            <GraphGuide layout={layout} />

            {placed.map((entry) => {
              const machine = entry.layout.id === null ? null : machinesById.get(entry.layout.id)!;
              const work = machine ?? entry.layout.aggregate!;
              const busy = work.running + work.attention > 0;
              const link =
                machine === null
                  ? null
                  : fleetConnectionVisual(
                      (connections.get(machine.id) ?? UNKNOWN_FLEET_CONNECTION).state,
                    ).edge;
              return (
                <g key={"edge:" + (entry.layout.id ?? "more")}>
                  {link === null ? (
                    <path
                      d={entry.edge}
                      fill="none"
                      className={busy ? "stroke-info/55" : "stroke-foreground/20"}
                      strokeWidth={busy ? 1.4 : 1}
                      strokeDasharray={machine?.kind === "environment" || busy ? undefined : "3 5"}
                    />
                  ) : (
                    <path
                      d={entry.edge}
                      fill="none"
                      className={cn(
                        link.className,
                        link.animated && !reduced && !slow?.has(machine!.id) && "fleet-flow",
                      )}
                      strokeWidth={1.3}
                      strokeDasharray={link.dash}
                    />
                  )}
                  {entry.agents.map((agent) => {
                    const data = machine?.agents.find((item) => item.key === agent.layout.key);
                    const agentWork = data ?? agent.layout.aggregate!;
                    const agentBusy = agentWork.running + agentWork.attention > 0;
                    return (
                      <line
                        key={"link:" + agent.key}
                        x1={entry.at.x}
                        y1={entry.at.y}
                        x2={agent.at.x}
                        y2={agent.at.y}
                        className={agentBusy ? "stroke-info/60" : "stroke-foreground/25"}
                        strokeDasharray={agentBusy ? undefined : "2 4"}
                      />
                    );
                  })}
                </g>
              );
            })}

            {reduced
              ? null
              : snapshot.threads
                  .filter((thread) => thread.state === "running")
                  .slice(0, MAX_PARTICLES)
                  .map((thread, index) => (
                    <Particle
                      key={thread.key}
                      thread={thread}
                      index={index}
                      entry={placedById.get(thread.machineId)}
                    />
                  ))}

            {placed.flatMap((entry) =>
              entry.agents.map((agent) => {
                const machine =
                  entry.layout.id === null ? undefined : machinesById.get(entry.layout.id);
                const data = machine?.agents.find((item) => item.key === agent.layout.key);
                const work = data ?? agent.layout.aggregate!;
                const label = data
                  ? data.label
                  : gt("{count} more", { count: agent.layout.aggregate!.count });
                const labelY = agent.layout.labelBelow ? AGENT_RADIUS + 14 : -(AGENT_RADIUS + 7);
                const tone = work.attention > 0 ? "warning" : work.running > 0 ? "info" : "muted";
                return (
                  <g
                    key={agent.key}
                    transform={"translate(" + agent.at.x + " " + agent.at.y + ")"}
                    className="cursor-grab touch-none active:cursor-grabbing"
                    {...nodeHandlers(agent.key)}
                  >
                    <title>{label + " · " + fleetMachineWork(work, gt, ", ")}</title>
                    {work.attention > 0 ? (
                      <circle
                        r={AGENT_RADIUS + 6}
                        fill="none"
                        className={cn("stroke-warning", !reduced && "fleet-ring")}
                        strokeWidth={1.5}
                      />
                    ) : null}
                    <circle r={AGENT_RADIUS} className="fill-card" />
                    <circle
                      r={AGENT_RADIUS}
                      className={AGENT_TONE[tone]}
                      strokeWidth={1.2}
                      strokeDasharray={
                        work.reported > 0 && work.running + work.attention === 0 ? "2 3" : undefined
                      }
                    />
                    {(data?.driver
                      ? renderProviderGlyph({ driverKind: data.driver, x: -7, y: -7, size: 14 })
                      : null) ?? (
                      <text
                        y={3.5}
                        textAnchor="middle"
                        className="fill-foreground text-4xs font-semibold"
                      >
                        {data
                          ? data.driver
                            ? providerInstanceInitials(data.label)
                            : "?"
                          : "+" + agent.layout.aggregate!.count}
                      </text>
                    )}
                    {layout.labelChars.agent === 0 ? null : (
                      <text
                        y={labelY}
                        textAnchor="middle"
                        className={cn(
                          "fill-muted-foreground",
                          layout.arch === null ? "text-4xs" : "text-3xs",
                          LABEL_HALO,
                        )}
                      >
                        {truncate(label, layout.labelChars.agent)}
                      </text>
                    )}
                  </g>
                );
              }),
            )}

            {placed.map((entry) =>
              entry.layout.id === null ? (
                <AggregateNode
                  key="machine:more"
                  at={entry.at}
                  node={entry.layout}
                  handlers={nodeHandlers(machineKey("more"))}
                />
              ) : (
                <MachineNode
                  key={"machine:" + entry.layout.id}
                  at={entry.at}
                  machine={machinesById.get(entry.layout.id)!}
                  connection={connections.get(entry.layout.id) ?? UNKNOWN_FLEET_CONNECTION}
                  slow={slow?.has(entry.layout.id) === true}
                  heat={heat?.get(entry.layout.id) ?? NO_FLEET_HEAT}
                  current={currentMachineId === entry.layout.id}
                  selected={selectedMachineId === entry.layout.id}
                  large={layout.arch !== null}
                  labelChars={layout.labelChars}
                  onSelect={onSelectMachine}
                  handlers={nodeHandlers(machineKey(entry.layout.id), () =>
                    onSelectMachine(entry.layout.id!),
                  )}
                />
              ),
            )}

            <g transform={"translate(" + layout.center.x + " " + layout.center.y + ")"}>
              <circle r={31} className="fill-popover stroke-foreground/30" />
              <circle r={26.5} fill="none" className="stroke-foreground/20" />
              <NtpoWordmark
                x={-17}
                y={-17}
                width={34}
                height={34}
                role="img"
                aria-label="ntpo"
                className="text-foreground"
              />
            </g>
            {layout.arch === null ? null : (
              <ArchSummary
                arch={layout.arch}
                snapshot={snapshot}
                idle={snapshot.machines.filter(
                  (machine) =>
                    !isConfigHost(machine) &&
                    machine.running + machine.attention === 0 &&
                    isFleetConnectionReachable(
                      (connections.get(machine.id) ?? UNKNOWN_FLEET_CONNECTION).state,
                    ),
                )}
              />
            )}
          </svg>
        </>
      )}
    </div>
  );
  return (
    <div ref={wrapperRef} className="w-full overflow-x-auto">
      {graph}
    </div>
  );
});

function Particle(props: {
  readonly thread: FleetThread;
  readonly index: number;
  readonly entry: PlacedMachine | undefined;
}) {
  const { entry, index, thread } = props;
  if (entry === undefined) return null;
  const agent = entry.agents.find((item) => item.layout.key === thread.agentKey);
  const path = entry.edge + (agent ? " L" + agent.at.x + " " + agent.at.y : "");
  return (
    <g className="pointer-events-none">
      {[0, 1, 2].map((step) => (
        <g key={step} opacity={step === 0 ? 1 : 0.55}>
          <ellipse rx={3.6} ry={2.6} transform="rotate(-22)" className="fill-info" />
          <animateMotion
            dur={PARTICLE_SECONDS + "s"}
            begin={-((index * 0.37 + step * (PARTICLE_SECONDS / 3)) % PARTICLE_SECONDS) + "s"}
            repeatCount="indefinite"
            path={path}
            keyPoints="0;1"
            keyTimes="0;1"
            calcMode="spline"
            keySplines="0.45 0 0.35 1"
          />
        </g>
      ))}
    </g>
  );
}

type NodeHandlers = {
  readonly onPointerDown: (event: PointerEvent<SVGGElement>) => void;
  readonly onPointerMove: (event: PointerEvent<SVGGElement>) => void;
  readonly onPointerUp: (event: PointerEvent<SVGGElement>) => void;
  readonly onPointerCancel: (event: PointerEvent<SVGGElement>) => void;
};

function MachineNode(props: {
  readonly at: FleetPoint;
  readonly machine: FleetMachine;
  readonly connection: FleetConnection;
  readonly slow: boolean;
  readonly heat: FleetMachineHeat;
  readonly current: boolean;
  readonly selected: boolean;
  readonly large: boolean;
  readonly labelChars: FleetLayout["labelChars"];
  readonly onSelect: (machineId: string) => void;
  readonly handlers: NodeHandlers;
}) {
  const gt = useGT();
  const { at, machine, connection, heat, current, selected, large, onSelect, handlers } = props;
  const busy = machine.running + machine.attention;
  const { quiet } = fleetConnectionVisual(connection.state);
  const away = connection.state === "unreachable" || connection.state === "offline";
  const heated = heat.tier === "normal" ? null : heat.tier;
  const progress = quiet ? 0 : Math.min(1, busy / 4);
  const count = busy > 0 ? busy : machine.reported;
  const onKeyDown = (event: KeyboardEvent<SVGGElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onSelect(machine.id);
  };
  const sub = current
    ? gt("This machine")
    : (fleetMachineSubtitle(machine, gt) ??
      (machine.kind === "environment" ? null : machine.kind === "cloud" ? gt("cloud") : "SSH"));
  const status =
    connection.state === "unknown"
      ? []
      : [
          (props.slow ? gt("Still connecting") : gt(connection.label)) +
            (connection.reason === null
              ? ""
              : ": " +
                (machine.boat?.status === "stopped" ? gt(connection.reason) : connection.reason)),
        ];
  const description = [
    current ? gt("This machine") : null,
    machine.boat === null ? null : gt("Boat machine"),
    ...status,
    isConfigHost(machine) ? "SSH" : fleetMachineWork(machine, gt, ", "),
  ].filter((part) => part !== null);
  const summary = formatFleetHeatSummary(heat, gt);
  const spoken = heated === null ? description : [...description, summary.replaceAll(" · ", ", ")];
  return (
    <g
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={[machine.label, ...spoken].join(", ")}
      data-heat={heat.tier}
      className="fleet-node cursor-grab touch-none outline-none active:cursor-grabbing"
      onKeyDown={onKeyDown}
      transform={"translate(" + at.x + " " + at.y + ")"}
      {...handlers}
    >
      <title>{[machine.label, ...description, summary].join("\n")}</title>
      {selected ? (
        <circle
          r={MACHINE_RADIUS + 6}
          fill="none"
          className="stroke-primary/70"
          strokeWidth={1.5}
        />
      ) : current ? (
        <circle r={MACHINE_RADIUS + 5} fill="none" className="stroke-foreground/20" />
      ) : null}
      <circle r={MACHINE_RADIUS} fill="none" className="stroke-border" strokeWidth={2.5} />
      {progress > 0 ? (
        <circle
          r={MACHINE_RADIUS}
          fill="none"
          className={
            machine.attention > 0
              ? "stroke-warning"
              : heated !== null
                ? HEAT_STROKE[heated]
                : "stroke-info"
          }
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeDasharray={(RING_LENGTH * progress).toFixed(1) + " " + RING_LENGTH.toFixed(1)}
          transform="rotate(-90)"
        />
      ) : null}
      {away ? (
        <circle
          r={MACHINE_RADIUS}
          fill="none"
          className="stroke-destructive"
          strokeWidth={1.6}
          strokeDasharray="3 3"
        />
      ) : null}
      <circle r={DISC_RADIUS} className="fill-card" />
      <circle
        r={DISC_RADIUS}
        className={cn(
          "fleet-node-ring",
          quiet ? "fill-transparent" : busy > 0 ? "fill-info/15" : "fill-foreground/5",
          selected ? "stroke-primary" : "stroke-transparent",
        )}
        strokeWidth={2}
      />
      {heated === null ? null : (
        <circle r={DISC_RADIUS - 0.8} className={cn("pointer-events-none", HEAT_TINT[heated])} />
      )}
      <EnvironmentMachineIcon
        kind={machine.machineKind ?? (machine.kind === "cloud" ? "cloud" : "server")}
        x={-8}
        y={-8}
        width={16}
        height={16}
        className={quiet ? "text-muted-foreground/70" : "text-foreground"}
      />
      <g transform={"translate(" + STATUS_OFFSET + " " + STATUS_OFFSET + ")"}>
        <FleetConnectionGlyph state={connection.state} halo />
      </g>
      {count > 0 ? (
        <text
          x={MACHINE_RADIUS + 3}
          y={-MACHINE_RADIUS + 7}
          className={cn(
            "text-2xs font-bold tabular-nums",
            LABEL_HALO,
            machine.attention > 0
              ? "fill-warning"
              : busy > 0
                ? "fill-info"
                : "fill-muted-foreground",
          )}
        >
          {count > 99 ? "99+" : count}
        </text>
      ) : null}
      <text
        y={MACHINE_RADIUS + (large ? 15 : 12)}
        textAnchor="middle"
        className={cn(
          large ? "text-2xs font-semibold" : "text-3xs font-medium",
          LABEL_HALO,
          quiet ? "fill-muted-foreground" : "fill-foreground",
        )}
      >
        {(props.labelChars.keepNameEnds ? truncateName : truncate)(
          machine.label,
          props.labelChars.name,
        )}
      </text>
      {sub === null ? null : (
        <text
          y={MACHINE_RADIUS + (large ? 27 : 22)}
          textAnchor="middle"
          className={cn("fill-muted-foreground", large ? "text-3xs" : "text-4xs", LABEL_HALO)}
        >
          {truncate(sub, props.labelChars.subtitle)}
        </text>
      )}
    </g>
  );
}

function AggregateNode(props: {
  readonly at: FleetPoint;
  readonly node: FleetLayoutMachine;
  readonly handlers: NodeHandlers;
}) {
  const gt = useGT();
  const work = props.node.aggregate!;
  return (
    <g
      transform={"translate(" + props.at.x + " " + props.at.y + ")"}
      className="cursor-grab touch-none active:cursor-grabbing"
      {...props.handlers}
    >
      <title>
        {gt("{count, plural, one {# more machine} other {# more machines}}", {
          count: work.count,
        }) +
          " · " +
          fleetMachineWork(work, gt, ", ")}
      </title>
      <circle
        r={MACHINE_RADIUS}
        className="fill-background stroke-muted-foreground/60"
        strokeWidth={1.6}
        strokeDasharray="3 3"
      />
      <text y={3.5} textAnchor="middle" className="fill-foreground text-3xs font-semibold">
        {"+" + work.count}
      </text>
      <text y={MACHINE_RADIUS + 13} textAnchor="middle" className="fill-muted-foreground text-4xs">
        {fleetMachineWork(work, gt, ", ")}
      </text>
    </g>
  );
}
