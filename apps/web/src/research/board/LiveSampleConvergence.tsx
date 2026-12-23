import type { ResearchLiveProgress } from "@ntpo/contracts";
import { formatNum } from "../study/studyStats";

function stats(values: ReadonlyArray<number>) {
  if (values.length === 0) return { mean: 0, sd: null as number | null };
  const mean = values.reduce((sum, n) => sum + n, 0) / values.length;
  if (values.length < 2) return { mean, sd: null as number | null };
  const variance = values.reduce((sum, n) => sum + (n - mean) ** 2, 0) / (values.length - 1);
  return { mean, sd: Math.sqrt(variance) };
}

export function LiveSampleConvergence({
  progress,
  unit,
  ko,
}: {
  readonly progress: ResearchLiveProgress;
  readonly unit: string;
  readonly ko: boolean;
}) {
  const base = progress.baselineSamples ?? [];
  const cond = progress.conditionSamples ?? [];
  if (base.length < 2 && cond.length < 2) return null;

  const all = [...base, ...cond];
  const minVal = Math.min(...all);
  const maxVal = Math.max(...all);
  const pad = (maxVal - minVal) * 0.16 || Math.abs(maxVal) * 0.1 || 1;
  const low = minVal - pad;
  const high = maxVal + pad;
  const span = high - low || 1;

  const count = Math.max(progress.totalSamples, base.length, cond.length, 2);
  const w = 360;
  const h = 92;
  const left = 46;
  const right = 14;
  const top = 12;
  const bottom = 22;
  const plotW = w - left - right;
  const plotH = h - top - bottom;
  const toX = (i: number) => left + (count <= 1 ? plotW / 2 : (i / (count - 1)) * plotW);
  const toY = (v: number) => top + plotH - ((v - low) / span) * plotH;

  const baseStats = stats(base);
  const condStats = stats(cond);
  const lineOf = (values: ReadonlyArray<number>) =>
    values
      .map((v, i) => `${i === 0 ? "M" : "L"}${toX(i).toFixed(1)},${toY(v).toFixed(1)}`)
      .join(" ");

  return (
    <figure
      data-live-convergence
      aria-label={ko ? "실시간 샘플 수렴 추이" : "Live sample convergence"}
      className="grid gap-1.5 rounded-md border border-border/70 bg-muted/20 p-3 tabular-nums"
    >
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2 text-meta">
        <span className="font-medium text-foreground">
          {ko ? "샘플 수렴 추이" : "Sample convergence"}
        </span>
        <span className="text-muted-foreground">
          {base.length >= 2 &&
            `${ko ? "기준" : "Base"} ${formatNum(baseStats.mean)}${baseStats.sd ? ` ±${formatNum(baseStats.sd)}` : ""}`}
          {base.length >= 2 && cond.length >= 2 && " · "}
          {cond.length >= 2 &&
            `${ko ? "실험" : "Exp"} ${formatNum(condStats.mean)}${condStats.sd ? ` ±${formatNum(condStats.sd)}` : ""}`}
          {unit ? ` ${unit}` : ""}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-auto w-full overflow-visible" role="img">
        <line
          x1={left}
          y1={toY(maxVal)}
          x2={w - right}
          y2={toY(maxVal)}
          strokeDasharray="2 3"
          className="stroke-border"
        />
        <line
          x1={left}
          y1={toY(minVal)}
          x2={w - right}
          y2={toY(minVal)}
          strokeDasharray="2 3"
          className="stroke-border"
        />
        <text
          x={left - 6}
          y={toY(maxVal) + 3}
          textAnchor="end"
          className="fill-muted-foreground text-3xs"
        >
          {formatNum(maxVal)}
        </text>
        <text
          x={left - 6}
          y={toY(minVal) + 3}
          textAnchor="end"
          className="fill-muted-foreground text-3xs"
        >
          {formatNum(minVal)}
        </text>
        {base.length >= 2 && (
          <g>
            <line
              x1={left}
              x2={w - right}
              y1={toY(baseStats.mean)}
              y2={toY(baseStats.mean)}
              strokeDasharray="4 3"
              className="stroke-muted-foreground/60"
            />
            <path
              d={lineOf(base)}
              fill="none"
              className="stroke-muted-foreground/75"
              strokeWidth={1.5}
            />
            {base.map((v, i) => (
              <circle
                // oxlint-disable-next-line react/no-array-index-key -- positional sample index
                key={`b-${i}`}
                data-sample-dot="baseline"
                cx={toX(i)}
                cy={toY(v)}
                r={3}
                className="fill-muted-foreground stroke-background"
                strokeWidth={1}
              >
                <title>
                  {ko ? "기준선" : "Baseline"} #{i + 1}: {formatNum(v)} {unit}
                </title>
              </circle>
            ))}
          </g>
        )}
        {cond.length >= 2 && (
          <g>
            <line
              x1={left}
              x2={w - right}
              y1={toY(condStats.mean)}
              y2={toY(condStats.mean)}
              strokeDasharray="4 3"
              className="stroke-info/60"
            />
            <path d={lineOf(cond)} fill="none" className="stroke-info" strokeWidth={2} />
            {cond.map((v, i) => (
              <circle
                // oxlint-disable-next-line react/no-array-index-key -- positional sample index
                key={`c-${i}`}
                data-sample-dot="condition"
                cx={toX(i)}
                cy={toY(v)}
                r={3.5}
                className="fill-info stroke-background"
                strokeWidth={1}
              >
                <title>
                  {ko ? "실험" : "Experiment"} #{i + 1}: {formatNum(v)} {unit}
                </title>
              </circle>
            ))}
          </g>
        )}
        {Array.from({ length: count }, (_, i) => (
          <text
            key={i}
            x={toX(i)}
            y={h - 6}
            textAnchor="middle"
            className="fill-muted-foreground text-3xs"
          >
            #{i + 1}
          </text>
        ))}
      </svg>
    </figure>
  );
}
