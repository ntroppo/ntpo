import { ChartNoAxesColumnIcon, CodeIcon, DownloadIcon } from "~/components/solar";
import { use, useRef, useState, type ReactNode } from "react";

import { cn } from "~/lib/utils";
import { useResearchLocale } from "~/research/i18n";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { MarkdownCodeBlock } from "./MarkdownCodeBlock";
import {
  buildChartSvgMarkup,
  computeBarDeltaPercent,
  formatCompactNumber,
  lineSpecToBarSpec,
  parseChartSpec,
  type BarChartSpec,
  type CompareChartSpec,
  type InlineChartSpec,
  type KpiChartSpec,
  type LineChartSpec,
} from "./markdownChartModel";
import { findRevealRef, MarkdownFindContext } from "./markdownFindContext";

const SERIES_STROKES = [
  "stroke-info",
  "stroke-success",
  "stroke-warning",
  "stroke-primary",
  "stroke-destructive",
  "stroke-muted-foreground",
] as const;

const SERIES_FILLS = [
  "bg-info",
  "bg-success",
  "bg-warning",
  "bg-primary",
  "bg-destructive",
  "bg-muted-foreground",
] as const;

const SERIES_DOT_FILLS = [
  "fill-info",
  "fill-success",
  "fill-warning",
  "fill-primary",
  "fill-destructive",
  "fill-muted-foreground",
] as const;

function downloadSvg(spec: InlineChartSpec) {
  const markup = buildChartSvgMarkup(spec);
  const blob = new Blob([markup], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  const slug = (spec.title ?? spec.kind)
    .toLowerCase()
    .replaceAll(/[^a-z0-9가-힣_-]+/g, "-")
    .replaceAll(/^-+|-+$/g, "");
  anchor.href = url;
  anchor.download = `ntpo-chart-${slug || spec.kind}.svg`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function makeStableKeys(labels: ReadonlyArray<string>): ReadonlyArray<string> {
  const counts = new Map<string, number>();
  return labels.map((label) => {
    const seen = counts.get(label) ?? 0;
    counts.set(label, seen + 1);
    return seen === 0 ? label : `${label}#${seen + 1}`;
  });
}

function BarChartCanvas({ spec }: { readonly spec: BarChartSpec }) {
  const maxVal = Math.max(...spec.items.map((item) => Math.abs(item.value)), 1e-9);
  const itemKeys = makeStableKeys(spec.items.map((item) => item.label));
  return (
    <div className="space-y-2.5" data-chart-kind="bar">
      {spec.items.map((item, idx) => {
        const ratio = Math.max(0, Math.min(100, (Math.abs(item.value) / maxVal) * 100));
        const delta =
          item.baseline !== undefined ? computeBarDeltaPercent(item.value, item.baseline) : null;
        return (
          <div key={itemKeys[idx]} className="group space-y-1">
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate text-sm text-foreground">{item.label}</span>
              <span className="flex shrink-0 items-center gap-2 text-xs tabular-nums">
                {delta !== null ? (
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 font-medium",
                      delta > 0
                        ? "bg-success/12 text-success"
                        : delta < 0
                          ? "bg-destructive/12 text-destructive"
                          : "bg-muted text-muted-foreground",
                    )}
                  >
                    {delta > 0 ? `+${delta.toFixed(1)}%` : `${delta.toFixed(1)}%`}
                  </span>
                ) : null}
                <span className="font-semibold text-foreground">
                  {formatCompactNumber(item.value, spec.unit)}
                </span>
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted/70">
              <div
                className="h-full rounded-full bg-info transition-all duration-200 group-hover:opacity-85"
                style={{ width: `${ratio}%` }}
              />
            </div>
            {item.note ? <p className="text-xs text-muted-foreground">{item.note}</p> : null}
          </div>
        );
      })}
    </div>
  );
}

