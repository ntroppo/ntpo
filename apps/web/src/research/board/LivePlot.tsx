import { useState } from "react";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import { metricLabel } from "../i18n";
import type { PlotSpec } from "./liveMonitorSpec";

type Series = "baseline" | "experiment";
type Mark = { series: Series; x: number; y: number; value: number; label: string };

function compact(value: number, digits: number) {
  const rounded = Number(value.toPrecision(digits));
  return String(Number.isFinite(rounded) ? rounded : value);
}

// Normalize before subtracting: two finite values may span more than MAX_VALUE.
// Round the padded domain outwards when a conventional tick step is representable.
function plotScale(a: number, b: number, axis: PlotSpec["axis"]) {
  const scale = Math.max(Math.abs(a), Math.abs(b)) || 1;
  const min = Math.min(a, b) / scale;
  const max = Math.max(a, b) / scale;
  const pad = Math.max((max - min || 1) / 8, Number.EPSILON * 2);
  const extent = axis === "extent";
  const low = extent ? min - pad : Math.min(0, min);
  const high = extent ? max + pad : Math.max(0, max);
  let start = low === high ? -1 : Math.max(low, -Number.MAX_VALUE / scale);
  let end = low === high ? 1 : Math.min(high, Number.MAX_VALUE / scale);
  const interval = ((end - start) / 4) * scale;
  const power = 10 ** Math.floor(Math.log10(interval));
  if (power > 0 && Number.isFinite(interval) && end - start > 1e-8) {
    const fraction = interval / power;
    const step = (fraction < 1.5 ? 1 : fraction < 3 ? 2 : fraction < 7 ? 5 : 10) * power;
    const lower = Math.floor((start * scale) / step) * step;
    const upper = Math.ceil((end * scale) / step) * step;
    if (Number.isFinite(lower) && Number.isFinite(upper) && lower < upper) {
      start = Math.min(start, lower / scale);
      end = Math.max(end, upper / scale);
    }
  }
  const position = (value: number) => ((value / scale - start) / (end - start)) * 100;
  const left = Math.max(-Number.MAX_VALUE, start * scale);
  const right = Math.min(Number.MAX_VALUE, end * scale);
  const zero = start <= 0 && end >= 0 ? position(0) : null;
  const center = zero !== null && zero >= 28 && zero <= 72 ? zero : 50;
  const middle = center === zero ? 0 : ((start + end) / 2) * scale;
  const ticks = [left, middle, right].map((value) => compact(value, 5));
  const distinct = new Set(ticks).size === 3;
  return {
    position,
    zero,
    center,
    ticks: distinct ? ticks : [String(left), "", String(right)],
  };
}

const color = (series: Series) =>
  series === "baseline" ? "text-muted-foreground" : "text-info-foreground";

function Marker({ row, outline }: { row: Mark; outline?: boolean }) {
  const size = outline ? 9 : 5;
  const paint = {
    fill: outline ? "none" : "currentColor",
    stroke: outline ? "currentColor" : "var(--background)",
    strokeWidth: 2,
  };
  return row.series === "baseline" ? (
    <circle cx={row.x + "%"} cy={row.y} r={size} {...paint} />
  ) : (
    <rect
      x={row.x + "%"}
      y={row.y}
      width={size * 2}
      height={size * 2}
      transform={`translate(${-size} ${-size})`}
      rx={outline ? 5 : 2}
      {...paint}
    />
  );
}

