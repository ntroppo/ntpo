import { useState } from "react";
import type { Chart } from "./reportView";
import { shortMeasure } from "./tableMeasures";
import { tr } from "./translations";

export const compact = (n: number) => shortMeasure(String(n));

type Point = Chart["points"][number];

export function soleBaseline<T extends { label: string }>(points: readonly T[]): T | undefined {
  const bases = points.filter((p) => /^(?:baseline|dense|기준|기준군)$/iu.test(p.label));
  return bases.length === 1 ? bases[0] : undefined;
}

// Bars encode length, so the domain always contains zero.
function linearScale(values: readonly number[]) {
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const rough = (high - low) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5].find((m) => m * power >= rough) ?? 10) * power;
  const usable = Number.isFinite(step) && step > 0;
  const first = usable ? Math.floor(low / step) : 0;
  const last = usable ? Math.ceil(high / step) : 0;
  const ticks = Array.from({ length: last - first + 1 }, (_, i) =>
    Number(((first + i) * step || 0).toPrecision(12)),
  );
  const start = ticks[0] ?? 0;
  const span = (ticks.at(-1) ?? 0) - start;
  return {
    ticks,
    signed: start < 0,
    at: (value: number) => (span ? ((value - start) / span) * 100 : 0),
  };
}

// Every tick keeps its gridline; only the ends, zero and a clear middle get a label.
function labelledTicks({ ticks, at }: ReturnType<typeof linearScale>) {
  const middle = ticks[Math.floor(ticks.length / 2)];
  return ticks.filter((tick, i) => {
    if (i === 0 || i === ticks.length - 1) return true;
    const clear = (other: number) => Math.abs(at(tick) - at(other)) >= 20;
    const ends = clear(ticks[0] ?? 0) && clear(ticks.at(-1) ?? 0);
    return ends && (tick === 0 || (tick === middle && clear(0)));
  });
}

const tickLabel = (tick: number) =>
  Math.abs(tick) >= 1e5
    ? tick.toLocaleString("en", { notation: "compact", maximumSignificantDigits: 4 })
    : String(tick);

function difference(point: Point, points: readonly Point[], unit: string) {
  if (points.length < 2) return "";
  const base = soleBaseline(points);
  if (point === base) return tr("비교 기준이에요.");
  const reference = base ?? points.reduce((a, b) => (a.value <= b.value ? a : b));
  if (point === reference) return tr("가장 작은 값이에요.");
  const delta = point.value - reference.value;
  const sign = delta > 0 ? "+" : delta < 0 ? "−" : "";
  const absolute = [
    sign + compact(Math.abs(delta)),
    // A difference between two percentages is in percentage points.
    unit === "%" ? "%p" : unit,
  ]
    .filter(Boolean)
    .join(" ");
  // A ratio to zero or to a negative reference has no useful reading.
  const rate =
    reference.value > 0
      ? sign + ((Math.abs(delta) / reference.value) * 100).toFixed(2) + "% (" + absolute + ")"
      : absolute;
  const against = tr("{method} 대비").replace("{method}", () => base?.label ?? tr("최솟값"));
  return against + " " + rate;
}

