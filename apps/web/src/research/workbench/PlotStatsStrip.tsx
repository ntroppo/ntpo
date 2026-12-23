import { shortMeasure } from "./tableMeasures";
import { tr } from "./translations";

export interface ValueDistribution {
  readonly count: number;
  readonly min: number;
  readonly median: number;
  readonly mean: number;
  readonly stdDev: number | null;
  readonly max: number;
}

export function summarizeValues(values: ReadonlyArray<number>): ValueDistribution | null {
  const finite = values.filter((v) => Number.isFinite(v));
  const count = finite.length;
  if (count === 0) return null;
  const sorted = [...finite].toSorted((a, b) => a - b);
  const min = sorted[0] ?? 0;
  const max = sorted.at(-1) ?? 0;
  const mid = Math.floor(count / 2);
  const median =
    count % 2 === 1 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
  const mean = finite.reduce((sum, v) => sum + v, 0) / count;
  const stdDev =
    count >= 2
      ? Math.sqrt(finite.reduce((sum, v) => sum + (v - mean) * (v - mean), 0) / (count - 1))
      : null;
  return { count, min, median, mean, stdDev, max };
}

/** Rounds to the given significant digits, but never the digits before the decimal point. */
export function roundMeasure(value: number, digits: number): number {
  return Math.abs(value) >= 10 ** digits ? Math.round(value) : Number(value.toPrecision(digits));
}

export function PlotStatsStrip({
  values,
  unit = "",
}: {
  readonly values: ReadonlyArray<number>;
  readonly unit?: string | undefined;
}) {
  const stats = summarizeValues(values);
  if (!stats) return null;
  const suffix = unit ? (unit === "%" ? "%" : ` ${unit}`) : "";
  const fmt = (n: number) => `${shortMeasure(String(roundMeasure(n, 5)))}${suffix}`;
  const sdPart =
    stats.stdDev !== null && stats.stdDev > 0
      ? ` ± ${shortMeasure(String(roundMeasure(stats.stdDev, 3)))}`
      : "";
  return (
    <dl
      data-review="plot-stats"
      className="mx-auto mt-2 flex w-full max-w-xl flex-wrap items-center gap-x-4 gap-y-1 border-t border-border/60 pt-2 text-meta tabular-nums text-muted-foreground"
    >
      <div className="flex items-baseline gap-1">
        <dt>n</dt>
        <dd className="font-medium text-foreground">{stats.count}</dd>
      </div>
      <div className="flex items-baseline gap-1">
        <dt>{tr("최솟값")}</dt>
        <dd className="font-medium text-foreground">{fmt(stats.min)}</dd>
      </div>
      <div className="flex items-baseline gap-1">
        <dt>{tr("중앙값")}</dt>
        <dd className="font-medium text-foreground">{fmt(stats.median)}</dd>
      </div>
      <div className="flex items-baseline gap-1">
        <dt>{tr("평균")}</dt>
        <dd className="font-medium text-foreground">
          {shortMeasure(String(roundMeasure(stats.mean, 5)))}
          {sdPart}
          {suffix}
        </dd>
      </div>
      <div className="flex items-baseline gap-1">
        <dt>{tr("최댓값")}</dt>
        <dd className="font-medium text-foreground">{fmt(stats.max)}</dd>
      </div>
    </dl>
  );
}