function LineChartCanvas({
  spec,
  ko,
}: {
  readonly spec: LineChartSpec;
  readonly ko: boolean;
}) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const svgWidth = 600;
  const svgHeight = 208;
  const padLeft = 56;
  const padRight = 18;
  const padTop = 14;
  const padBottom = 30;
  const plotWidth = svgWidth - padLeft - padRight;
  const plotHeight = svgHeight - padTop - padBottom;
  const plotBottom = padTop + plotHeight;

  const allValues = spec.series.flatMap((s) => s.values);
  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues);
  const span = rawMax - rawMin || 1;
  const min = rawMin - span * 0.08;
  const max = rawMax + span * 0.08;
  const range = max - min || 1;
  const xStep = spec.labels.length > 1 ? plotWidth / (spec.labels.length - 1) : 0;
  const yFor = (val: number) => plotBottom - ((val - min) / range) * plotHeight;
  const xFor = (idx: number) => padLeft + idx * xStep;

  const activeIdx = hoverIndex;
  const tickStep = spec.labels.length > 8 ? Math.ceil(spec.labels.length / 6) : 1;
  const labelKeys = makeStableKeys(spec.labels);

  return (
    <div className="space-y-2.5" data-chart-kind="line">
      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="h-auto w-full min-w-72"
          role="img"
          aria-label={spec.title ?? (ko ? "선형 차트" : "Line chart")}
          onMouseLeave={() => setHoverIndex(null)}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = plotBottom - ratio * plotHeight;
            const value = min + ratio * range;
            return (
              <g key={ratio}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={svgWidth - padRight}
                  y2={y}
                  className="stroke-border/80"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-muted-foreground text-xs tabular-nums"
                >
                  {formatCompactNumber(value, spec.unit)}
                </text>
              </g>
            );
          })}

          {activeIdx !== null ? (
            <line
              x1={xFor(activeIdx)}
              y1={padTop}
              x2={xFor(activeIdx)}
              y2={plotBottom}
              className="stroke-foreground/25"
              strokeWidth={1}
            />
          ) : null}

          {spec.series.map((s, sIdx) => {
            const strokeClass = SERIES_STROKES[sIdx % SERIES_STROKES.length] ?? SERIES_STROKES[0];
            const dotClass = SERIES_DOT_FILLS[sIdx % SERIES_DOT_FILLS.length] ?? SERIES_DOT_FILLS[0];
            const pts = s.values.map((v, idx) => `${xFor(idx).toFixed(1)},${yFor(v).toFixed(1)}`).join(" ");
            return (
              <g key={s.name}>
                <polyline
                  fill="none"
                  className={strokeClass}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={pts}
                />
                {s.values.map((v, idx) => {
                  const isActive = activeIdx === idx;
                  return (
                    <circle
                      key={`${s.name}:${labelKeys[idx]}`}
                      cx={xFor(idx)}
                      cy={yFor(v)}
                      r={isActive ? 4 : 2.5}
                      className={cn(dotClass, isActive ? "opacity-100" : "opacity-80")}
                    />
                  );
                })}
              </g>
            );
          })}

          {spec.labels.map((label, idx) => {
            const showLabel =
              idx === 0 || idx === spec.labels.length - 1 || idx % tickStep === 0;
            const zoneWidth = spec.labels.length > 1 ? plotWidth / (spec.labels.length - 1) : plotWidth;
            return (
              <g key={labelKeys[idx]}>
                {showLabel ? (
                  <text
                    x={xFor(idx)}
                    y={plotBottom + 18}
                    textAnchor="middle"
                    className="fill-muted-foreground text-xs"
                  >
                    {label.length > 12 ? `${label.slice(0, 12)}…` : label}
                  </text>
                ) : null}
                <rect
                  x={Math.max(padLeft, xFor(idx) - zoneWidth / 2)}
                  y={padTop}
                  width={Math.min(plotWidth, zoneWidth)}
                  height={plotHeight}
                  fill="transparent"
                  onMouseEnter={() => setHoverIndex(idx)}
                />
              </g>
            );
          })}
        </svg>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t border-border/50 pt-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          {spec.series.map((s, sIdx) => {
            const swatch = SERIES_FILLS[sIdx % SERIES_FILLS.length] ?? SERIES_FILLS[0];
            const hoveredVal = activeIdx !== null ? s.values[activeIdx] : undefined;
            return (
              <span key={s.name} className="inline-flex items-center gap-1.5 text-muted-foreground">
                <span aria-hidden className={cn("size-2 rounded-full", swatch)} />
                <span className="font-medium text-foreground/90">{s.name}</span>
                {hoveredVal !== undefined ? (
                  <span className="tabular-nums text-foreground">
                    {formatCompactNumber(hoveredVal, spec.unit)}
                  </span>
                ) : null}
              </span>
            );
          })}
        </div>
        {activeIdx !== null && spec.labels[activeIdx] ? (
          <span className="font-medium text-muted-foreground tabular-nums">
            {spec.labels[activeIdx]}
          </span>
        ) : (
          <span className="text-muted-foreground">
            {ko ? "점 위에 마우스를 올려 수치 확인" : "Hover to inspect values"}
          </span>
        )}
      </div>
    </div>
  );
}

