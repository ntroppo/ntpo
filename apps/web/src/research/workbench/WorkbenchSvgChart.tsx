import { useState } from "react";
import { clipSvgText, fitSvgText } from "../study/studyStats";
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

function escapeXml(text: string): string {
  return (
    text
      // XML 1.0 has no escape for these; one in a CSV cell makes the whole file unreadable.
      .replace(/[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu, "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;")
  );
}

/** Builds a standalone vector SVG export for a workbench figure bar chart. */
export function buildWorkbenchChartSvg({
  title,
  chart,
  unit = "",
}: {
  title: string;
  chart: Chart;
  unit?: string | undefined;
}): string {
  const { points } = chart;
  const scale = linearScale(points.map((p) => p.value));
  const w = 640;
  const labelW = 160;
  const valueW = 120;
  const plotW = w - labelW - valueW;
  const rowH = 30;
  const topY = 58;
  const chartH = Math.max(rowH, points.length * rowH);
  const footerY = topY + chartH + 20;
  const totalH = footerY + 20;
  const toX = (value: number) => labelW + (scale.at(value) / 100) * plotW;
  const zeroX = toX(0);

  const ticks = labelledTicks(scale)
    .map(
      (tick) =>
        `<line x1="${toX(tick).toFixed(1)}" y1="${topY - 4}" x2="${toX(tick).toFixed(1)}" y2="${topY + chartH}" stroke="#e2e8f0" stroke-dasharray="2 2" />` +
        `<text x="${toX(tick).toFixed(1)}" y="${topY - 10}" text-anchor="middle" font-size="10.5" fill="#64748b">${escapeXml(tickLabel(tick))}</text>`,
    )
    .join("");

  const rows = points
    .map((pt, i) => {
      const y = topY + i * rowH;
      const x1 = toX(Math.min(0, pt.value));
      const x2 = toX(Math.max(0, pt.value));
      const barW = Math.max(2, x2 - x1);
      const fill = pt.value < 0 ? "#d97706" : pt.accent ? "#2563eb" : "#64748b";
      const label = clipSvgText(pt.label, 210, 12);
      const valueText = [compact(pt.value), unit].filter(Boolean).join(unit === "%" ? "" : " ");
      return (
        `<text x="${labelW - 10}" y="${y + 18}" text-anchor="end" font-size="12" fill="#334155"${fitSvgText(label, labelW - 22, 12)}>${escapeXml(label)}</text>` +
        `<rect x="${labelW}" y="${y + 6}" width="${plotW}" height="16" rx="3" fill="#f1f5f9" />` +
        `<rect x="${x1.toFixed(1)}" y="${y + 6}" width="${barW.toFixed(1)}" height="16" rx="3" fill="${fill}" />` +
        `<text x="${labelW + plotW + 10}" y="${y + 18}" text-anchor="start" font-size="12" font-weight="600" fill="#0f172a"${fitSvgText(valueText, valueW - 14, 12)}>${escapeXml(valueText)}</text>`
      );
    })
    .join("");

  const safeTitle = clipSvgText(title, unit ? 500 : 600, 14);
  const caption = ["ntpo", chart.file || null].filter((p): p is string => Boolean(p)).join(" · ");

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${totalH}" width="${w}" height="${totalH}" role="img" aria-label="${escapeXml(title)}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif">` +
    `<rect x="0.5" y="0.5" width="${w - 1}" height="${totalH - 1}" rx="12" fill="#ffffff" stroke="#e2e8f0" />` +
    `<text x="20" y="28" font-size="14" font-weight="700" fill="#0f172a">${escapeXml(safeTitle)}</text>` +
    (unit
      ? `<text x="${w - 20}" y="28" text-anchor="end" font-size="12" fill="#64748b">${escapeXml(unit)}</text>`
      : "") +
    ticks +
    (scale.signed
      ? `<line x1="${zeroX.toFixed(1)}" y1="${topY - 4}" x2="${zeroX.toFixed(1)}" y2="${topY + chartH}" stroke="#94a3b8" stroke-width="1.2" />`
      : "") +
    rows +
    `<line x1="20" y1="${footerY - 10}" x2="${w - 20}" y2="${footerY - 10}" stroke="#f1f5f9" />` +
    `<text x="20" y="${footerY + 5}" font-size="11" fill="#64748b">${escapeXml(caption)}</text>` +
    `</svg>`
  );
}
