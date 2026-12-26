import { useEffect, useState, type RefObject } from "react";

import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";

export interface FleetTopologyEdge {
  readonly id: string;
  /** The `data-port` values of the two ends. */
  readonly from: string;
  readonly to: string;
  readonly active: boolean;
  readonly dashed: boolean;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

type Ports = ReadonlyMap<string, Point>;

const NO_PORTS: Ports = new Map();

/** Port centers relative to the canvas. The stacked layout hides ports, which leaves them out. */
function readPorts(canvas: HTMLElement, joined: ReadonlySet<string>): Ports {
  const origin = canvas.getBoundingClientRect();
  const ports = new Map<string, Point>();
  for (const element of canvas.querySelectorAll<HTMLElement>("[data-port]")) {
    const { port } = element.dataset;
    const rect = element.getBoundingClientRect();
    if (port === undefined || !joined.has(port) || rect.width === 0) continue;
    ports.set(port, {
      x: Math.round((rect.left + rect.width / 2 - origin.left) * 2) / 2,
      y: Math.round((rect.top + rect.height / 2 - origin.top) * 2) / 2,
    });
  }
  return ports;
}

function samePorts(a: Ports, b: Ports): boolean {
  if (a.size !== b.size) return false;
  for (const [id, point] of a) {
    const other = b.get(id);
    if (other?.x !== point.x || other.y !== point.y) return false;
  }
  return true;
}

function curve(from: Point, to: Point): string {
  const middle = (from.x + to.x) / 2;
  return `M ${from.x} ${from.y} C ${middle} ${from.y}, ${middle} ${to.y}, ${to.x} ${to.y}`;
}

/** Connectors between the `data-port` elements inside the canvas, drawn behind its nodes. */
export function FleetTopologyEdges({
  canvasRef,
  edges,
}: {
  readonly canvasRef: RefObject<HTMLDivElement | null>;
  readonly edges: ReadonlyArray<FleetTopologyEdge>;
}) {
  const [ports, setPorts] = useState(NO_PORTS);
  // A string stays equal while only the highlight changes, so hovering does not measure again.
  const portKey = JSON.stringify(edges.flatMap((edge) => [edge.from, edge.to]));
  // oxlint-disable-next-line ntpo/react-effect-budget -- Port positions exist only in the laid out DOM, so measure them after the nodes change or resize.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const joined = new Set<string>(JSON.parse(portKey));
    let frame = 0;
    const measure = () => {
      frame = 0;
      const next = readPorts(canvas, joined);
      setPorts((previous) => (samePorts(previous, next) ? previous : next));
    };
    // Measuring a frame later keeps the state update out of the observer's own delivery.
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(measure);
    };
    const nodes = canvas.querySelectorAll("[data-topology-node]");
    const stop = observeResize([canvas, ...nodes], schedule);
    schedule();
    return () => {
      stop();
      cancelAnimationFrame(frame);
    };
  }, [canvasRef, portKey]);

  // The highlighted path is painted last, over the lines it crosses.
  const ordered = [...edges.filter((edge) => !edge.active), ...edges.filter((edge) => edge.active)];
  return (
    <svg
      aria-hidden
      className="pointer-events-none absolute inset-0 hidden size-full @3xl/topology:block"
      fill="none"
    >
      {ordered.map((edge) => {
        const from = ports.get(edge.from);
        const to = ports.get(edge.to);
        if (!from || !to) return null;
        return (
          <path
            key={edge.id}
            data-edge={edge.id}
            data-active={edge.active || undefined}
            d={curve(from, to)}
            strokeWidth={edge.active ? 2 : 1}
            strokeDasharray={edge.dashed ? "4 4" : undefined}
            className={cn(
              "motion-safe:transition-colors",
              edge.active ? "stroke-info" : "stroke-input",
            )}
          />
        );
      })}
    </svg>
  );
}
