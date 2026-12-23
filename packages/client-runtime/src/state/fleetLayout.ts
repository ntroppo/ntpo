export const MAX_GRAPH_MACHINES = 40;
export const MAX_GRAPH_AGENTS = 6;

const ORBIT_MACHINES = 12;

export const DENSE_GRAPH_NODES = {
  machineReach: 22,
  labelTop: 20,
  labelBottom: 46,
  labelWidth: 84,
  agentReach: 17,
  agentLabelWidth: 62,
  agentLabelHeight: 10,
} as const;

export const COMPACT_GRAPH_NODES = {
  machineRadius: 16,
  machineHitSlop: 2,
  agentRadius: 10,
  agentHitSlop: 2,
  labelWidth: 72,
  labelHeight: 22,
} as const;

export function compactGraphHeight(width: number): number {
  return width >= 600 ? 420 : Math.min(440, Math.max(300, Math.round(width * 1.1)));
}

export function compactGraphLimits(width: number) {
  return { machines: width < 390 ? 5 : 6, agents: 3, compact: true } as const;
}

const ORBIT_GAP = 72;

export interface FleetWork {
  readonly running: number;
  readonly attention: number;
  readonly reported: number;
}

export interface LayoutMachineInput extends FleetWork {
  readonly id: string;
  readonly agents: ReadonlyArray<FleetWork & { readonly key: string }>;
  readonly away?: boolean;
}

export interface FleetAggregate extends FleetWork {
  readonly count: number;
}

export interface FleetPoint {
  readonly x: number;
  readonly y: number;
}

export interface FleetLayoutAgent extends FleetPoint {
  readonly key: string;
  readonly labelBelow: boolean;
  readonly aggregate: FleetAggregate | null;
}

export interface FleetLayoutMachine extends FleetPoint {
  readonly id: string | null;
  readonly angle: number;

  readonly edge: string;
  readonly anchor: FleetPoint;
  readonly aggregate: FleetAggregate | null;
  readonly agents: ReadonlyArray<FleetLayoutAgent>;
}

export interface FleetArch {
  readonly radius: number;
  readonly summary: FleetPoint;
  readonly caption: FleetPoint;
  readonly bench: number;
}

export interface FleetLayout {
  readonly width: number;
  readonly height: number;
  readonly arch: FleetArch | null;
  readonly center: FleetPoint;
  readonly inner: { readonly rx: number; readonly ry: number };
  readonly outer: { readonly rx: number; readonly ry: number };
  readonly machines: ReadonlyArray<FleetLayoutMachine>;

  readonly labelChars: {
    readonly name: number;
    readonly subtitle: number;
    readonly agent: number;
    readonly keepNameEnds: boolean;
  };
}

const isBusy = (work: FleetWork) => work.running + work.attention + work.reported > 0;

function aggregate(items: ReadonlyArray<FleetWork>): FleetAggregate {
  return {
    count: items.length,
    running: items.reduce((sum, item) => sum + item.running, 0),
    attention: items.reduce((sum, item) => sum + item.attention, 0),
    reported: items.reduce((sum, item) => sum + item.reported, 0),
  };
}

function fold<T extends FleetWork>(
  items: ReadonlyArray<T>,
  limit: number,
): { readonly shown: ReadonlyArray<T>; readonly folded: FleetAggregate | null } {
  if (items.length <= limit) return { shown: items, folded: null };
  const ranked = [...items.filter(isBusy), ...items.filter((item) => !isBusy(item))];
  return { shown: ranked.slice(0, limit - 1), folded: aggregate(ranked.slice(limit - 1)) };
}

function machineAngles(count: number, narrow: boolean): number[] {
  if (count === 1) return [0];
  if (count === 2) return narrow ? [-Math.PI / 2, Math.PI / 2] : [Math.PI, 0];

  return Array.from(
    { length: count },
    (_, index) => -Math.PI / 2 + ((index + (narrow ? 0.25 : 0.5)) * 2 * Math.PI) / count,
  );
}

const round = (value: number) => Math.round(value * 10) / 10;

const EDGE = { x: 70, y: 40 };

