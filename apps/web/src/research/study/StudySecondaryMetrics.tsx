import { Badge } from "~/components/ui/badge";
import { changeLabel, measureText, type SecondaryMetricView } from "./studyStats";

export function StudySecondaryMetrics({
  items,
  ko,
}: {
  readonly items: ReadonlyArray<SecondaryMetricView>;
  readonly ko: boolean;
}) {
  if (items.length === 0) return null;

  return (
    <section
      aria-label={ko ? "보조 지표 및 보호 조건" : "Secondary and guardrail metrics"}
      className="my-4 min-w-0 space-y-2.5 tabular-nums"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-section font-semibold">
          {ko ? "보조 지표 · 보호 조건" : "Secondary & guardrail metrics"}
        </h4>
        <span className="text-meta text-muted-foreground">
          {ko ? `${items.length}개 지표` : `${items.length} metrics`}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2.5 @md/reader:grid-cols-2">
        {items.map((item) => {
          const unit = item.unit ?? "";
          const { baseline, condition, guardrail } = item;
          const delta =
            baseline != null && condition != null
              ? changeLabel(baseline, condition, unit, ko)
              : null;
          const values = [baseline, condition, guardrail ? guardrail.threshold : null].filter(
            (v): v is number => v != null && Number.isFinite(v),
          );
          const min = Math.min(0, ...values);
          const max = Math.max(1, ...values);
          const span = max - min || 1;
          const pct = (v: number) => Math.max(0, Math.min(100, ((v - min) / span) * 100));

          return (
            <article
              key={item.metric}
              data-secondary-metric={item.metric}
              className="grid min-w-0 gap-2 rounded-md border border-border bg-muted/20 p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 font-semibold wrap-anywhere">
                  {item.metric}
                  {unit ? (
                    <span className="ms-1 font-normal text-muted-foreground">({unit})</span>
                  ) : null}
                </span>
                {guardrail && (
                  <Badge
                    data-guardrail={
                      guardrail.passed === true
                        ? "passed"
                        : guardrail.passed === false
                          ? "failed"
                          : "missing"
                    }
                    variant={
                      guardrail.passed === true
                        ? "success"
                        : guardrail.passed === false
                          ? "error"
                          : "warning"
                    }
                  >
                    {guardrail.operator} {guardrail.threshold}
                    {unit === "%" ? "%" : unit ? " " + unit : ""} ·{" "}
                    {guardrail.passed === true
                      ? ko
                        ? "통과"
                        : "Pass"
                      : guardrail.passed === false
                        ? ko
                          ? "미달"
                          : "Fail"
                        : ko
                          ? "미측정"
                          : "Missing"}
                  </Badge>
                )}
              </div>

              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm">
                <span className="text-muted-foreground">
                  {baseline != null ? measureText(baseline, unit, item.baselineStdDev) : "-"}
                  {" → "}
                  <strong className="font-semibold text-foreground">
                    {condition != null ? measureText(condition, unit, item.conditionStdDev) : "-"}
                  </strong>
                </span>
                {delta && (
                  <span className="text-meta font-medium text-muted-foreground">Δ {delta}</span>
                )}
              </div>

              {(baseline != null || condition != null) && (
                <svg
                  aria-hidden
                  viewBox="0 0 100 18"
                  preserveAspectRatio="none"
                  className="h-4.5 w-full overflow-visible"
                >
                  <rect x="0" y="2" width="100" height="5" rx="2" className="fill-muted/70" />
                  {baseline != null && (
                    <rect
                      x={pct(Math.min(0, baseline))}
                      y="2"
                      width={Math.max(1, Math.abs(pct(baseline) - pct(0)))}
                      height="5"
                      rx="2"
                      className="fill-muted-foreground/55"
                    />
                  )}
                  <rect x="0" y="10" width="100" height="5" rx="2" className="fill-muted/70" />
                  {condition != null && (
                    <rect
                      x={pct(Math.min(0, condition))}
                      y="10"
                      width={Math.max(1, Math.abs(pct(condition) - pct(0)))}
                      height="5"
                      rx="2"
                      className={
                        guardrail?.passed === false
                          ? "fill-destructive"
                          : guardrail?.passed === true
                            ? "fill-success"
                            : "fill-info"
                      }
                    />
                  )}
                  {guardrail && (
                    <line
                      x1={pct(guardrail.threshold)}
                      x2={pct(guardrail.threshold)}
                      y1="0"
                      y2="18"
                      strokeDasharray="2 2"
                      strokeWidth="1.2"
                      className="stroke-foreground/75"
                    />
                  )}
                </svg>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
