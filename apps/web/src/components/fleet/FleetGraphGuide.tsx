import { useGT } from "gt-react";
import type { FleetMachine, FleetSnapshot } from "@ntpo/client-runtime/state/fleet";
import {
  ARCH_BASELINE_OFFSET,
  type FleetArch,
  type FleetLayout,
} from "@ntpo/client-runtime/state/fleet-layout";

import { cn } from "../../lib/utils";

export const LABEL_HALO = "stroke-card stroke-3 [paint-order:stroke] [stroke-linejoin:round]";

export const truncate = (text: string, max: number) =>
  text.length > max ? text.slice(0, max - 1) + "…" : text;

export const AGENT_TONE = {
  warning: "fill-warning/15 stroke-warning",
  info: "fill-info/15 stroke-info",
  muted: "fill-transparent stroke-muted-foreground",
} as const;

export function GraphGuide({ layout }: { readonly layout: FleetLayout }) {
  const { arch, center, inner } = layout;
  if (arch?.radius === 0) return null;
  const archPath = (radius: number) => {
    const halfWidth = Math.sqrt(radius ** 2 - ARCH_BASELINE_OFFSET ** 2);
    return `M${center.x - halfWidth} ${center.y + ARCH_BASELINE_OFFSET} a${radius} ${radius} 0 1 1 ${2 * halfWidth} 0`;
  };
  return (
    <g className="pointer-events-none stroke-foreground/25" fill="none">
      {[2.5, -2.5].map((offset) =>
        arch === null ? (
          <ellipse
            key={offset}
            cx={center.x}
            cy={center.y}
            rx={inner.rx + offset}
            ry={inner.ry + offset}
          />
        ) : (
          <path key={offset} d={archPath(arch.radius + offset)} />
        ),
      )}
    </g>
  );
}

export function ArchSummary(props: {
  readonly arch: FleetArch;
  readonly snapshot: FleetSnapshot;
  readonly idle: ReadonlyArray<FleetMachine>;
}) {
  const gt = useGT();
  const { arch, snapshot, idle } = props;
  const { running, attention, reported } = snapshot.totals;
  const caption =
    arch.bench > 0
      ? gt("Idle machines")
      : idle.length > 0
        ? gt("Idle: {machines}", {
            machines: truncate(idle.map((machine) => machine.label).join(", "), 36),
          })
        : null;
  return (
    <g aria-hidden className="pointer-events-none" textAnchor="middle">
      {running + attention + reported > 0 && (
        <text
          x={arch.summary.x}
          y={arch.summary.y}
          className={cn("fill-foreground/85 text-2xs font-semibold tabular-nums", LABEL_HALO)}
        >
          {gt("{running} running · {attention} need you · {reported} reported", {
            running,
            attention,
            reported,
          })}
        </text>
      )}
      {caption === null ? null : (
        <text
          x={arch.caption.x}
          y={arch.caption.y}
          className={cn("fill-muted-foreground text-3xs", LABEL_HALO)}
        >
          {caption}
        </text>
      )}
    </g>
  );
}

const NOTE_TONE = {
  running: "fill-info stroke-info",
  attention: "fill-warning stroke-warning",
  reported: "fill-transparent stroke-muted-foreground",
} as const;

export function FleetNoteHead(props: { readonly state: keyof typeof NOTE_TONE }) {
  return (
    <svg aria-hidden viewBox="0 0 12 10" className="h-2.5 w-3 shrink-0 overflow-visible">
      <ellipse
        cx={6}
        cy={5}
        rx={4.6}
        ry={3.4}
        transform="rotate(-22 6 5)"
        strokeWidth={1.2}
        className={NOTE_TONE[props.state]}
      />
    </svg>
  );
}
