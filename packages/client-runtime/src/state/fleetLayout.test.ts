import { describe, expect, it } from "vite-plus/test";

import {
  ARCH_GRAPH_NODES,
  archGraphBoxes,
  COMPACT_GRAPH_NODES,
  compactGraphHeight,
  compactGraphLimits,
  DENSE_GRAPH_NODES,
  fleetGraphLayout,
  fleetGraphSize,
  MAX_GRAPH_AGENTS,
  MAX_GRAPH_MACHINES,
  layoutFleet,
  type FleetLayout,
  type LayoutMachineInput,
} from "./fleetLayout.ts";

const idle = { running: 0, attention: 0, reported: 0 };

function machine(id: string, work = idle, agents = 0): LayoutMachineInput {
  return {
    id,
    ...work,
    agents: Array.from({ length: agents }, (_, index) => ({
      key: id + index,
      ...idle,
      running: 1,
    })),
  };
}

describe("layoutFleet", () => {
  it("places one machine to the right of Main and two on opposite sides", () => {
    const one = layoutFleet([machine("a")], 800, 500);
    expect(one.machines[0]).toMatchObject({ x: 600, y: 250 });
    const two = layoutFleet([machine("a"), machine("b")], 800, 500);
    expect(two.machines.map(({ x }) => x)).toEqual([200, 600]);
  });

  it("keeps every machine and agent node inside the drawing", () => {
    for (const [width, height] of [
      [360, 520],
      [1100, 560],
    ] as const) {
      const layout = layoutFleet(
        Array.from({ length: 9 }, (_, index) => machine("m" + index, idle, 4)),
        width,
        height,
      );
      for (const node of layout.machines.flatMap((entry) => [entry, ...entry.agents])) {
        expect(node.x).toBeGreaterThanOrEqual(0);
        expect(node.x).toBeLessThanOrEqual(width);
        expect(node.y).toBeGreaterThanOrEqual(0);
        expect(node.y).toBeLessThanOrEqual(height);
      }
    }
  });

  it("folds extra machines into one node that keeps their work, showing busy ones first", () => {
    const machines = Array.from({ length: 48 }, (_, index) =>
      machine("m" + index, index === 47 ? { running: 2, attention: 1, reported: 0 } : idle),
    );
    machines[15] = machine("m15", { running: 0, attention: 0, reported: 3 });
    const layout = layoutFleet(machines, 1100, 900);
    expect(layout.machines).toHaveLength(MAX_GRAPH_MACHINES);
    expect(layout.machines.map((node) => node.id)).toContain("m47");
    const folded = layout.machines.at(-1)!;
    expect(folded.id).toBeNull();
    expect(folded.aggregate).toEqual({ count: 9, running: 0, attention: 0, reported: 0 });

    const allBusy = Array.from({ length: 42 }, (_, index) =>
      machine("m" + index, { running: 1, attention: index % 2, reported: 0 }),
    );
    const busyLayout = layoutFleet(allBusy, 1100, 900);
    const shown = busyLayout.machines.filter((node) => node.id !== null).length;
    expect(shown + busyLayout.machines.at(-1)!.aggregate!.count).toBe(42);

    expect(busyLayout.machines.at(-1)!.aggregate).toMatchObject({ running: 3, attention: 2 });
  });

  it("draws every machine up to forty, each machine node and label apart, on screen and clear of Main", () => {
    const nodes = DENSE_GRAPH_NODES;

    for (const containerWidth of [360, 640, 960, 1100]) {
      for (let count = 13; count <= 40; count++) {
        const { width, height } = fleetGraphSize(count, containerWidth);
        expect(width).toBeGreaterThanOrEqual(containerWidth);
        const layout = layoutFleet(
          Array.from({ length: count }, (_, index) => machine("m" + index, idle, 8)),
          width,
          height,
        );
        expect(layout.machines.map((node) => node.id)).toEqual(
          Array.from({ length: count }, (_, index) => "m" + index),
        );
        expect(layout.labelChars.name).toBeLessThan(18);
        expect(layout.labelChars.keepNameEnds).toBe(true);
        const label = nodes.labelWidth / 2;
        const boxes = [
          { owner: "main", ...square(layout.center, 36) },
          ...layout.machines.flatMap((node, index) => [
            { owner: "m" + index, ...square(node, nodes.machineReach) },
            {
              owner: "m" + index,
              left: node.x - label,
              right: node.x + label,
              top: node.y + nodes.labelTop,
              bottom: node.y + nodes.labelBottom,
            },
            ...node.agents.flatMap((agent) => {
              const top = agent.labelBelow
                ? agent.y + nodes.agentReach + 1
                : agent.y - nodes.agentReach - 1 - nodes.agentLabelHeight;
              return [
                { owner: agent.key, ...square(agent, nodes.agentReach) },
                {
                  owner: agent.key,
                  left: agent.x - nodes.agentLabelWidth / 2,
                  right: agent.x + nodes.agentLabelWidth / 2,
                  top,
                  bottom: top + nodes.agentLabelHeight,
                },
              ];
            }),
          ]),
        ];
        const offscreen = boxes.filter(
          (box) => box.left < 0 || box.right > width || box.top < 0 || box.bottom > height,
        );
        expect(offscreen, JSON.stringify({ containerWidth, count, width, height })).toEqual([]);
        const overlapping = boxes.flatMap((a, index) =>
          boxes
            .slice(index + 1)
            .filter(
              (b) =>
                a.owner !== b.owner &&
                a.left < b.right &&
                b.left < a.right &&
                a.top < b.bottom &&
                b.top < a.bottom,
            )
            .map((b) => [a, b]),
        );
        expect(overlapping, JSON.stringify({ containerWidth, count })).toEqual([]);
      }
    }
  });

  it("keeps twelve machines on one orbit at the container's width and height", () => {
    expect(fleetGraphSize(12, 1100)).toEqual({ width: 1100, height: 420 });
    expect(fleetGraphSize(12, 360)).toEqual({ width: 360, height: 360 });
    expect(layoutFleet([machine("a")], 1100, 420).labelChars).toEqual({
      name: 18,
      subtitle: 22,
      agent: 18,
      keepNameEnds: false,
    });
  });

  it("folds extra agents on a machine into a +N node", () => {
    const layout = layoutFleet([machine("a", idle, 9)], 1000, 560);
    const agents = layout.machines[0]!.agents;
    expect(agents).toHaveLength(MAX_GRAPH_AGENTS);
    expect(agents.at(-1)!.aggregate).toEqual({ count: 4, running: 4, attention: 0, reported: 0 });
  });

  it("keeps compact touch targets and machine labels on screen and apart at phone and tablet widths", () => {
    const nodes = COMPACT_GRAPH_NODES;
    const machineReach = nodes.machineRadius + nodes.machineHitSlop;
    const agentReach = nodes.agentRadius + nodes.agentHitSlop;

    for (const width of [280, 335, 350, 390, 704, 984]) {
      const height = compactGraphHeight(width);
      const limits = compactGraphLimits(width);
      for (let count = 1; count <= 15; count++) {
        const layout = layoutFleet(
          Array.from({ length: count }, (_, index) => machine("m" + index, idle, 8)),
          width,
          height,
          limits,
        );
        expect(layout.machines.length).toBe(Math.min(count, limits.machines));
        const boxes = layout.machines.flatMap((node, index) => {
          expect(node.agents.length).toBeLessThanOrEqual(limits.agents);
          return [
            { owner: index, ...square(node, machineReach) },
            {
              owner: index,
              left: node.x - nodes.labelWidth / 2,
              right: node.x + nodes.labelWidth / 2,
              top: node.y + nodes.machineRadius,
              bottom: node.y + nodes.machineRadius + nodes.labelHeight,
            },
            ...node.agents.map((agent) => ({ owner: -1, ...square(agent, agentReach) })),
          ];
        });
        for (const box of boxes) {
          expect(box.left).toBeGreaterThanOrEqual(0);
          expect(box.right).toBeLessThanOrEqual(width);
          expect(box.top).toBeGreaterThanOrEqual(0);
          expect(box.bottom).toBeLessThanOrEqual(height);
        }
        for (const [index, a] of boxes.entries()) {
          for (const b of boxes.slice(index + 1)) {
            if (a.owner >= 0 && a.owner === b.owner) continue;
            const overlaps =
              a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
            expect(overlaps, JSON.stringify({ width, count, a, b })).toBe(false);
          }
        }
      }
    }
  });
});

