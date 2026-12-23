import type { ResearchStudyRun } from "@ntpo/contracts";
import { useState, type KeyboardEvent } from "react";
import { observeResize } from "~/lib/observeResize";

export interface BarDatum {
  readonly label: string;
  readonly value: number;
  readonly stdDev?: number | null;
  readonly accent?: boolean;
}

function activate(event: KeyboardEvent, action: () => void) {
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  action();
}
const pickable =
  "cursor-pointer outline-none hover:opacity-80 focus-visible:outline-2 focus-visible:outline-ring";

function formatNum(value: number): string {
  if (!Number.isFinite(value)) return "-";
  const abs = Math.abs(value);
  if (abs >= 1000) return value.toFixed(1);
  if (abs >= 10) return Number(value.toFixed(2)).toString();
  return Number(value.toPrecision(4)).toString();
}

export function StudyBarComparisonSvg({
  metric,
  unit,
  bars,
  lowerIsBetter,
  ko,
  board = false,
  onSelect,
}: {
  readonly metric: string;
  readonly unit: string;
  readonly bars: ReadonlyArray<BarDatum>;
  readonly lowerIsBetter?: boolean;
  readonly board?: boolean;
  readonly ko: boolean;
  readonly onSelect?: ((index: number) => void) | undefined;
}) {
  const source = ko ? "출처 보기" : "Open source";
  if (bars.length === 0) return null;
  const lows = bars.map((b) => b.value - (b.stdDev ?? 0));
  const highs = bars.map((b) => b.value + (b.stdDev ?? 0));
  const domainMin = Math.min(0, ...lows);
  const domainMax = Math.max(0, ...highs);
  if (board) {
    const scale = Math.max(Math.abs(domainMin), Math.abs(domainMax)) || 1;
    const low = domainMin / scale;
    const span = domainMax / scale - low || 1;
    const x = (value: number) => ((value / scale - low) / span) * 100;
    return (
      <figure
        aria-label={ko ? "측정값 비교 차트" : "Measured comparison chart"}
        className="@container/comparison my-4 grid gap-3 tabular-nums"
      >
        <figcaption className="sr-only">
          {metric} ({unit})
        </figcaption>
        {bars.map((bar, index) => (
          <div
            key={bar.accent ? "condition" : "baseline"}
            className={
              "grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-sm @sm/comparison:grid-cols-[7rem_minmax(0,1fr)_6rem]" +
              (onSelect ? " rounded-sm " + pickable : "")
            }
            {...(onSelect && {
              role: "button",
              tabIndex: 0,
              title: source,
              "aria-label": `${bar.label} · ${bar.value} ${unit} · ${source}`,
              onClick: () => onSelect(index),
              onKeyDown: (event: KeyboardEvent) => activate(event, () => onSelect(index)),
            })}
          >
            <span>{bar.label}</span>
            <svg
              aria-hidden
              className="col-span-2 row-start-2 h-3.5 w-full @sm/comparison:col-span-1 @sm/comparison:col-start-2 @sm/comparison:row-start-1"
            >
              <rect width="100%" height="100%" rx="3" className="fill-muted/60" />
              <rect
                x={x(Math.min(0, bar.value)) + "%"}
                width={Math.abs(x(bar.value) - x(0)) + "%"}
                height="100%"
                rx="3"
                className={bar.accent ? "fill-info" : "fill-muted-foreground/45"}
              />
              {low < 0 && (
                <line
                  x1={x(0) + "%"}
                  x2={x(0) + "%"}
                  y2="100%"
                  className="stroke-muted-foreground"
                />
              )}
            </svg>
            <span className="text-end font-semibold">
              {bar.value} {unit}
            </span>
          </div>
        ))}
      </figure>
    );
  }
  const span = domainMax - domainMin || 1;
  const width = 420;
  const labelW = 104;
  const valueW = 84;
  const plotW = width - labelW - valueW;
  const rowH = 30;
  const padTop = 10;
  const height = padTop + bars.length * rowH + 14;
  const toX = (v: number) => labelW + ((v - domainMin) / span) * plotW;
  const zeroX = toX(0);

  const baseline = bars[0]?.value;
  const condition = bars[1]?.value;
  const pct =
    baseline != null && condition != null && baseline !== 0
      ? ((condition - baseline) / Math.abs(baseline)) * 100
      : null;
  const improved =
    baseline != null && condition != null && baseline !== condition
      ? lowerIsBetter !== undefined
        ? condition < baseline === lowerIsBetter
        : undefined
      : undefined;

  return (
    <figure
      aria-label={ko ? "측정값 비교 차트" : "Measured comparison chart"}
      className="my-3 py-2 tabular-nums"
    >
      <figcaption className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2 text-meta">
        <span className="font-semibold text-foreground">
          {metric} {unit ? `(${unit})` : ""}
        </span>
        {pct !== null && Number.isFinite(pct) ? (
          <span
            className={
              improved === true
                ? "font-medium text-success-foreground"
                : improved === false
                  ? "font-medium text-destructive-foreground"
                  : "text-muted-foreground"
            }
          >
            {pct > 0 ? "+" : ""}
            {pct.toFixed(1)}%
          </span>
        ) : null}
      </figcaption>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full overflow-visible"
        role={onSelect ? "group" : "img"}
        aria-label={`${metric} (${unit})`}
      >
        <line
          x1={zeroX}
          y1={4}
          x2={zeroX}
          y2={height - 8}
          className="stroke-border"
          strokeWidth={1}
        />
        {bars.map((bar, index) => {
          const y = padTop + index * rowH;
          const x1 = toX(Math.min(0, bar.value));
          const x2 = toX(Math.max(0, bar.value));
          const barW = Math.max(2, x2 - x1);
          const midY = y + 9;
          const sd = bar.stdDev ?? null;
          const labelText = bar.label.length > 14 ? bar.label.slice(0, 13) + "…" : bar.label;
          return (
            <g
              key={`${bar.accent ? "exp" : "base"}-${bar.label}`}
              {...(onSelect && {
                role: "button",
                tabIndex: 0,
                className: pickable,
                "aria-label": `${bar.label} · ${formatNum(bar.value)} ${unit} · ${source}`,
                onClick: () => onSelect(index),
                onKeyDown: (event: KeyboardEvent) => activate(event, () => onSelect(index)),
              })}
            >
              <title>
                {bar.label}: {formatNum(bar.value)} {unit}
                {sd !== null ? ` (±${formatNum(sd)})` : ""}
              </title>
              <text
                x={labelW - 8}
                y={midY + 4}
                textAnchor="end"
                className="fill-muted-foreground text-2xs"
              >
                {labelText}
              </text>
              <rect
                x={labelW}
                y={y + 2}
                width={plotW}
                height={14}
                rx={3}
                className="fill-muted/50"
              />
              <rect
                x={x1}
                y={y + 2}
                width={barW}
                height={14}
                rx={3}
                className={bar.accent ? "fill-info" : "fill-muted-foreground/45"}
              />
              {sd !== null && sd > 0 ? (
                <g className="stroke-foreground" strokeWidth={1.25}>
                  <line x1={toX(bar.value - sd)} y1={midY} x2={toX(bar.value + sd)} y2={midY} />
                  <line
                    x1={toX(bar.value - sd)}
                    y1={midY - 4}
                    x2={toX(bar.value - sd)}
                    y2={midY + 4}
                  />
                  <line
                    x1={toX(bar.value + sd)}
                    y1={midY - 4}
                    x2={toX(bar.value + sd)}
                    y2={midY + 4}
                  />
                </g>
              ) : null}
              <text
                x={labelW + plotW + 8}
                y={midY + 4}
                textAnchor="start"
                className="fill-foreground text-2xs font-semibold"
              >
                {formatNum(bar.value)}
                {sd !== null ? ` ±${formatNum(sd)}` : ""}
              </text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

export function StudyProgressionSvg({
  runs,
  activeRunId,
  metric,
  unit,
  ko,
  board = false,
  onSelectRun,
}: {
  readonly board?: boolean;
  readonly onSelectRun?: ((run: ResearchStudyRun) => void) | undefined;
  readonly runs: ReadonlyArray<ResearchStudyRun>;
  readonly activeRunId: string;
  readonly metric: string;
  readonly unit: string;
  readonly ko: boolean;
}) {
  // Match SVG coordinates to the board width so text stays legible in split views.
  const [measured, setMeasured] = useState(420);
  const measure = (node: HTMLElement | null) => {
    if (!node) return;
    return observeResize(node, ([entry]) => {
      if (entry && entry.contentRect.width > 0) setMeasured(entry.contentRect.width);
    });
  };
  const ordered = runs
    .filter((r) => r.baselineValue != null || r.conditionValue != null)
    .toSorted((a, b) => a.startedAt - b.startedAt);
  if (ordered.length < 2) return null;

  const allVals = ordered.flatMap((r) =>
    [r.baselineValue, r.conditionValue].filter((v): v is number => v != null && Number.isFinite(v)),
  );
  if (allVals.length === 0) return null;

  const rawMin = Math.min(...allVals);
  const rawMax = Math.max(...allVals);
  const pad = (rawMax - rawMin) * 0.12 || Math.abs(rawMax) * 0.1 || 1;
  const minY = rawMin - pad;
  const maxY = rawMax + pad;
  const spanY = maxY - minY || 1;

  const width = board ? measured : 420;
  const height = board ? 180 : 148;
  const left = board && Math.max(formatNum(rawMin).length, formatNum(rawMax).length) > 4 ? 76 : 48;
  const right = board ? 24 : 18;
  const top = 14;
  const bottom = 26;
  const plotW = width - left - right;
  const plotH = height - top - bottom;
  const toX = (i: number) =>
    left + (ordered.length === 1 ? plotW / 2 : (i / (ordered.length - 1)) * plotW);
  const toY = (v: number) => top + plotH - ((v - minY) / spanY) * plotH;

  const linePath = (pick: (r: ResearchStudyRun) => number | null) => {
    const pts: string[] = [];
    for (let i = 0; i < ordered.length; i++) {
      const item = ordered[i];
      if (!item) continue;
      const v = pick(item);
      if (v === null) continue;
      pts.push(`${pts.length === 0 ? "M" : "L"}${toX(i).toFixed(1)},${toY(v).toFixed(1)}`);
    }
    return pts.join(" ");
  };

  const basePath = linePath((r) => r.baselineValue);
  const condPath = linePath((r) => r.conditionValue);
  const ticks = [
    { id: "min", value: rawMin },
    { id: "mid", value: (rawMin + rawMax) / 2 },
    { id: "max", value: rawMax },
  ];

  const every = board
    ? Math.max(1, Math.ceil(((ordered.length - 1) * 46) / Math.max(1, plotW)))
    : 1;
  return (
    <figure
      ref={board ? measure : undefined}
      aria-label={ko ? "라운드별 측정 추이" : "Multi-run metric progression"}
      className={board ? "mb-2 tabular-nums" : "my-3 py-2 tabular-nums"}
    >
      <figcaption className="mb-1 flex flex-wrap items-center justify-between gap-2 text-meta">
        <span className={board ? "text-reading font-semibold" : "font-semibold text-foreground"}>
          {ko ? (board ? "회차별 추이" : "실행 추이") : "Run progression"} · {metric}{" "}
          {unit ? `(${unit})` : ""}
        </span>
        <span
          className={
            board
              ? "flex items-center gap-3 text-detail text-muted-foreground"
              : "flex items-center gap-3 text-2xs text-muted-foreground"
          }
        >
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-muted-foreground/60" />
            {ko ? (board ? "기준선" : "기준") : "Baseline"}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-info" />
            {ko ? "실험" : "Experiment"}
          </span>
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        height={board ? height : undefined}
        className={board ? "w-full" : "h-auto w-full"}
        role={onSelectRun ? "group" : "img"}
        aria-label={board ? metric + " (" + unit + ")" : undefined}
      >
        {ticks
          .filter((tick) => !board || rawMin !== rawMax || tick.id === "mid")
          .map((tick) => (
            <g key={tick.id}>
              <line
                x1={left}
                y1={toY(tick.value)}
                x2={width - right}
                y2={toY(tick.value)}
                className="stroke-border/60"
                strokeDasharray="2 3"
                strokeWidth={1}
              />
              <text
                x={left - 6}
                y={toY(tick.value) + 3}
                textAnchor="end"
                className={
                  board ? "fill-muted-foreground text-meta" : "fill-muted-foreground text-3xs"
                }
              >
                {board && formatNum(tick.value).length > 8
                  ? tick.value.toExponential(1)
                  : formatNum(tick.value)}
              </text>
            </g>
          ))}
        {basePath ? (
          <path
            d={basePath}
            fill="none"
            className="stroke-muted-foreground/60"
            strokeWidth={1.75}
            strokeDasharray="4 3"
          />
        ) : null}
        {condPath ? (
          <path d={condPath} fill="none" className="stroke-info" strokeWidth={2} />
        ) : null}
        {ordered.map((r, i) => {
          const x = toX(i);
          const active = r.runId === activeRunId;
          const last = ordered.length - 1;
          const round = board && ko ? i + 1 + "회" : "R" + (i + 1);
          return (
            <g
              key={r.runId}
              {...(onSelectRun && {
                role: "button",
                tabIndex: 0,
                className: pickable,
                "aria-label": `${round} · ${r.conditionLabel} · ${ko ? "실행 기록 보기" : "Open run record"}`,
                onClick: () => onSelectRun(r),
                onKeyDown: (event: KeyboardEvent) => activate(event, () => onSelectRun(r)),
              })}
            >
              {(i === 0 || i === last || (i % every === 0 && last - i >= every)) && (
                <text
                  x={x}
                  y={height - 8}
                  textAnchor="middle"
                  className={
                    (active ? "fill-foreground font-semibold " : "fill-muted-foreground ") +
                    (board ? "text-meta" : "text-3xs")
                  }
                >
                  {round}
                </text>
              )}
              {r.baselineValue != null ? (
                <circle
                  cx={x}
                  cy={toY(r.baselineValue)}
                  r={active ? 4 : 3}
                  className="fill-muted-foreground/60"
                >
                  <title>
                    {round} ({r.conditionLabel}) {board && ko ? "기준선" : "baseline"}:{" "}
                    {formatNum(r.baselineValue)} {unit}
                  </title>
                </circle>
              ) : null}
              {r.conditionValue != null ? (
                <circle
                  cx={x}
                  cy={toY(r.conditionValue)}
                  r={active ? 4.5 : 3.2}
                  className="fill-info"
                >
                  <title>
                    {round} ({r.conditionLabel}): {formatNum(r.conditionValue)} {unit}
                  </title>
                </circle>
              ) : null}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}
