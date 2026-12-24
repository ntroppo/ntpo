import type { ResearchStudyRun } from "@ntpo/contracts";
import { useState, type KeyboardEvent } from "react";
import { Badge } from "~/components/ui/badge";
import { observeResize } from "~/lib/observeResize";
import { DeltaBadge } from "./DeltaBadge";
import { StudyStatsSummary } from "./StudyStatsSummary";
import {
  changeLabel,
  formatNum,
  hasFailedCheck,
  jitter,
  measureText,
  reportsUnit,
  sampleMean,
  trendOf,
  trendWord,
} from "./studyStats";

export interface BarDatum {
  readonly label: string;
  readonly value: number;
  readonly stdDev?: number | null;
  readonly sampleCount?: number;
  readonly samples?: ReadonlyArray<number>;
  readonly accent?: boolean;
}

const pickable =
  "cursor-pointer outline-none hover:opacity-80 focus-visible:outline-2 focus-visible:outline-ring";
const focusable = "outline-none focus-visible:outline-2 focus-visible:outline-ring";

function useActiveMark() {
  const [hovered, setHovered] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const bind = (index: number, label: string, onSelect?: () => void) => ({
    role: onSelect ? "button" : "img",
    tabIndex: 0,
    "aria-label": label,
    onPointerEnter: () => setHovered(index),
    onPointerLeave: () => setHovered(null),
    onFocus: () => setFocused(index),
    onBlur: () => setFocused(null),
    ...(onSelect && {
      onClick: onSelect,
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onSelect();
      },
    }),
  });
  return { active: hovered ?? focused, bind };
}

const countOf = (bar: BarDatum) => bar.sampleCount ?? bar.samples?.length ?? 0;
const dotsOf = (bar: BarDatum) => (bar.samples && bar.samples.length >= 2 ? bar.samples : []);

function barDetail(bar: BarDatum, baseline: BarDatum | undefined, unit: string, ko: boolean) {
  const count = countOf(bar);
  // A report keeps at most 20 raw samples; a partial list has another mean and range.
  const samples = dotsOf(bar).length === count ? dotsOf(bar) : [];
  const value = measureText(samples.length ? sampleMean(samples) : bar.value, unit, bar.stdDev);
  const change =
    baseline && baseline !== bar ? changeLabel(baseline.value, bar.value, unit, ko) : null;
  return [
    bar.label,
    count >= 2 ? `n=${count}` : null,
    count >= 2 ? `${ko ? "평균" : "mean"} ${value}` : value,
    samples.length
      ? `${ko ? "범위" : "range"} ${formatNum(Math.min(...samples))}–${measureText(Math.max(...samples), unit)}`
      : null,
    change && (ko ? `기준 대비 ${change}` : `${change} vs baseline`),
  ]
    .filter(Boolean)
    .join(" · ");
}

