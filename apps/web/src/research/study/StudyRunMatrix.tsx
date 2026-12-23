import type { ResearchStudyRun } from "@ntpo/contracts";
import { useState } from "react";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { formatNum, metricChange, trendOf } from "./studyStats";

type SortKey = "newest" | "best" | "improvement";

function relativeImprovement(run: ResearchStudyRun, lowerIsBetter: boolean | undefined): number {
  if (run.baselineValue == null || run.conditionValue == null) return Number.NEGATIVE_INFINITY;
  if (run.baselineValue === 0) return Number.NEGATIVE_INFINITY;
  const raw = ((run.conditionValue - run.baselineValue) / Math.abs(run.baselineValue)) * 100;
  return lowerIsBetter === true ? -raw : raw;
}

export function StudyRunMatrix({
  runs,
  metric,
  unit,
  lowerIsBetter,
  ko,
  activeRunId,
  onSelectRun,
}: {
  readonly runs: ReadonlyArray<ResearchStudyRun>;
  readonly metric: string;
  readonly unit: string;
  readonly lowerIsBetter?: boolean | undefined;
  readonly ko: boolean;
  readonly activeRunId?: string | undefined;
  readonly onSelectRun?: ((run: ResearchStudyRun) => void) | undefined;
}) {
  const [sort, setSort] = useState<SortKey>("newest");

  const reference = [...runs].toSorted((a, b) => a.startedAt - b.startedAt)[0] ?? null;

  const sorted = (() => {
    const copy = [...runs];
    if (sort === "newest") return copy.toSorted((a, b) => b.startedAt - a.startedAt);
    if (sort === "best") {
      return copy.toSorted((a, b) => {
        const av = a.conditionValue;
        const bv = b.conditionValue;
        if (av == null && bv == null) return b.startedAt - a.startedAt;
        if (av == null) return 1;
        if (bv == null) return -1;
        return lowerIsBetter === false ? bv - av : av - bv;
      });
    }
    return copy.toSorted(
      (a, b) => relativeImprovement(b, lowerIsBetter) - relativeImprovement(a, lowerIsBetter),
    );
  })();

  if (runs.length < 2) return null;

  const sortOptions: ReadonlyArray<{ key: SortKey; label: string }> = [
    { key: "newest", label: ko ? "최신순" : "Newest" },
    { key: "best", label: ko ? "최고 결과순" : "Best result" },
    { key: "improvement", label: ko ? "개선폭순" : "Largest change" },
  ];

  const valueText = (v: number | null) =>
    v == null ? "-" : `${formatNum(v)}${unit && unit !== "%" ? " " : ""}${unit}`;

  return (
    <section
      aria-label={ko ? "실행 비교 매트릭스" : "Multi-run comparison matrix"}
      className="my-4 min-w-0 space-y-2.5 tabular-nums"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h4 className="text-section font-semibold">
            {ko ? "실행 비교 매트릭스" : "Run comparison matrix"}
          </h4>
          <p className="text-meta text-muted-foreground">
            {metric}
            {unit ? ` (${unit})` : ""} · {ko ? `${runs.length}개 실행` : `${runs.length} runs`}
          </p>
        </div>
        <div
          role="group"
          aria-label={ko ? "정렬 기준" : "Sort runs"}
          className="inline-flex flex-wrap items-center gap-1"
        >
          {sortOptions.map((opt) => (
            <Button
              key={opt.key}
              type="button"
              size="sm"
              variant={sort === opt.key ? "secondary" : "ghost"}
              aria-pressed={sort === opt.key}
              onClick={() => setSort(opt.key)}
            >
              {opt.label}
            </Button>
          ))}
        </div>
      </div>

      <div className="min-w-0 overflow-x-auto rounded-md border border-border">
        <table className="w-full min-w-[34rem] text-start text-sm">
          <thead className="bg-muted/60 text-meta text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 text-start font-medium">
                {ko ? "조건" : "Condition"}
              </th>
              <th scope="col" className="px-3 py-2 text-end font-medium">
                {ko ? "기준선" : "Baseline"}
              </th>
              <th scope="col" className="px-3 py-2 text-end font-medium">
                {ko ? "실험" : "Condition"}
              </th>
              <th scope="col" className="px-3 py-2 text-end font-medium">
                Δ
              </th>
              <th scope="col" className="px-3 py-2 text-center font-medium">
                {ko ? "검사" : "Checks"}
              </th>
              <th scope="col" className="px-3 py-2 text-start font-medium">
                {ko ? "환경 비교" : "Parity"}
              </th>
              {onSelectRun && (
                <th scope="col" className="px-3 py-2 text-end font-medium">
                  <span className="sr-only">{ko ? "보기" : "Inspect"}</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {sorted.map((run) => {
              const isCurrent = run.runId === activeRunId;
              const delta =
                run.baselineValue != null && run.conditionValue != null
                  ? metricChange(run.baselineValue, run.conditionValue, unit, ko)
                  : null;
              const trend =
                run.baselineValue != null && run.conditionValue != null
                  ? trendOf(run.baselineValue, run.conditionValue, lowerIsBetter)
                  : "neutral";
              const checks = run.checks ?? [];
              const passed = checks.filter((c) => c.status === "passed").length;
              const diffTarget = reference ? run.targetId !== reference.targetId : false;
              const diffWorkspace =
                reference &&
                (run.workspace ?? "") !== "" &&
                (reference.workspace ?? "") !== "" &&
                run.workspace !== reference.workspace;
              const sameEnv = !diffTarget && !diffWorkspace;
              const parityLabel = diffTarget
                ? ko
                  ? "장비 다름"
                  : "Diff target"
                : diffWorkspace
                  ? ko
                    ? "작업공간 다름"
                    : "Diff workspace"
                  : ko
                    ? "동일 환경"
                    : "Same env";
              return (
                <tr
                  key={run.runId}
                  data-run-id={run.runId}
                  data-parity={sameEnv ? "same" : "diff"}
                  className={isCurrent ? "bg-info/5" : "hover:bg-muted/35"}
                >
                  <th scope="row" className="max-w-[14rem] px-3 py-2 text-start font-medium">
                    <span className="block truncate">{run.conditionLabel}</span>
                    {isCurrent && (
                      <span className="text-2xs font-normal text-muted-foreground">
                        {ko ? "현재 보고서" : "Current"}
                      </span>
                    )}
                  </th>
                  <td className="px-3 py-2 text-end text-muted-foreground">
                    {valueText(run.baselineValue)}
                  </td>
                  <td className="px-3 py-2 text-end font-semibold">
                    {valueText(run.conditionValue)}
                  </td>
                  <td className="px-3 py-2 text-end">
                    {delta ? (
                      <span
                        data-trend={trend}
                        className={
                          trend === "better"
                            ? "font-semibold text-success-foreground"
                            : trend === "worse"
                              ? "font-semibold text-destructive-foreground"
                              : "text-muted-foreground"
                        }
                      >
                        {delta.label.replace(/^-/u, "−")}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">-</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-center text-muted-foreground">
                    {checks.length > 0 ? `${passed}/${checks.length}` : "-"}
                  </td>
                  <td className="px-3 py-2">
                    <Badge variant={sameEnv ? "secondary" : "warning"}>{parityLabel}</Badge>
                  </td>
                  {onSelectRun && (
                    <td className="px-3 py-2 text-end">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={`${run.conditionLabel} · ${ko ? "기록 보기" : "Inspect"}`}
                        onClick={() => onSelectRun(run)}
                      >
                        {ko ? "보기" : "Inspect"}
                      </Button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