function KpiGridCanvas({ spec }: { readonly spec: KpiChartSpec }) {
  const itemKeys = makeStableKeys(spec.items.map((item) => item.label));
  return (
    <div
      data-chart-kind="kpi"
      className="grid grid-cols-1 divide-y divide-border/60 @sm/chat-lane:grid-cols-2 @sm/chat-lane:gap-x-6 @sm/chat-lane:gap-y-3 @sm/chat-lane:divide-y-0 @md/chat-lane:grid-cols-3"
    >
      {spec.items.map((item, idx) => (
        <div
          key={itemKeys[idx]}
          className="flex flex-col gap-1 py-2.5 pr-4 @sm/chat-lane:py-1"
        >
          <span className="text-xs text-muted-foreground">{item.label}</span>
          <span className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
            {item.value}
          </span>
          {item.delta ? (
            <span
              className={cn(
                "w-fit rounded-full px-1.5 py-0.5 text-xs font-medium tabular-nums",
                item.tone === "positive"
                  ? "bg-success/12 text-success"
                  : item.tone === "negative"
                    ? "bg-destructive/12 text-destructive"
                    : "bg-muted text-muted-foreground",
              )}
            >
              {item.delta}
            </span>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function CompareChartCanvas({
  spec,
  ko,
}: {
  readonly spec: CompareChartSpec;
  readonly ko: boolean;
}) {
  const itemKeys = makeStableKeys(spec.items.map((item) => item.label));
  return (
    <div data-chart-kind="compare" className="space-y-2.5">
      <div className="grid grid-cols-12 gap-2 border-b border-border/60 pb-1.5 text-xs font-medium text-muted-foreground">
        <span className="col-span-4">{ko ? "항목" : "Metric"}</span>
        <span className="col-span-3 text-right">{spec.beforeLabel ?? (ko ? "이전" : "Before")}</span>
        <span className="col-span-3 text-right">{spec.afterLabel ?? (ko ? "개선" : "After")}</span>
        <span className="col-span-2 text-right">{ko ? "변화" : "Delta"}</span>
      </div>
      <div className="divide-y divide-border/50">
        {spec.items.map((item, idx) => (
          <div
            key={itemKeys[idx]}
            className="grid grid-cols-12 items-center gap-2 py-2 text-sm"
          >
            <span className="col-span-4 min-w-0 truncate text-foreground">{item.label}</span>
            <span className="col-span-3 text-right text-muted-foreground tabular-nums">
              {item.before}
            </span>
            <span className="col-span-3 text-right font-semibold text-foreground tabular-nums">
              {item.after}
            </span>
            <span className="col-span-2 flex justify-end">
              {item.delta ? (
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-xs font-medium tabular-nums",
                    item.tone === "positive"
                      ? "bg-success/12 text-success"
                      : item.tone === "negative"
                        ? "bg-destructive/12 text-destructive"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  {item.delta}
                </span>
              ) : null}
            </span>
          </div>
        ))}
      </div>
      {spec.summary ? (
        <p className="border-t border-border/50 pt-2 text-reading text-muted-foreground break-keep">
          {spec.summary}
        </p>
      ) : null}
    </div>
  );
}

export function InlineChartView({
  spec,
  showExport = true,
  className,
}: {
  readonly spec: InlineChartSpec;
  readonly showExport?: boolean | undefined;
  readonly className?: string | undefined;
}) {
  const ko = useResearchLocale() === "ko";
  const [lineAsBar, setLineAsBar] = useState(false);

  const canSwitchMode = spec.kind === "line";
  const exportLabel = ko ? "SVG 저장" : "Save SVG";
  const activeSpec: InlineChartSpec =
    spec.kind === "line" && lineAsBar ? lineSpecToBarSpec(spec) : spec;

  return (
    <div
      data-inline-chart
      className={cn("space-y-3 px-3.5 py-3 text-start", className)}
    >
      {(spec.title || spec.subtitle || canSwitchMode || showExport) && (
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 space-y-0.5">
            {spec.title ? (
              <p className="truncate text-section font-semibold text-foreground">{spec.title}</p>
            ) : null}
            {spec.subtitle ? (
              <p className="text-xs text-muted-foreground">{spec.subtitle}</p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {canSwitchMode ? (
              <div
                role="group"
                aria-label={ko ? "차트 형식 전환" : "Chart style"}
                className="inline-flex items-center rounded-md border border-border/70 bg-background/60 p-0.5 text-xs"
              >
                <button
                  type="button"
                  onClick={() => setLineAsBar(false)}
                  aria-pressed={!lineAsBar}
                  className={cn(
                    "cursor-pointer rounded-sm px-2 py-0.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                    !lineAsBar
                      ? "bg-secondary font-medium text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {ko ? "선형" : "Line"}
                </button>
                <button
                  type="button"
                  onClick={() => setLineAsBar(true)}
                  aria-pressed={lineAsBar}
                  className={cn(
                    "cursor-pointer rounded-sm px-2 py-0.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                    lineAsBar
                      ? "bg-secondary font-medium text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {ko ? "막대" : "Bar"}
                </button>
              </div>
            ) : null}
            {showExport ? (
              <Button
                type="button"
                variant="ghost-muted"
                size="xs"
                onClick={() => downloadSvg(activeSpec)}
                aria-label={exportLabel}
              >
                <DownloadIcon aria-hidden className="size-3" />
                <span>{exportLabel}</span>
              </Button>
            ) : null}
          </div>
        </div>
      )}

      {activeSpec.kind === "bar" ? (
        <BarChartCanvas spec={activeSpec} />
      ) : activeSpec.kind === "line" ? (
        <LineChartCanvas spec={activeSpec} ko={ko} />
      ) : activeSpec.kind === "compare" ? (
        <CompareChartCanvas spec={activeSpec} ko={ko} />
      ) : (
        <KpiGridCanvas spec={activeSpec} />
      )}
    </div>
  );
}

export function MarkdownChartBlock({
  code,
  language,
  fenceTitle,
  theme,
  isStreaming,
  children,
}: {
  readonly code: string;
  readonly language: string;
  readonly fenceTitle: string | null;
  readonly theme: "light" | "dark";
  readonly isStreaming: boolean;
  readonly children: ReactNode;
}) {
  const ko = useResearchLocale() === "ko";
  const [showCode, setShowCode] = useState(false);
  const refocusToggle = useRef(false);
  const focusReplacementToggle = (button: HTMLButtonElement | null) => {
    if (!button || !refocusToggle.current) return;
    refocusToggle.current = false;
    button.focus();
  };
  const searching = use(MarkdownFindContext);
  const revealSource = () => setShowCode(true);
  const sourceRevealRef = findRevealRef(revealSource);

  const spec = !isStreaming ? parseChartSpec(code) : null;
  const showChart = !showCode && !isStreaming && spec !== null;
  const toggleLabel = showCode
    ? ko
      ? "차트 보기"
      : "Show chart"
    : ko
      ? "코드 보기"
      : "Show code";

  return (
    <MarkdownCodeBlock
      code={code}
      language={language}
      fenceTitle={fenceTitle}
      theme={theme}
      isStreaming={isStreaming}
      canWrap={!showChart}
      diagram={showChart}
      viewToggle={
        spec === null || isStreaming ? null : (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  ref={focusReplacementToggle}
                  type="button"
                  variant="ghost-muted"
                  size="icon-xs"
                  onClick={() => {
                    refocusToggle.current = true;
                    setShowCode((value) => !value);
                  }}
                  aria-label={toggleLabel}
                />
              }
            >
              {showCode ? (
                <ChartNoAxesColumnIcon className="size-3" />
              ) : (
                <CodeIcon className="size-3" />
              )}
            </TooltipTrigger>
            <TooltipPopup side="top">{toggleLabel}</TooltipPopup>
          </Tooltip>
        )
      }
    >
      {showChart && spec !== null ? (
        <>
          <InlineChartView spec={spec} />
          {searching ? (
            <pre ref={sourceRevealRef} hidden aria-hidden>
              {code}
            </pre>
          ) : null}
        </>
      ) : (
        children
      )}
    </MarkdownCodeBlock>
  );
}