function BarSpread({
  bar,
  x,
  mid,
  spread,
}: {
  readonly bar: BarDatum;
  readonly x: (value: number) => number | string;
  readonly mid: number;
  readonly spread: number;
}) {
  const sd = bar.stdDev ?? 0;
  const low = x(bar.value - sd);
  const high = x(bar.value + sd);
  const whisker = (
    <>
      <line x1={low} x2={high} y1={mid} y2={mid} />
      <line x1={low} x2={low} y1={mid - 4} y2={mid + 4} />
      <line x1={high} x2={high} y1={mid - 4} y2={mid + 4} />
    </>
  );
  return (
    <>
      {sd > 0 && (
        <g data-mark="whisker">
          <g className="stroke-card" strokeWidth={4} strokeLinecap="round">
            {whisker}
          </g>
          <g className="stroke-foreground" strokeWidth={1.5} strokeLinecap="round">
            {whisker}
          </g>
        </g>
      )}
      {dotsOf(bar).map((value, index) => (
        <circle
          // oxlint-disable-next-line react/no-array-index-key -- repeats are positional and may hold equal values
          key={index}
          data-mark="sample"
          cx={x(value)}
          cy={mid + jitter(index) * spread}
          r={2.75}
          className="fill-foreground stroke-card"
          strokeWidth={1.25}
        />
      ))}
    </>
  );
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
  const { active, bind } = useActiveMark();
  const [baseline, condition] = bars;
  if (!baseline) return null;
  const extents = bars.flatMap((bar) => [
    bar.value - (bar.stdDev ?? 0),
    bar.value + (bar.stdDev ?? 0),
    ...dotsOf(bar),
  ]);
  const domainMin = Math.min(0, ...extents);
  const domainMax = Math.max(0, ...extents);
  const details = bars.map((bar) => barDetail(bar, baseline, unit, ko));
  const mark = (index: number) =>
    bind(
      index,
      (details[index] ?? "") + (onSelect ? ` · ${ko ? "출처 보기" : "Open source"}` : ""),
      onSelect && (() => onSelect(index)),
    );
  const delta = condition && (
    <DeltaBadge
      from={baseline.value}
      to={condition.value}
      unit={unit}
      lowerIsBetter={lowerIsBetter}
      ko={ko}
    />
  );
  const readout = (
    <p data-readout className="min-h-9 text-meta text-muted-foreground @sm/comparison:min-h-4.5">
      {(active !== null && details[active]) ||
        (ko ? "막대를 가리키면 자세한 값이 보여요." : "Point to a bar for exact values.")}
    </p>
  );
  if (board) {
    const scale = Math.max(Math.abs(domainMin), Math.abs(domainMax)) || 1;
    const low = domainMin / scale;
    const span = domainMax / scale - low || 1;
    const x = (value: number) => ((value / scale - low) / span) * 100;
    const repeated = bars.some((bar) => (bar.stdDev ?? 0) > 0 || countOf(bar) >= 2);
    const columns = repeated
      ? "@sm/comparison:grid-cols-[9rem_minmax(0,1fr)_9rem]"
      : "@sm/comparison:grid-cols-[7rem_minmax(0,1fr)_6rem]";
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
            className={`grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-sm text-sm ${columns} ${onSelect ? pickable : focusable}`}
            {...mark(index)}
          >
            <span className="flex min-w-0 flex-wrap items-center gap-x-2">
              {bar.label}
              {countOf(bar) >= 2 && <Badge variant="secondary">n={countOf(bar)}</Badge>}
            </span>
            <svg
              aria-hidden
              className={`col-span-2 row-start-2 w-full overflow-visible @sm/comparison:col-span-1 @sm/comparison:col-start-2 @sm/comparison:row-start-1 ${repeated ? "h-6" : "h-3.5"}`}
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
              <BarSpread bar={bar} x={(value) => x(value) + "%"} mid={12} spread={17} />
            </svg>
            <span className="text-end font-semibold">
              {bar.stdDev ? measureText(bar.value, unit, bar.stdDev) : `${bar.value} ${unit}`}
            </span>
          </div>
        ))}
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <div className="min-w-0 flex-1">{readout}</div>
          {delta}
        </div>
        {condition && (
          <StudyStatsSummary
            baseline={{
              mean: baseline.value,
              stdDev: baseline.stdDev ?? null,
              n: countOf(baseline),
            }}
            condition={{
              mean: condition.value,
              stdDev: condition.stdDev ?? null,
              n: countOf(condition),
            }}
            unit={unit}
            ko={ko}
          />
        )}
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

  return (
    <figure
      aria-label={ko ? "측정값 비교 차트" : "Measured comparison chart"}
      className="@container/comparison my-3 py-2 tabular-nums"
    >
      <figcaption className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2 text-meta">
        <span className="font-semibold text-foreground">
          {metric} {unit ? `(${unit})` : ""}
        </span>
        {delta}
      </figcaption>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full overflow-visible"
        role="group"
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
          const midY = y + 9;
          const count = countOf(bar);
          return (
            <g
              key={`${bar.accent ? "exp" : "base"}-${bar.label}`}
              className={onSelect ? pickable : focusable}
              {...mark(index)}
            >
              <text
                x={labelW - 8}
                y={midY + 4}
                textAnchor="end"
                className="fill-muted-foreground text-2xs"
              >
                {bar.label.length > 14 ? bar.label.slice(0, 13) + "…" : bar.label}
              </text>
              {count >= 2 && (
                <text
                  x={labelW - 8}
                  y={midY + 15}
                  textAnchor="end"
                  className="fill-muted-foreground text-3xs"
                >
                  n={count}
                </text>
              )}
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
                width={Math.max(2, x2 - x1)}
                height={14}
                rx={3}
                className={bar.accent ? "fill-info" : "fill-muted-foreground/45"}
              />
              <BarSpread bar={bar} x={toX} mid={midY} spread={12} />
              <text
                x={labelW + plotW + 8}
                y={midY + 4}
                textAnchor="start"
                className="fill-foreground text-2xs font-semibold"
              >
                {measureText(bar.value, "", bar.stdDev)}
              </text>
            </g>
          );
        })}
      </svg>
      {readout}
      {condition && (
        <StudyStatsSummary
          baseline={{
            mean: baseline.value,
            stdDev: baseline.stdDev ?? null,
            n: countOf(baseline),
          }}
          condition={{
            mean: condition.value,
            stdDev: condition.stdDev ?? null,
            n: countOf(condition),
          }}
          unit={unit}
          ko={ko}
        />
      )}
    </figure>
  );
}