function square(point: { readonly x: number; readonly y: number }, reach: number) {
  return {
    left: point.x - reach,
    right: point.x + reach,
    top: point.y - reach,
    bottom: point.y + reach,
  };
}

function agent(key: string, running: number, attention = 0, reported = 0) {
  return { key, running, attention, reported };
}

function host(
  id: string,
  agents: ReadonlyArray<ReturnType<typeof agent>>,
  away = false,
): LayoutMachineInput {
  return {
    id,
    running: agents.reduce((sum, item) => sum + item.running, 0),
    attention: agents.reduce((sum, item) => sum + item.attention, 0),
    reported: agents.reduce((sum, item) => sum + item.reported, 0),
    agents,
    away,
  };
}

const FLEET: ReadonlyArray<LayoutMachineInput> = [
  host("gpu-a100-01", [agent("codex", 3), agent("claude", 0, 1)]),
  host("studio-01", [agent("claude", 0, 0, 1)]),
  host("gpu-h100-02", [], true),
  host("gpu-a100-02", [agent("codex", 2)]),
  host("ws-lab-03", [agent("claude", 0, 1)]),
  host("gpu-h100-03", [agent("codex", 1)]),
  host("cloud-a10g-01", [agent("claude", 0, 0, 1)]),
  host("gpu-a6000-01", [agent("claude", 1), agent("codex", 0, 1)]),
  host("gpu-l40s-01", []),
  host("ws-lab-05", []),
];