export function WorkbenchSvgChart({
  chart,
  unit = "",
  onSelect,
}: {
  chart: Chart;
  unit?: string | undefined;
  onSelect?: ((record: number, column: number) => void) | undefined;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const { points, column } = chart;
  const scale = linearScale(points.map((p) => p.value));
  const emphasized = points.some((p) => p.accent);
  const active = points[hovered ?? focused ?? -1];
  const row = "col-span-full grid grid-cols-subgrid items-center";
  return (
    <span
      data-review="bars"
      className="@container/bars grid grid-cols-[minmax(0,1fr)_minmax(0,3fr)_fit-content(32%)] gap-x-3 text-reading"
    >
      <span aria-hidden className={row + " pb-1 text-meta text-muted-foreground tabular-nums"}>
        <span className="relative col-start-2 h-4.5">
          {/* Generated content keeps a tick from being found as a second copy of a measured value. */}
          {labelledTicks(scale).map((tick) => (
            <span
              key={tick}
              data-tick={tickLabel(tick)}
              className="absolute -translate-x-1/2 whitespace-nowrap before:content-[attr(data-tick)]"
              style={{ left: scale.at(tick) + "%" }}
            />
          ))}
        </span>
      </span>
      {points.map((pt, i) => {
        const cells = (
          <>
            <span
              className={pt.accent ? "py-0.5 font-semibold wrap-anywhere" : "py-0.5 wrap-anywhere"}
            >
              {pt.label}
            </span>
            <span aria-hidden className="relative min-h-7 min-w-0 self-stretch">
              <Track point={pt} scale={scale} muted={emphasized && !pt.accent} />
            </span>
            <span className="min-w-10 text-end font-medium tabular-nums wrap-anywhere">
              {compact(pt.value)}
            </span>
          </>
        );
        const key = pt.label + ":" + String(i);
        const { record } = pt;
        const hover = {
          onPointerEnter: () => setHovered(i),
          onPointerLeave: () => setHovered(null),
        };
        return onSelect && record && column ? (
          <button
            key={key}
            type="button"
            className={
              row +
              " cursor-pointer rounded-sm text-start hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none"
            }
            {...hover}
            onFocus={() => setFocused(i)}
            onBlur={() => setFocused(null)}
            onClick={() => onSelect(record, column)}
          >
            {cells}
          </button>
        ) : (
          <span key={key} className={row + " rounded-sm hover:bg-muted/40"} {...hover}>
            {cells}
          </span>
        );
      })}
      <span
        data-review="bar-readout"
        // Announce rows reached by keyboard, not every row the pointer crosses.
        aria-live={hovered === null ? "polite" : "off"}
        className="col-span-full mt-2 flex min-h-11 flex-wrap content-start items-baseline justify-between gap-x-4 border-t border-border/70 pt-2 text-meta tabular-nums @md/bars:min-h-6.5"
      >
        {active ? (
          <>
            <span className="font-medium wrap-anywhere">
              {active.label + " · " + [String(active.value), unit].filter(Boolean).join(" ")}
            </span>
            <span className="wrap-anywhere">{difference(active, points, unit)}</span>
          </>
        ) : (
          <span className="text-muted-foreground">
            {tr("막대에 커서나 초점을 두면 정확한 값을 볼 수 있어요.")}
          </span>
        )}
      </span>
    </span>
  );
}

function Track({
  point: { value },
  scale,
  muted,
}: {
  point: Point;
  scale: ReturnType<typeof linearScale>;
  muted: boolean;
}) {
  const zero = scale.at(0);
  const end = scale.at(value);
  const negative = value < 0;
  return (
    <svg className="absolute inset-0 size-full overflow-visible">
      {scale.ticks.map((tick) => (
        <line
          key={tick}
          x1={scale.at(tick) + "%"}
          x2={scale.at(tick) + "%"}
          y1="0"
          y2="100%"
          strokeDasharray="2 2"
          className="stroke-border"
        />
      ))}
      <rect
        data-bar={negative ? "negative" : "positive"}
        x={Math.min(zero, end) + "%"}
        width={Math.abs(end - zero) + "%"}
        y="50%"
        height="10"
        rx="2"
        transform="translate(0 -5)"
        className={negative ? "fill-warning/80" : muted ? "fill-info/55" : "fill-info"}
      />
      {scale.signed && (
        <line
          data-zero-line
          x1={zero + "%"}
          x2={zero + "%"}
          y1="0"
          y2="100%"
          className="stroke-muted-foreground"
        />
      )}
      <circle
        cx={end + "%"}
        cy="50%"
        r="4"
        strokeWidth="1.5"
        className={"stroke-background " + (negative ? "fill-warning" : "fill-info")}
      />
    </svg>
  );
}

// One path per tone: a condition can hold hundreds of rows and up to eight cards show at once.
export function SparkBars({ points }: { points: readonly { value: number; accent: boolean }[] }) {
  const low = Math.min(0, ...points.map((p) => p.value));
  const span = Math.max(0, ...points.map((p) => p.value)) - low;
  const slot = 100 / Math.max(points.length, 6);
  const y = (value: number) => (span ? 24 - ((value - low) / span) * 24 : 24);
  const emphasized = points.some((p) => p.accent);
  const path = (keep: (p: { value: number; accent: boolean }) => boolean) =>
    points
      .map((p, i) => (keep(p) ? `M${i * slot} ${y(0)}V${y(p.value)}h${slot * 0.7}V${y(0)}z` : ""))
      .join("");
  return (
    <svg aria-hidden viewBox="0 0 100 24" preserveAspectRatio="none" className="block h-6 w-full">
      <path
        d={path((p) => p.value >= 0 && !p.accent)}
        className={emphasized ? "fill-info/55" : "fill-info"}
      />
      <path d={path((p) => p.value >= 0 && p.accent)} className="fill-info" />
      <path d={path((p) => p.value < 0)} className="fill-warning/80" />
    </svg>
  );
}
