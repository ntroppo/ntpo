import type { ResearchStudyRun } from "@ntpo/contracts";
import { useState } from "react";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { writeTextToClipboard } from "~/hooks/useCopyToClipboard";
import { formatNum, hasFailedCheck, metricChange, trendOf } from "./studyStats";

type SortKey = "newest" | "best" | "improvement";

const eligible = (run: ResearchStudyRun) =>
  run.status === "completed" &&
  run.conditionValue != null &&
  Number.isFinite(run.conditionValue) &&
  !hasFailedCheck(run.checks);

/** The change a row may state; a run with a failed check keeps its values only. */
function runChange(run: ResearchStudyRun, unit: string, ko: boolean) {
  return eligible(run) && run.baselineValue != null && run.conditionValue != null
    ? metricChange(run.baselineValue, run.conditionValue, unit, ko)
    : null;
}

// Ranks by the change the row shows: points for a percentage, a rate for anything else.
function improvement(run: ResearchStudyRun, unit: string, lowerIsBetter: boolean | undefined) {
  const change = runChange(run, unit, false);
  if (!change) return Number.NEGATIVE_INFINITY;
  return lowerIsBetter === true ? -change.amount : change.amount;
}

const mdCell = (value: string) => value.replaceAll("|", "\\|").replace(/\s*[\r\n]\s*/gu, " ");

export function buildRunMatrixMarkdown(
  runs: ReadonlyArray<ResearchStudyRun>,
  unit: string,
  ko: boolean,
): string {
  const header = ko
    ? "| 조건 | 기준선 | 실험 | Δ | 검사 | 장비 |"
    : "| Condition | Baseline | Condition | Δ | Checks | Target |";
  const rows = runs.map((run) => {
    const base =
      run.baselineValue == null
        ? "-"
        : `${formatNum(run.baselineValue)}${unit && unit !== "%" ? " " : ""}${unit}`;
    const cond =
      run.conditionValue == null
        ? "-"
        : `${formatNum(run.conditionValue)}${unit && unit !== "%" ? " " : ""}${unit}`;
    const delta = runChange(run, unit, ko)?.label ?? "-";
    const checks = run.checks ?? [];
    const passed = checks.filter((c) => c.status === "passed").length;
    const checkText = checks.length > 0 ? `${passed}/${checks.length}` : "-";
    return `| ${mdCell(run.conditionLabel)} | ${base} | ${cond} | ${delta} | ${checkText} | ${mdCell(run.targetId)} |`;
  });
  return [header, "| --- | ---: | ---: | ---: | :---: | --- |", ...rows].join("\n");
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
  const [copied, setCopied] = useState<"copied" | "failed" | null>(null);

  const reference = [...runs].toSorted((a, b) => a.startedAt - b.startedAt)[0] ?? null;

  const ranked = runs.filter(eligible);
  const bestRunId =
    lowerIsBetter !== undefined && ranked.length >= 2
      ? (ranked.toSorted((a, b) => {
          const av = a.conditionValue ?? 0;
          const bv = b.conditionValue ?? 0;
          return lowerIsBetter ? av - bv : bv - av;
        })[0]?.runId ?? null)
      : null;

  const sorted = (() => {
    const copy = [...runs];
    if (sort === "newest") return copy.toSorted((a, b) => b.startedAt - a.startedAt);
    if (sort === "best") {
      return copy.toSorted((a, b) => {
        const av = eligible(a) ? a.conditionValue : null;
        const bv = eligible(b) ? b.conditionValue : null;
        if (av == null && bv == null) return b.startedAt - a.startedAt;
        if (av == null) return 1;
        if (bv == null) return -1;
        return lowerIsBetter === false ? bv - av : av - bv;
      });
    }
    return copy.toSorted(
      (a, b) => improvement(b, unit, lowerIsBetter) - improvement(a, unit, lowerIsBetter),
    );
  })();

  if (runs.length < 2) return null;

  const sortOptions: ReadonlyArray<{ key: SortKey; label: string }> = [
    { key: "newest", label: ko ? "최신순" : "Newest" },
    // Without a target direction no order is better than another.
    ...(lowerIsBetter === undefined
      ? []
      : ([
          { key: "best", label: ko ? "최고 결과순" : "Best result" },
          { key: "improvement", label: ko ? "개선폭순" : "Largest change" },
        ] as const)),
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
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              const md = buildRunMatrixMarkdown(sorted, unit, ko);
              const settle = (next: "copied" | "failed") => {
                setCopied(next);
                window.setTimeout(() => setCopied(null), 2000);
              };
              void writeTextToClipboard(md).then(
                () => settle("copied"),
                () => settle("failed"),
              );
            }}
          >
            {copied === "copied"
              ? ko
                ? "복사됨"
                : "Copied"
              : copied === "failed"
                ? ko
                  ? "복사 실패"
                  : "Copy failed"
                : ko
                  ? "표 복사"
                  : "Copy table"}
          </Button>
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
              const delta = runChange(run, unit, ko);
              const trend =
                delta && run.baselineValue != null && run.conditionValue != null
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
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate">{run.conditionLabel}</span>
                      {run.runId === bestRunId && (
                        <Badge variant="success">{ko ? "최고 결과" : "Best"}</Badge>
                      )}
                    </span>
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