function overlaps(layout: FleetLayout) {
  const boxes = archGraphBoxes(layout);
  return boxes.flatMap((a, index) =>
    boxes
      .slice(index + 1)
      .filter(
        (b) =>
          a.owner !== b.owner &&
          a.left < b.right &&
          b.left < a.right &&
          a.top < b.bottom &&
          b.top < a.bottom,
      )
      .map((b) => [a.owner, b.owner]),
  );
}

describe("fleetGraphLayout arch", () => {
  const widths = [1078, 900, 819, 662, 600];

  it("centres the hub and idle bench with equal padding when the arch is empty", () => {
    for (const machines of [[], [host("idle", [])]]) {
      const layout = fleetGraphLayout(machines, 660);
      const top = layout.center.y - ARCH_GRAPH_NODES.hubReach;
      const bottom = machines.length
        ? layout.machines[0]!.y + ARCH_GRAPH_NODES.label.bottom
        : layout.center.y + ARCH_GRAPH_NODES.hubReach;
      expect(top).toBe(layout.height - bottom);
      expect(top).toBeLessThanOrEqual(40);
    }
  });

  it("keeps 1, 3, 6 and 10 machines apart, on screen and above the legend at desktop widths", () => {
    for (const width of widths) {
      for (const count of [0, 1, 3, 6, 10]) {
        const layout = fleetGraphLayout(FLEET.slice(0, count), width);
        const context = JSON.stringify({ width, count });
        expect(layout.arch, context).not.toBeNull();
        expect(layout.width, context).toBe(width);
        expect(overlaps(layout), context).toEqual([]);
        const boxes = archGraphBoxes(layout);
        for (const box of boxes) {
          expect(box.left, context).toBeGreaterThanOrEqual(0);
          expect(box.right, context).toBeLessThanOrEqual(layout.width);
          expect(box.top, context).toBeGreaterThanOrEqual(0);
          expect(box.bottom, context).toBeLessThanOrEqual(layout.height - 32);
        }
      }
    }
  });

  it("puts the hub at the bottom centre, working and away machines on the arch and idle ones on the bench below", () => {
    const layout = fleetGraphLayout(FLEET, 1100);
    const { center, arch } = layout;
    expect(center.x).toBe(550);
    expect(arch!.bench).toBe(2);
    expect(arch!.summary.y).toBeGreaterThan(center.y + ARCH_GRAPH_NODES.hubReach);
    const byId = new Map(layout.machines.map((machine) => [machine.id, machine]));
    for (const id of ["gpu-l40s-01", "ws-lab-05"]) {
      expect(byId.get(id)!.y).toBeGreaterThan(arch!.caption.y);
      expect(byId.get(id)!.agents).toEqual([]);
      expect(byId.get(id)!.anchor).toEqual({ x: center.x, y: arch!.caption.y + 8 });
    }
    for (const machine of layout.machines.slice(0, 8)) {
      expect(Math.hypot(machine.x - center.x, machine.y - center.y)).toBeCloseTo(arch!.radius, 0);
      for (const item of machine.agents) {
        expect(Math.hypot(item.x - center.x, item.y - center.y)).toBeGreaterThan(arch!.radius);
      }
    }
    expect(byId.get("gpu-h100-02")!.y).toBeLessThan(center.y);
  });

  it("orders the arch by urgency: needs you first, then running, reported and away hosts", () => {
    const layout = fleetGraphLayout(FLEET, 1100);
    expect(layout.machines.map((machine) => machine.id)).toEqual([
      "gpu-a100-01",
      "ws-lab-03",
      "gpu-a6000-01",
      "gpu-a100-02",
      "gpu-h100-03",
      "studio-01",
      "cloud-a10g-01",
      "gpu-h100-02",
      "gpu-l40s-01",
      "ws-lab-05",
    ]);
    const xs = layout.machines.slice(0, 8).map((machine) => machine.x);
    expect(xs).toEqual(xs.toSorted((a, b) => a - b));
  });

  it("keeps twelve busy machines of three agents each apart, scrolling sideways rather than overlapping", () => {
    const busy = Array.from({ length: 12 }, (_, index) =>
      host("machine-" + index, [agent("a", 1), agent("b", 0, 1), agent("c", 2)]),
    );
    for (const width of [1180, 700, 480]) {
      const layout = fleetGraphLayout(busy, width);
      expect(layout.width).toBeGreaterThanOrEqual(width);
      expect(overlaps(layout), String(width)).toEqual([]);
    }
  });

  it("folds a machine's fourth agent into a +N node on the arch", () => {
    const layout = fleetGraphLayout(
      [host("a", [agent("1", 1), agent("2", 1), agent("3", 1), agent("4", 2)])],
      1000,
    );
    expect(layout.machines[0]!.agents.map((item) => item.key)).toEqual(["1", "2", "a:more"]);
    expect(layout.machines[0]!.agents[2]!.aggregate).toEqual({
      count: 2,
      running: 3,
      attention: 0,
      reported: 0,
    });
  });

  it("keeps the orbit layout past twelve machines", () => {
    const many = Array.from({ length: 13 }, (_, index) => machine("m" + index));
    expect(fleetGraphLayout(many, 1100).arch).toBeNull();
  });
});
