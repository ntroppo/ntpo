import { computeWelchComparison, formatPValue, type EffectMagnitude } from "./studyInference";
import { formatNum } from "./studyStats";

const magnitudeLabel: Record<EffectMagnitude, readonly [string, string]> = {
  negligible: ["negligible", "미미함"],
  small: ["small", "작음"],
  medium: ["medium", "중간"],
  large: ["large", "큼"],
};

function formatSigned(value: number, unit: string): string {
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  const mag = formatNum(Math.abs(value));
  if (!unit) return `${sign}${mag}`;
  return unit === "%" ? `${sign}${mag}%p` : `${sign}${mag} ${unit}`;
}

export function StudyStatsSummary({
  baseline,
  condition,
  unit,
  ko,
}: {
  readonly baseline: { readonly mean: number; readonly stdDev: number | null; readonly n: number };
  readonly condition: { readonly mean: number; readonly stdDev: number | null; readonly n: number };
  readonly unit: string;
  readonly ko: boolean;
}) {
  const stats = computeWelchComparison(baseline, condition);
  // Identical repeats leave no variance, so a p-value or an interval would be made up.
  if (!stats || stats.se === 0) return null;

  const ciExcludesZero = stats.ciLow > 0 || stats.ciHigh < 0;
  const pText = formatPValue(stats.pValue);
  const gText = stats.hedgesG !== null ? Math.abs(stats.hedgesG).toFixed(2) : null;
  const magText = stats.magnitude ? magnitudeLabel[stats.magnitude][ko ? 1 : 0] : null;

  return (
    <div
      data-study="stats-summary"
      role="group"
      aria-label={ko ? "통계 신뢰 지표" : "Statistical confidence summary"}
      className="mt-1 space-y-1 rounded-lg border border-border/70 bg-muted/20 px-3 py-2 text-meta tabular-nums"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground">
        <span>
          95% CI{" "}
          <strong className={ciExcludesZero ? "font-semibold text-foreground" : "font-medium"}>
            {formatSigned(stats.ciLow, unit)} ~ {formatSigned(stats.ciHigh, unit)}
          </strong>
        </span>
        <span>
          Welch p{" "}
          <strong className={stats.pValue < 0.05 ? "font-semibold text-foreground" : "font-medium"}>
            {pText}
          </strong>{" "}
          <span>(df={stats.df.toFixed(1)})</span>
        </span>
        {gText && (
          <span>
            Hedges&apos; g <strong className="font-semibold text-foreground">{gText}</strong>
            {magText ? ` (${magText})` : ""}
          </span>
        )}
      </div>
      {stats.smallSample && (
        <p className="text-muted-foreground">
          {ko ? "표본이 적어(n<5) 참고용 지표예요." : "Small sample (n<5); treat as directional."}
        </p>
      )}
    </div>
  );
}