function formatRunTime(time: number, ko: boolean) {
  const date = new Date(time);
  if (!Number.isFinite(date.getTime())) return ko ? "시각 알 수 없음" : "Time unknown";
  return new Intl.DateTimeFormat(ko ? "ko-KR" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function StudyProgressionSvg({
  runs,
  activeRunId,
  metric,
  unit,
  lowerIsBetter,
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
  readonly lowerIsBetter?: boolean | undefined;
  readonly ko: boolean;
}) {
  // Match SVG coordinates to the board width so text stays legible in split views.
  const [measured, setMeasured] = useState(420);
  const { active, bind } = useActiveMark();
  const measure = (node: HTMLElement | null) => {
    if (!node) return;
    return observeResize(node, ([entry]) => {
      if (entry && entry.contentRect.width > 0) setMeasured(entry.contentRect.width);
    });
  };
  const ordered = runs
    .filter((r) => (r.baselineValue != null || r.conditionValue != null) && reportsUnit(r, unit))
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

  const reference = ordered.find((r) => r.status === "completed" && r.baselineValue != null);
  const referenceValue = reference?.baselineValue ?? null;
  const width = board ? measured : 420;
  const height = board ? 180 : 148;
  const left = board && Math.max(formatNum(rawMin).length, formatNum(rawMax).length) > 4 ? 76 : 48;
  const right = referenceValue === null ? (board ? 24 : 18) : ko ? 56 : 74;
  const top = 14;
  const bottom = 26;
  const plotW = width - left - right;
  const plotH = height - top - bottom;
  const step = plotW / (ordered.length - 1);
  const toX = (i: number) => left + i * step;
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
  const points = ordered.map((run, i) => {
    const { baselineValue: from, conditionValue: to } = run;
    const paired =
      from != null && to != null && run.status === "completed" && !hasFailedCheck(run.checks);
    const trend = paired ? trendOf(from, to, lowerIsBetter) : "neutral";
    const round = board && ko ? i + 1 + "회" : "R" + (i + 1);
    const value = (v: number | null) => (v == null ? (ko ? "없음" : "none") : formatNum(v));
    const change = paired ? changeLabel(from, to, unit, ko) : null;
    const word = trendWord(trend, ko);
    const detail = [
      round,
      run.conditionLabel,
      `${value(from)} → ${value(to)}${unit ? " " + unit : ""}`,
      change && word ? `${change} (${word})` : change,
      formatRunTime(run.startedAt, ko),
    ]
      .filter(Boolean)
      .join(" · ");
    return { run, trend, round, detail };
  });
  const legend = [
    { label: ko ? (board ? "기준선" : "기준") : "Baseline", dot: "bg-muted-foreground/60" },
    { label: ko ? "실험" : "Experiment", dot: "bg-info" },
    ...(["better", "worse"] as const).flatMap((trend) =>
      points.some((point) => point.trend === trend)
        ? [
            {
              label: ko ? (trend === "better" ? "개선" : "악화") : trendWord(trend, ko),
              dot: trend === "better" ? "bg-success" : "bg-destructive",
            },
          ]
        : [],
    ),
  ];
  return (
    <figure
      ref={board ? measure : undefined}
      aria-label={ko ? "라운드별 측정 추이" : "Multi-run metric progression"}
      className={"@container/comparison tabular-nums " + (board ? "mb-2" : "my-3 py-2")}
    >
      <figcaption className="mb-1 flex flex-wrap items-center justify-between gap-2 text-meta">
        <span className={board ? "text-reading font-semibold" : "font-semibold text-foreground"}>
          {ko ? (board ? "회차별 추이" : "실행 추이") : "Run progression"} · {metric}{" "}
          {unit ? `(${unit})` : ""}
        </span>
        <span
          className={
            board
              ? "flex flex-wrap items-center gap-x-3 text-detail text-muted-foreground"
              : "flex flex-wrap items-center gap-x-3 text-2xs text-muted-foreground"
          }
        >
          {legend.map((item) => (
            <span key={item.dot} className="inline-flex items-center gap-1">
              <span className={"inline-block h-2 w-2 rounded-full " + item.dot} />
              {item.label}
            </span>
          ))}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        height={board ? height : undefined}
        className={board ? "w-full" : "h-auto w-full"}
        role="group"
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
                {formatNum(tick.value).length > 8
                  ? tick.value.toExponential(1)
                  : formatNum(tick.value)}
              </text>
            </g>
          ))}
        {referenceValue !== null && (
          <g data-mark="baseline-reference">
            <line
              x1={left}
              x2={width - right}
              y1={toY(referenceValue)}
              y2={toY(referenceValue)}
              className="stroke-muted-foreground"
              strokeDasharray="6 4"
              strokeWidth={1}
            />
            <text
              x={width - right + 12}
              y={toY(referenceValue) + 4}
              className={
                board ? "fill-muted-foreground text-meta" : "fill-muted-foreground text-3xs"
              }
            >
              {ko ? "기준" : "Baseline"}
            </text>
          </g>
        )}
        {basePath ? (
          <path
            d={basePath}
            fill="none"
            className="stroke-muted-foreground/60"
            strokeWidth={1.75}
          />
        ) : null}
        {condPath ? (
          <path d={condPath} fill="none" className="stroke-info" strokeWidth={2} />
        ) : null}
        {points.map(({ run, trend, round, detail }, i) => {
          const x = toX(i);
          const current = run.runId === activeRunId;
          const last = ordered.length - 1;
          const hit = Math.min(step, 48);
          return (
            <g
              key={run.runId}
              className={onSelectRun ? pickable : focusable}
              {...bind(
                i,
                detail + (onSelectRun ? ` · ${ko ? "실행 기록 보기" : "Open run record"}` : ""),
                onSelectRun && (() => onSelectRun(run)),
              )}
            >
              <rect
                x={x - hit / 2}
                y={top}
                width={hit}
                height={plotH}
                className={active === i ? "fill-muted-foreground/10" : "fill-transparent"}
              />
              {(i === 0 || i === last || (i % every === 0 && last - i >= every)) && (
                <text
                  x={x}
                  y={height - 8}
                  textAnchor="middle"
                  className={
                    (current ? "fill-foreground font-semibold " : "fill-muted-foreground ") +
                    (board ? "text-meta" : "text-3xs")
                  }
                >
                  {round}
                </text>
              )}
              {run.baselineValue != null ? (
                <circle
                  cx={x}
                  cy={toY(run.baselineValue)}
                  r={current ? 4 : 3}
                  className="fill-muted-foreground/60"
                />
              ) : null}
              {run.conditionValue != null ? (
                <circle
                  data-trend={trend}
                  cx={x}
                  cy={toY(run.conditionValue)}
                  r={current ? 4.5 : 3.5}
                  strokeWidth={1}
                  className={
                    trend === "better"
                      ? "fill-success stroke-background"
                      : trend === "worse"
                        ? "fill-destructive stroke-background"
                        : run.status === "completed"
                          ? "fill-info stroke-background"
                          : "fill-background stroke-info"
                  }
                />
              ) : null}
            </g>
          );
        })}
      </svg>
      <p data-readout className="min-h-9 text-meta text-muted-foreground @sm/comparison:min-h-4.5">
        {(active !== null && points[active]?.detail) ||
          (ko ? "회차를 가리키면 자세한 값이 보여요." : "Point to a run for exact values.")}
      </p>
    </figure>
  );
}