const HUB_REACH = 36;

const DENSE_ORBIT_GAP = 96;

interface MachineBands {
  readonly count: number;

  readonly slots: number;

  readonly rx: number;
  readonly ry: number;
  readonly step: FleetPoint;
  readonly width: number;
  readonly height: number;
}

function enclosingRy(rx: number, corners: ReadonlyArray<FleetPoint>): number {
  return Math.max(...corners.map((corner) => corner.y / Math.sqrt(1 - (corner.x / rx) ** 2)));
}

function machineBands(machines: number, width: number): MachineBands {
  const { machineReach: reach, labelWidth, labelTop, labelBottom } = DENSE_GRAPH_NODES;
  const label = labelWidth / 2;

  const besideLabel = { x: 2 * label + 4, y: labelBottom - labelTop + 4 };
  const apart = [{ x: reach + label + 4, y: reach + labelBottom + 4 }, besideLabel];

  const hub = { x: HUB_REACH + label + 4, y: HUB_REACH + labelBottom + 4 };

  const stepX = 1.1 * besideLabel.x;
  const step = { x: stepX, y: enclosingRy(stepX, apart) };
  const margin = EDGE.x + DENSE_ORBIT_GAP;
  const candidates = [1, 2, 3, 4].map((count): MachineBands => {
    const slots = Math.ceil(machines / count) * count;

    const chord = 2 * Math.sin((count * Math.PI) / slots);
    const spread = (count - 1) * step.x;

    const rx = Math.max(1.5 * hub.x, (1.05 * besideLabel.x) / chord);
    const needed = Math.ceil(2 * (rx + spread + margin));
    const wide = Math.max(rx, width / 2 - margin - spread);
    const ry = Math.max(enclosingRy(wide * chord, apart) / chord, enclosingRy(wide, [hub]));
    return {
      count,
      slots,
      rx: wide,
      ry,
      step,
      width: Math.max(width, needed),
      height: Math.ceil(2 * (ry + (count - 1) * step.y + DENSE_ORBIT_GAP + EDGE.y)),
    };
  });
  return candidates.reduce((best, candidate) =>
    (
      candidate.width === width
        ? best.width > width || candidate.height < best.height
        : candidate.width < best.width
    )
      ? candidate
      : best,
  );
}

export function fleetGraphSize(machines: number, width: number): { width: number; height: number } {
  const shown = Math.min(machines, MAX_GRAPH_MACHINES);
  if (shown <= ORBIT_MACHINES) {
    const height = width < 640 ? 360 : Math.max(340, Math.min(420, Math.round(width * 0.42)));
    return { width, height };
  }
  const bands = machineBands(shown, width);
  return { width: bands.width, height: bands.height };
}

export function orbitEdge(center: FleetPoint, point: FleetPoint): string {
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  const bend = 0.16 * Math.sign(Math.round(dx));
  const cx = round((center.x + point.x) / 2 + dy * bend);
  const cy = round((center.y + point.y) / 2 - dx * bend);
  return (
    "M" +
    round(center.x) +
    " " +
    round(center.y) +
    " Q" +
    cx +
    " " +
    cy +
    " " +
    round(point.x) +
    " " +
    round(point.y)
  );
}

