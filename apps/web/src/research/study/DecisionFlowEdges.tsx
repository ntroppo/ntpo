import { useEffect, useState, type RefObject } from "react";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { forwardPath, returnPath, type FlowRect } from "./decisionFlowPaths";

export interface FlowLine {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly kind: "forward" | "proposal";
  readonly adjacent: boolean;
  readonly active: boolean;
}

type Rects = ReadonlyMap<string, FlowRect>;
const NO_RECTS: Rects = new Map();
const half = (value: number) => Math.round(value * 2) / 2;

function readRects(canvas: HTMLElement): Rects {
  const origin = canvas.getBoundingClientRect();
  const rects = new Map<string, FlowRect>();
  for (const card of canvas.querySelectorAll<HTMLElement>("[data-flow-key]")) {
    const key = card.dataset.flowKey;
    const rect = card.getBoundingClientRect();
    if (key === undefined || rect.width === 0) continue;
    rects.set(key, {
      left: half(rect.left - origin.left),
      top: half(rect.top - origin.top),
      right: half(rect.right - origin.left),
      bottom: half(rect.bottom - origin.top),
    });
  }
  return rects;
}

function sameRects(a: Rects, b: Rects): boolean {
  if (a.size !== b.size) return false;
  for (const [key, rect] of a) {
    const other = b.get(key);
    if (
      other?.left !== rect.left ||
      other.top !== rect.top ||
      other.right !== rect.right ||
      other.bottom !== rect.bottom
    )
      return false;
  }
  return true;
}

/** Lines between the `data-flow-key` cards inside the canvas, drawn behind them. */
export function DecisionFlowEdges({
  canvasRef,
  cardKeys,
  lines,
  proposalLabel,
}: {
  readonly canvasRef: RefObject<HTMLDivElement | null>;
  readonly cardKeys: string;
  readonly lines: ReadonlyArray<FlowLine>;
  readonly proposalLabel: string;
}) {
  const [rects, setRects] = useState(NO_RECTS);
  // oxlint-disable-next-line ntpo/react-effect-budget -- Card positions exist only in the laid out DOM, so measure them after the cards change or resize.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !cardKeys) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const next = readRects(canvas);
      setRects((previous) => (sameRects(previous, next) ? previous : next));
    };
    // Measuring a frame later keeps the state update out of the observer's own delivery.
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(measure);
    };
    const stop = observeResize([canvas, ...canvas.querySelectorAll("[data-flow-key]")], schedule);
    schedule();
    return () => {
      stop();
      cancelAnimationFrame(frame);
    };
  }, [canvasRef, cardKeys]);

  // The highlighted path is painted last, over the lines it crosses.
  const ordered = lines.toSorted((a, b) => Number(a.active) - Number(b.active));
  return (
    <svg aria-hidden className="pointer-events-none absolute inset-0 size-full" fill="none">
      {ordered.map((line) => {
        const from = rects.get(line.from);
        const to = rects.get(line.to);
        if (!from || !to) return null;
        const proposal = line.kind === "proposal";
        const path = proposal ? returnPath(from, to) : forwardPath(from, to, line.adjacent);
        return (
          <g
            key={line.id}
            data-flow-line={line.kind}
            data-active={line.active || undefined}
            strokeWidth={line.active || proposal ? 1.5 : 1}
            className={
              proposal
                ? "stroke-destructive"
                : line.active
                  ? "stroke-info"
                  : "stroke-muted-foreground/60"
            }
          >
            <path d={path.line} strokeDasharray={proposal ? "5 4" : undefined} />
            <path d={path.head} strokeLinecap="round" strokeLinejoin="round" />
            {path.label && (
              <text
                x={path.label.x}
                y={path.label.y}
                textAnchor="middle"
                stroke="none"
                className={cn("text-xs", proposal && "fill-destructive-foreground")}
              >
                {proposalLabel}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
