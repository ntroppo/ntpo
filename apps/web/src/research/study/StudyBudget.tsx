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
  const amounts = [
    [ko ? "남은 예산" : "Available budget", available],
    [ko ? "예산 한도" : "Limit", capacity],
    [ko ? "예약" : "Held", held],
    [ko ? "사용" : "Spent", spent],
    ...(uncertain ? [[ko ? "확인 중" : "Unconfirmed", uncertain] as const] : []),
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
        <dl className="space-y-1.5 px-1 text-sm leading-6 tabular-nums">
          {amounts.map(([label, value]) => (
            <div key={label} className="flex min-w-0 flex-wrap justify-between gap-x-2">
              <dt className="text-muted-foreground">{label}</dt>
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