export function LivePlot({
  spec,
  baseline,
  condition,
  unit,
  metric,
  ko,
}: {
  spec: PlotSpec;
  baseline: number;
  condition: number;
  unit: string;
  metric: string;
  ko: boolean;
}) {
  const [selected, select] = useState<Series | null>(null);
  if (!Number.isFinite(baseline) || !Number.isFinite(condition)) return null;

  const { position, zero, center, ticks } = plotScale(baseline, condition, spec.axis);
  const from = position(baseline);
  const to = position(condition);
  // A single comparison line has no time direction. Separate rows keep
  // close values, coincident references and overlapping bars distinguishable.
  const paired =
    !spec.layers.includes("bars") && spec.layers.includes("link") && Math.abs(from - to) >= 18;
  const first: Mark = {
    series: "baseline",
    value: baseline,
    label: ko ? "기준선" : "Baseline",
    x: from,
    y: paired ? 36 : 26,
  };
  const second: Mark = {
    series: "experiment",
    value: condition,
    label: ko ? "실험" : "Experiment",
    x: to,
    y: paired ? 36 : 74,
  };
  const rows = [first, second];
  const active = rows.find((row) => row.series === selected);
  const close = baseline !== condition && compact(baseline, 6) === compact(condition, 6);
  const tint = (row: Mark) => cn(color(row.series), active && active !== row && "opacity-55");

  return (
    <figure
      aria-label={ko ? "측정값 비교 그림" : "Measurement comparison plot"}
      aria-description={metricLabel(metric, ko)}
      className="grid min-w-0 gap-2 tabular-nums"
    >
      <div className="grid grid-cols-2 gap-2">
        {rows.map((row) => {
          const exact = String(row.value);
          const value = row === active || close ? exact : compact(row.value, 6);
          return (
            <Button
              key={row.series}
              type="button"
              variant="ghost"
              aria-label={row.label}
              aria-description={exact + " " + unit}
              aria-pressed={row === active}
              data-pressed={row === active ? "" : undefined}
              className="h-auto min-w-0 whitespace-normal sm:h-auto"
              onClick={() => select(row === active ? null : row.series)}
              onKeyDown={(event) => {
                if (event.key === "Escape" && selected) {
                  event.stopPropagation();
                  select(null);
                }
              }}
            >
              <span className="grid w-full min-w-0 gap-0.5 py-1.5 text-left">
                <span className="flex max-w-full items-center gap-2 text-detail text-muted-foreground">
                  <span
                    aria-hidden
                    className={cn(
                      "size-2 shrink-0 bg-current",
                      color(row.series),
                      row === first ? "rounded-full" : "rounded-xs",
                    )}
                  />
                  {row.label}
                </span>
                <span className="max-w-full text-detail text-muted-foreground wrap-anywhere">
                  <strong className="text-section font-semibold text-foreground">
                    {value !== exact && "≈"}
                    {value}
                  </strong>{" "}
                  {unit}
                </span>
              </span>
            </Button>
          );
        })}
      </div>
      <div aria-hidden className="mx-3 min-w-0">
        <svg width="100%" height={paired ? 72 : 100} className="block overflow-visible" fill="none">
          {[0, 25, 50, 75, 100].map((x) => (
            <line
              key={x}
              x1={x + "%"}
              x2={x + "%"}
              y2="100%"
              stroke="currentColor"
              className="text-muted-foreground/25"
              strokeDasharray="2 4"
            />
          ))}
          {zero !== null && (
            <line
              x1={zero + "%"}
              x2={zero + "%"}
              y2="100%"
              stroke="currentColor"
              className="text-muted-foreground/60"
            />
          )}
          {spec.layers.map((layer) => {
            switch (layer) {
              case "bars":
                if (spec.axis !== "zero" || zero === null) return null;
                return (
                  <g key={layer} data-layer="bars">
                    {rows.map((row) => (
                      <g key={row.series} className={tint(row)}>
                        <rect
                          x={Math.min(zero, row.x) + "%"}
                          y={row.y - 9}
                          width={Math.abs(row.x - zero) + "%"}
                          height="18"
                          rx="4"
                          fill="currentColor"
                          fillOpacity="0.35"
                        />
                        <line
                          x1={row.x + "%"}
                          x2={row.x + "%"}
                          y1={row.y - 7}
                          y2={row.y + 7}
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                        />
                      </g>
                    ))}
                  </g>
                );
              case "link":
                return (
                  <line
                    key={layer}
                    data-layer="link"
                    x1={first.x + "%"}
                    y1={first.y}
                    x2={second.x + "%"}
                    y2={second.y}
                    stroke="currentColor"
                    strokeWidth="2"
                    className="text-muted-foreground/70"
                  />
                );
              case "points":
                return (
                  <g key={layer} data-layer="points">
                    {rows.map((row) => (
                      <g key={row.series} className={tint(row)}>
                        <Marker row={row} />
                      </g>
                    ))}
                  </g>
                );
              case "baseline":
              case "experiment": {
                const row = layer === "baseline" ? first : second;
                // Offset the dashes so both references survive at the same value.
                return (
                  <g key={layer} data-layer={layer} className={tint(row)}>
                    <line
                      x1={row.x + "%"}
                      x2={row.x + "%"}
                      y2="100%"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeDasharray="4 6"
                      strokeDashoffset={row === first ? 0 : 5}
                    />
                    <Marker row={row} outline />
                  </g>
                );
              }
              default:
                return null;
            }
          })}
          {active && (
            <g className={color(active.series)}>
              <circle cx={active.x + "%"} cy={active.y} r="15" fill="currentColor" opacity="0.15" />
              <Marker row={active} />
            </g>
          )}
        </svg>
        <div
          data-plot-axis
          className="relative mt-1 flex justify-between gap-2 text-meta text-muted-foreground wrap-anywhere"
        >
          <span className={ticks[1] ? "max-w-[25%]" : "max-w-[48%]"}>{ticks[0]}</span>
          {ticks[1] && (
            <span
              className="absolute max-w-1/3 -translate-x-1/2 text-center"
              style={{ left: center + "%" }}
            >
              {ticks[1]}
            </span>
          )}
          <span className={cn("text-right", ticks[1] ? "max-w-[25%]" : "max-w-[48%]")}>
            {ticks[2]}
            {unit.length <= 8 && " " + unit}
          </span>
        </div>
      </div>
    </figure>
  );
}