export function layoutFleet(
  machines: ReadonlyArray<LayoutMachineInput>,
  width: number,
  height: number,

  limits: {
    readonly machines: number;
    readonly agents: number;
    readonly compact?: boolean;
  } = {
    machines: MAX_GRAPH_MACHINES,
    agents: MAX_GRAPH_AGENTS,
  },
): FleetLayout {
  const center = { x: width / 2, y: height / 2 };
  const compact = limits.compact === true;
  const { shown, folded } = fold(machines, limits.machines);
  const nodes: ReadonlyArray<LayoutMachineInput | null> = folded ? [...shown, null] : shown;
  const bands =
    !compact && nodes.length > ORBIT_MACHINES ? machineBands(nodes.length, width) : null;
  const narrow = compact || (width < 640 && bands === null);
  const outer = compact
    ? { rx: width / 2 - 16, ry: height / 2 - 16 }
    : narrow
      ? { rx: width / 2 - 42, ry: height / 2 - 40 }
      : { rx: width / 2 - EDGE.x, ry: height / 2 - EDGE.y };
  const inner = compact
    ? { rx: width * 0.22, ry: height * 0.22 }
    : bands !== null
      ? {
          rx: bands.rx + ((bands.count - 1) / 2) * bands.step.x,
          ry: bands.ry + ((bands.count - 1) / 2) * bands.step.y,
        }
      : {
          rx: width * (narrow ? 0.17 : 0.25),
          ry: Math.min(height * 0.22, outer.ry - ORBIT_GAP),
        };
  const angles = machineAngles(bands?.slots ?? nodes.length, narrow);
  const slot = (2 * Math.PI) / (bands?.slots ?? nodes.length);
  const agentSpread = (count: number) => Math.min(0.42, slot / (count + 0.6));
  let agentLimit = limits.agents;
  if (bands !== null) {
    const { agentReach, agentLabelWidth, agentLabelHeight } = DENSE_GRAPH_NODES;
    const besideLabel = { x: agentLabelWidth + 4, y: agentLabelHeight + 4 };
    const apart = [
      { x: 2 * agentReach + 4, y: 2 * agentReach + 4 },
      { x: agentReach + agentLabelWidth / 2 + 4, y: 2 * agentReach + agentLabelHeight + 5 },
      besideLabel,
    ];
    const fits = (count: number) => {
      const rx = outer.rx * agentSpread(count);
      return rx > besideLabel.x && enclosingRy(rx, apart) <= outer.ry * agentSpread(count);
    };
    while (agentLimit > 1 && !fits(agentLimit)) agentLimit--;
  }

  return {
    width,
    height,
    arch: null,
    center,
    inner,
    outer,
    labelChars:
      bands === null
        ? { name: 18, subtitle: 22, agent: 18, keepNameEnds: false }
        : { name: 14, subtitle: 18, agent: 12, keepNameEnds: true },
    machines: nodes.map((machine, index): FleetLayoutMachine => {
      const angle = angles[index] ?? 0;
      const band = index % (bands?.count ?? 1);
      const rx = bands === null ? inner.rx : bands.rx + band * bands.step.x;
      const ry = bands === null ? inner.ry : bands.ry + band * bands.step.y;
      const x = round(center.x + rx * Math.cos(angle));
      const y = round(center.y + ry * Math.sin(angle));
      const edge = orbitEdge(center, { x, y });
      if (machine === null) {
        return { id: null, x, y, angle, edge, anchor: center, aggregate: folded, agents: [] };
      }
      const agentFold = fold(machine.agents, agentLimit);
      const agentNodes = agentFold.folded
        ? [
            ...agentFold.shown.map((agent) => ({ key: agent.key, aggregate: null })),
            {
              key: machine.id + ":more",
              aggregate: agentFold.folded,
            },
          ]
        : agentFold.shown.map((agent) => ({ key: agent.key, aggregate: null }));
      const spread = agentSpread(agentNodes.length);
      return {
        id: machine.id,
        x,
        y,
        angle,
        edge,
        anchor: center,
        aggregate: null,
        agents: agentNodes.map((agent, agentIndex) => {
          const agentAngle = angle + (agentIndex - (agentNodes.length - 1) / 2) * spread;
          const ay = round(center.y + outer.ry * Math.sin(agentAngle));
          return {
            key: agent.key,
            aggregate: agent.aggregate,
            x: round(center.x + outer.rx * Math.cos(agentAngle)),
            y: ay,
            labelBelow: ay >= center.y - 4,
          };
        }),
      };
    }),
  };
}

export const ARCH_GRAPH_AGENTS = 3;

export const ARCH_GRAPH_NODES = {
  machine: { left: 28, right: 34, top: 29, bottom: 28 },
  label: { top: 26, bottom: 53 },
  agentReach: 13,
  agentLabel: { near: 14, far: 29 },
  hubReach: 36,
  summaryHalf: 150,
  summaryTop: 42,
  summaryBottom: 80,
} as const;

