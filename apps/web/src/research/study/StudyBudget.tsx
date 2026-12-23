import type { ResearchStudyAccountSummary, ResearchStudyState } from "@ntpo/contracts";
import { useResearchLocale, useResearchText } from "../i18n";
import { approvalAmount } from "./approvalBudget";
import { SettingsSection } from "./StudySettings";

export function StudyBudget({
  account,
  questions,
}: {
  readonly account: ResearchStudyAccountSummary;
  readonly questions: ResearchStudyState["questions"];
}) {
  const text = useResearchText();
  const ko = useResearchLocale() === "ko";
  const { unit, available, held, spent, capacity, uncertain } = account;
  const usedTotal = Math.max(0, spent + held + uncertain);
  const safeCap = capacity > 0 ? capacity : 0;
  const pct = (value: number) =>
    safeCap > 0 ? Math.min(100, (Math.max(0, value) / safeCap) * 100) : 0;
  const spentPct = pct(spent);
  const heldPct = pct(held);
  const uncertainPct = pct(uncertain);
  const usedPct = safeCap > 0 ? Math.min(100, Math.round((usedTotal / safeCap) * 1000) / 10) : 0;
  const spentTone =
    available === 0 || usedPct >= 95
      ? "bg-destructive"
      : usedPct >= 80
        ? "bg-warning"
        : "bg-primary";
  const barLabel = ko ? `예산 소진율 ${usedPct}%` : `Budget utilization ${usedPct}%`;
  const amounts = [
    [ko ? "남은 예산" : "Available budget", available, "bg-muted-foreground/30"],
    [ko ? "예산 한도" : "Limit", capacity, null],
    [ko ? "예약" : "Held", held, "bg-info/70"],
    [ko ? "사용" : "Spent", spent, spentTone],
    ...(uncertain ? [[ko ? "확인 중" : "Unconfirmed", uncertain, "bg-warning/70"] as const] : []),
  ] as const;
  const pending = questions.filter((q) => q.status === "open" || q.status === "hold");
  const warning =
    available === 0
      ? ko
        ? "남은 예산이 없어 새 작업을 예약할 수 없어요."
        : "No budget remains for a new reservation."
      : pending.some((q) => q.options.some((o) => o.amount > available))
        ? ko
          ? "남은 예산을 넘는 실행안이 있어요."
          : "Some options exceed the remaining budget."
        : pending.some((q) => q.kind === "budget_overrun")
          ? text.studyBudgetReview
          : null;
  return (
    <>
      {warning && (
        <p role="alert" className="px-1 pb-3 text-sm text-warning-foreground">
          {warning}
        </p>
      )}
      <SettingsSection
        title={
          unit === "cpu_ms"
            ? ko
              ? "CPU 한도 및 사용량"
              : "CPU limit and usage"
            : ko
              ? "예산 한도 및 사용량"
              : "Budget limit and usage"
        }
      >
        {safeCap > 0 && (
          <div className="space-y-1.5 px-1 pb-2" data-study="budget-meter">
            <div className="flex items-baseline justify-between gap-2 text-sm tabular-nums">
              <span className="text-muted-foreground">{ko ? "예산 소진율" : "Utilization"}</span>
              <span
                className={
                  available === 0 || usedPct >= 95
                    ? "font-semibold text-destructive-foreground"
                    : usedPct >= 80
                      ? "font-semibold text-warning-foreground"
                      : "font-semibold text-foreground"
                }
              >
                {usedPct}%
              </span>
            </div>
            <div
              role="img"
              aria-label={barLabel}
              className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted"
            >
              {spentPct > 0 && (
                <span className={`h-full ${spentTone}`} style={{ width: `${spentPct}%` }} />
              )}
              {heldPct > 0 && (
                <span className="h-full bg-info/70" style={{ width: `${heldPct}%` }} />
              )}
              {uncertainPct > 0 && (
                <span className="h-full bg-warning/70" style={{ width: `${uncertainPct}%` }} />
              )}
            </div>
          </div>
        )}
        <dl className="space-y-1.5 px-1 text-sm leading-6 tabular-nums">
          {amounts.map(([label, value, swatch]) => (
            <div key={label} className="flex min-w-0 flex-wrap justify-between gap-x-2">
              <dt className="inline-flex items-center gap-1.5 text-muted-foreground">
                {swatch && (
                  <span aria-hidden className={`size-2 shrink-0 rounded-full ${swatch}`} />
                )}
                {label}
              </dt>
              <dd className="font-medium wrap-anywhere">
                {approvalAmount(value, unit, ko, false)}
              </dd>
            </div>
          ))}
        </dl>
        <p className="px-1 text-sm leading-relaxed text-muted-foreground">
          {text.studyEnforcementNotice}
        </p>
      </SettingsSection>
    </>
  );
}
