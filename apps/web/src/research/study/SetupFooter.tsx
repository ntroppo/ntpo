import type { ResearchBudgetUnit } from "@ntpo/contracts";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import { approvalAmount } from "./approvalBudget";
import { DisclosureSummary } from "../ui";

export function SetupFooter({
  document,
  ko,
  issue,
  incomplete,
  onEdit,
  submitLabel,
  targets,
  samples,
  parsedBudget,
  budgetUnit,
  parsedExpiry,
  blocked,
}: {
  document?: boolean;
  ko: boolean;
  issue: string | null;
  incomplete: boolean;
  onEdit?: (() => void) | undefined;
  submitLabel: string;
  targets: string[];
  samples: string;
  parsedBudget: number;
  budgetUnit: ResearchBudgetUnit;
  parsedExpiry: number;
  blocked: boolean;
}) {
  const cpu = budgetUnit === "cpu_ms";
  const limit = parsedBudget.toLocaleString(ko ? "ko-KR" : "en-US");
  const budget = cpu
    ? (ko ? "CPU 시간 한도 " : "CPU time limit ") + limit + " ms"
    : (ko ? "한도 " : "Limit ") +
      limit +
      (budgetUnit === "usd_micros" ? " USD (micro)" : " EUR (micro)");
  return (
    <div
      className={cn(
        "flex gap-3 border-t pt-3",
        document ? "flex-col" : "flex-wrap items-center justify-between",
      )}
    >
      {issue && (
        <div
          role={incomplete ? "status" : "alert"}
          className={
            "flex flex-wrap items-center gap-2 text-sm " +
            (incomplete ? "text-muted-foreground" : "text-destructive")
          }
        >
          {issue}
          {onEdit && (
            <Button type="button" size="compact" variant="ghost-muted" onClick={onEdit}>
              {ko ? "설정 확인" : "Check settings"}
            </Button>
          )}
        </div>
      )}
      {document ? (
        <div className="grid min-w-0 gap-1 text-reading leading-relaxed wrap-anywhere">
          {targets.length > 0 && (
            <div className="flex gap-2 @md/study:grid @md/study:grid-cols-[6rem_minmax(0,1fr)] @md/study:gap-1">
              <span className="shrink-0 text-muted-foreground">
                {ko ? "실행 장비" : "Run target"}
              </span>
              <span>{targets.join(", ")}</span>
            </div>
          )}
          {(!issue || incomplete) && (
            <details className="min-w-0 text-sm">
              <DisclosureSummary>{ko ? "실행 한도 상세" : "Run limits"}</DisclosureSummary>
              <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1 py-1 tabular-nums">
                <dt className="text-muted-foreground">
                  {cpu
                    ? ko
                      ? "CPU 시간 한도"
                      : "CPU time limit"
                    : ko
                      ? "예산 한도"
                      : "Budget limit"}
                </dt>
                <dd>{approvalAmount(parsedBudget, budgetUnit, ko, false)}</dd>
                <dt className="text-muted-foreground">{ko ? "유효 기간" : "Expires in"}</dt>
                <dd>{ko ? `${parsedExpiry}분` : `${parsedExpiry} min`}</dd>
              </dl>
            </details>
          )}
        </div>
      ) : (
        !issue && (
          <span className="min-w-0 text-reading leading-relaxed text-muted-foreground wrap-anywhere">
            {[
              ...(targets.length > 0 ? [targets.join(", ")] : []),
              ko ? `명령당 ${samples}회` : `${samples} per command`,
              budget,
              ko ? `기한 ${parsedExpiry}분` : `expires in ${parsedExpiry} min`,
            ].join(" · ")}
          </span>
        )
      )}
      <Button
        type="submit"
        size={document ? "xl" : "sm"}
        className={document ? "@sm/study:self-end" : undefined}
        data-testid="study-configure-submit"
        aria-disabled={blocked}
        disabled={blocked}
      >
        {submitLabel}
      </Button>
    </div>
  );
}