const ARCH_WIDE = {
  agentDistance: 66,
  lateral: 30,
  agentGap: 80,
  agentGapShrink: 34,
  benchGap: 124,
  spacing: 128,
  labelChars: { name: 16, subtitle: 18, agent: 13, keepNameEnds: false },
} as const;
const ARCH_NARROW = {
  agentDistance: 50,
  lateral: 16,
  agentGap: 38,
  agentGapShrink: 0,
  benchGap: 104,
  spacing: 100,
  labelChars: { name: 14, subtitle: 16, agent: 0, keepNameEnds: false },
} as const;
const ARCH_PAD = { x: 12, top: 18, bottom: 40 };
export const ARCH_BASELINE_OFFSET = 42;
const ARCH_SUMMARY_Y = 58;
const ARCH_CAPTION_Y = 76;
const ARCH_BENCH_Y = 122;
const ARCH_BENCH_ROW = 82;

interface Box {
  readonly owner: string;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

const urgency = (machine: LayoutMachineInput) =>
  machine.attention > 0 ? 0 : machine.running > 0 ? 1 : machine.reported > 0 ? 2 : 3;

const onArch = (machine: LayoutMachineInput) =>
  machine.agents.length > 0 || machine.away === true || isBusy(machine);

function minimumSpan(count: number): number {
  const degrees = count <= 1 ? 0 : count === 2 ? 100 : count === 3 ? 120 : 140;
  return (degrees * Math.PI) / 180;
}

export function archLabelHalves(labelChars: FleetLayout["labelChars"]) {
  return {
    name: Math.round(labelChars.name * 3.25 + 2),
    agent: labelChars.agent === 0 ? 0 : Math.round(labelChars.agent * 2.85 + 1),
  };
}

export function archGraphBoxes(layout: FleetLayout): ReadonlyArray<Box> {
  const nodes = ARCH_GRAPH_NODES;
  const half = archLabelHalves(layout.labelChars);
  const { center } = layout;
  const boxes: Box[] = [
    {
      owner: "hub",
      left: center.x - nodes.hubReach,
      right: center.x + nodes.hubReach,
      top: center.y - nodes.hubReach,
      bottom: center.y + nodes.hubReach,
    },
  ];
  if (layout.machines.length > 0) {
    boxes.push({
      owner: "summary",
      left: center.x - nodes.summaryHalf,
      right: center.x + nodes.summaryHalf,
      top: center.y + nodes.summaryTop,
      bottom: layout.arch === null ? center.y + nodes.summaryBottom : layout.arch.caption.y + 4,
    });
  }
  for (const machine of layout.machines) {
    const owner = machine.id ?? "more";
    boxes.push(
      {
        owner,
        left: machine.x - nodes.machine.left,
        right: machine.x + nodes.machine.right,
        top: machine.y - nodes.machine.top,
        bottom: machine.y + nodes.machine.bottom,
      },
      {
        owner,
        left: machine.x - half.name,
        right: machine.x + half.name,
        top: machine.y + nodes.label.top,
        bottom: machine.y + nodes.label.bottom,
      },
    );
    for (const agent of machine.agents) {
      const agentOwner = owner + "\u0000" + agent.key;
      const near = agent.labelBelow ? nodes.agentLabel.near : -nodes.agentLabel.far;
      const far = agent.labelBelow ? nodes.agentLabel.far : -nodes.agentLabel.near;
      boxes.push({
        owner: agentOwner,
        left: agent.x - nodes.agentReach,
        right: agent.x + nodes.agentReach,
        top: agent.y - nodes.agentReach,
        bottom: agent.y + nodes.agentReach,
      });
      if (half.agent > 0)
        boxes.push({
          owner: agentOwner,
          left: agent.x - half.agent,
          right: agent.x + half.agent,
          top: agent.y + near,
          bottom: agent.y + far,
        });
    }
  }
  return boxes;
}

function collides(boxes: ReadonlyArray<Box>): boolean {
  return boxes.some((a, index) =>
    boxes
      .slice(index + 1)
      .some(
        (b) =>
          a.owner !== b.owner &&
          a.left < b.right &&
          b.left < a.right &&
          a.top < b.bottom &&
          b.top < a.bottom,
      ),
  );
}

interface ArchPlan {
  readonly radius: number;
  readonly span: number;
}

function archDraft(
  arch: ReadonlyArray<LayoutMachineInput>,
  bench: ReadonlyArray<LayoutMachineInput>,
  folded: FleetAggregate | null,
  plan: ArchPlan,
  width: number,
  metrics: typeof ARCH_WIDE | typeof ARCH_NARROW,
): FleetLayout {
  const center = { x: 0, y: 0 };
  const { radius, span } = plan;
  const count = arch.length;
  const angleAt = (index: number) =>
    -Math.PI / 2 + (count <= 1 ? 0 : -span / 2 + (span * index) / (count - 1));
  const outer = radius + metrics.agentDistance;
  const placedArch = arch.map((machine, index): FleetLayoutMachine => {
    const angle = angleAt(index);
    const x = round(radius * Math.cos(angle));
    const y = round(radius * Math.sin(angle));
    const agentFold = fold(machine.agents, ARCH_GRAPH_AGENTS);
    const agentNodes = agentFold.folded
      ? [
          ...agentFold.shown.map((agent) => ({ key: agent.key, aggregate: null })),
          { key: machine.id + ":more", aggregate: agentFold.folded },
        ]
      : agentFold.shown.map((agent) => ({ key: agent.key, aggregate: null }));
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const distance = metrics.agentDistance + metrics.lateral * Math.abs(ux) + 30 * Math.max(0, uy);
    const gap = metrics.agentGap - metrics.agentGapShrink * (1 - Math.abs(uy));
    const reach = radius + distance;
    return {
      id: machine.id,
      x,
      y,
      angle,
      edge: "",
      anchor: center,
      aggregate: null,
      agents: agentNodes.map((agent, agentIndex) => {
        const turn = angle + ((agentIndex - (agentNodes.length - 1) / 2) * gap) / reach;
        return {
          key: agent.key,
          aggregate: agent.aggregate,
          x: round(reach * Math.cos(turn)),
          y: round(reach * Math.sin(turn)),
          labelBelow: uy > -0.5,
        };
      }),
    };
  });
  const benchNodes: ReadonlyArray<LayoutMachineInput | null> = folded ? [...bench, null] : bench;
  const archBottom = Math.max(
    -Infinity,
    ...archGraphBoxes({
      width,
      height: 0,
      arch: null,
      center,
      inner: { rx: radius, ry: radius },
      outer: { rx: outer, ry: outer },
      machines: placedArch,
      labelChars: metrics.labelChars,
    })
      .filter((box) => box.owner !== "hub" && box.owner !== "summary")
      .map((box) => box.bottom),
  );
  const captionY = count === 0 ? ARCH_SUMMARY_Y : ARCH_CAPTION_Y;
  const benchTop = Math.max(
    ARCH_BENCH_Y - (ARCH_CAPTION_Y - captionY),
    archBottom + ARCH_GRAPH_NODES.machine.top + 8,
  );
  const perRow = Math.max(1, Math.floor((width - 2 * ARCH_PAD.x) / metrics.benchGap));
  const placedBench = benchNodes.map((machine, index): FleetLayoutMachine => {
    const row = Math.floor(index / perRow);
    const inRow = Math.min(perRow, benchNodes.length - row * perRow);
    const x = round(((index % perRow) - (inRow - 1) / 2) * metrics.benchGap);
    const y = round(benchTop + row * ARCH_BENCH_ROW);
    return {
      id: machine === null ? null : machine.id,
      x,
      y,
      angle: Math.PI / 2,
      edge: "",
      anchor: { x: 0, y: captionY + 8 },
      aggregate: machine === null ? folded : null,
      agents: [],
    };
  });
  return {
    width,
    height: 0,
    arch: {
      radius,
      summary: { x: 0, y: ARCH_SUMMARY_Y },
      caption: { x: 0, y: captionY },
      bench: benchNodes.length,
    },
    center,
    inner: { rx: radius, ry: radius },
    outer: { rx: outer, ry: outer },
    machines: [...placedArch, ...placedBench],
    labelChars: metrics.labelChars,
  };
}

function shift(layout: FleetLayout, by: FleetPoint, width: number, height: number): FleetLayout {
  const move = (point: FleetPoint) => ({ x: round(point.x + by.x), y: round(point.y + by.y) });
  const center = move(layout.center);
  return {
    ...layout,
    width,
    height,
    center,
    arch:
      layout.arch === null
        ? null
        : {
            ...layout.arch,
            summary: move(layout.arch.summary),
            caption: move(layout.arch.caption),
          },
    machines: layout.machines.map((machine) => {
      const at = move(machine);
      const anchor = move(machine.anchor);
      return {
        ...machine,
        ...at,
        anchor,
        edge: orbitEdge(anchor, at),
        agents: machine.agents.map((agent) => ({ ...agent, ...move(agent) })),
      };
    }),
  };
}

export function layoutFleetArch(
  machines: ReadonlyArray<LayoutMachineInput>,
  width: number,
): FleetLayout {
  const metrics = width < 820 ? ARCH_NARROW : ARCH_WIDE;
  const { shown, folded } = fold(machines, ORBIT_MACHINES);
  const arch = shown
    .filter(onArch)
    .map((machine, index) => ({ machine, index }))
    .sort((a, b) => urgency(a.machine) - urgency(b.machine) || a.index - b.index)
    .map(({ machine }) => machine);
  const bench = shown.filter((machine) => !onArch(machine));
  const count = arch.length;
  const side =
    metrics.agentDistance +
    metrics.lateral +
    Math.max(ARCH_GRAPH_NODES.agentReach, archLabelHalves(metrics.labelChars).agent) +
    ARCH_PAD.x;
  const settle = (fit: number) => {
    let radius = count === 0 ? 0 : Math.min(300, 150 + 30 * count, fit);
    let spacing = metrics.spacing;
    for (let attempt = 0; ; attempt++) {
      const wanted = count <= 1 ? 0 : ((count - 1) * spacing) / radius;
      const maxSpan =
        Math.PI + 2 * Math.asin(ARCH_BASELINE_OFFSET / Math.max(ARCH_BASELINE_OFFSET, radius));
      const span = Math.min(maxSpan, Math.max(minimumSpan(count), wanted));
      const draft = archDraft(arch, bench, folded, { radius, span }, width, metrics);
      const boxes = archGraphBoxes(draft);
      if (!collides(boxes) || attempt >= 400 || radius >= 1200) {
        const reach = Math.max(radius + 3, ...boxes.map((box) => Math.max(-box.left, box.right)));
        return { draft, boxes, radius, needed: Math.ceil(2 * (reach + ARCH_PAD.x)) };
      }
      if (span < maxSpan) spacing += 6;
      else radius += Math.max(10, Math.round(radius * 0.03));
    }
  };
  let fit = count === 0 ? 120 : Math.max(120, width / 2 - side);
  let settled = settle(fit);
  while (settled.needed > width && fit > 120) {
    fit = Math.max(120, fit - 8);
    const next = settle(fit);
    if (next.needed < settled.needed) settled = next;
  }
  const { draft, boxes, radius } = settled;
  const top = Math.min(-radius - 4, ...boxes.map((box) => box.top));
  const bottom = Math.max(...boxes.map((box) => box.bottom));
  const graphWidth = Math.max(width, settled.needed);
  const topPadding = count === 0 ? ARCH_PAD.bottom : ARCH_PAD.top;
  const height = Math.ceil(bottom - top + topPadding + ARCH_PAD.bottom);
  return shift(draft, { x: graphWidth / 2, y: topPadding - top }, graphWidth, height);
}

export function fleetGraphLayout(
  machines: ReadonlyArray<LayoutMachineInput>,
  containerWidth: number,
): FleetLayout {
  if (machines.length <= ORBIT_MACHINES) return layoutFleetArch(machines, containerWidth);
  const { width, height } = fleetGraphSize(machines.length, containerWidth);
  return layoutFleet(machines, width, height);
}
