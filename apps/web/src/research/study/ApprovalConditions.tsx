import type {
  ResearchBudgetUnit,
  ResearchQuestionV2,
  ResearchQuestionV2Option,
  ResearchStudyState,
} from "@ntpo/contracts";
import { cn } from "~/lib/utils";
import { MetricText } from "../MetricText";
import { metricLabel, useResearchLocale, useResearchText } from "../i18n";
import { approvalAmount, approvalText } from "./approvalBudget";
import { originalCommands } from "./repeats";
import { DisclosureSummary } from "../ui";
import { DesignComparison } from "./DesignComparison";

// Only shorten a complete stock label from studyRuns/studyCopy.ts. A revision or a custom
// option may reuse a condition key, so a prefix or the key alone cannot identify its title.
export function approvalTitle(
  question: ResearchQuestionV2,
  option: ResearchQuestionV2Option,
  state: ResearchStudyState | undefined,
  ko: boolean,
) {
  const { label } = option;
  if (
    question.kind !== "plan_approval" ||
    question.freeTextAnswer ||
    option.commandOverride ||
    option.purpose !== "exploration"
  )
    return label;
  const target = state?.targets.find((t) => t.targetId === option.targetId)?.label;
  if (!target) return label;
  switch (option.conditionLabel) {
    case "primary-condition":
      if (
        label === `표준 실행: ${target}에서 기준선과 실험 조건 비교` ||
        label === `Standard run: compare baseline and condition on ${target}`
      )
        return ko ? "표준 실행" : "Standard run";
      break;
    case "lightweight-check":
      if (
        label === `빠른 확인: ${target}에서 1회만 측정` ||
        label === `Quick check on ${target}: one measurement`
      )
        return ko ? "빠른 확인" : "Quick check";
      break;
    case "secondary-target-condition":
      if (
        label === `정책이 고른 다른 대상: ${target}에 배치` ||
        label === `Another target chosen by the policy: ${target}`
      )
        return ko ? "다른 장비" : "Another target";
      break;
    case "extended-exploration":
      if (
        label === `신뢰도 높이기: ${target}에서 명령별 ${option.samplesOverride}회 측정` ||
        label ===
          `Higher confidence on ${target}: ${option.samplesOverride} measurements per command`
      )
        return ko ? "신뢰도 높이기" : "Higher confidence";
  }
  return label;
}

export function ApprovalConditions(props: {
  question: ResearchQuestionV2;
  option: ResearchQuestionV2Option;
  state: ResearchStudyState | undefined;
  budgetUnit: ResearchBudgetUnit;
  inline: boolean;
}) {
  const { question, option, state, inline, budgetUnit } = props;
  const text = useResearchText();
  const ko = useResearchLocale() === "ko";
  const plan = question.kind === "plan_approval";
  const study = option.amount > 0 ? state?.study : null;
  if (!study && !plan) return null;
  const host = state?.targets.find((t) => t.targetId === option.targetId);
  const nativeSamples = study?.samples ?? 1;
  const samples = option.samplesOverride
    ? String(option.samplesOverride)
    : study && nativeSamples === 1
      ? originalCommands(study).samples
      : String(nativeSamples);
  const skipsFollowUp = !!option.skipFollowUp && !!study?.followUpCommand;
  const description = cn(
    "min-w-0 gap-x-4 tabular-nums [&>div]:flex [&>div]:flex-wrap [&>div]:items-baseline [&>div]:gap-x-2 [&_dt]:text-detail [&_dt]:text-muted-foreground [&_dd]:font-medium",
    inline
      ? "flex flex-wrap gap-y-1"
      : "grid gap-y-2 @sm/conditions:grid-cols-2 @sm/conditions:[&>div]:block",
  );
  const location = study && (
    <div>
      <dt>{ko ? "작업 위치" : "Working directory"}</dt>
      <dd>
        {study.workspaceMode === "project_cwd"
          ? ko
            ? "프로젝트 원본 폴더"
            : "Original project folder"
          : study.workspaceMode === "worktree"
            ? ko
              ? "분리된 프로젝트 사본"
              : "Isolated project copy"
            : study.workspaceMode === "ssh_remote"
              ? ko
                ? "SSH 원격"
                : "SSH remote"
              : ko
                ? "격리된 임시 폴더"
                : "Isolated temp folder"}
      </dd>
    </div>
  );
  const budget = study && (
    <>
      <div>
        <dt>{ko ? "이번 예약 / 총 한도" : "Reservation / total limit"}</dt>
        <dd className="font-semibold">
          {approvalAmount(option.amount, study.budgetUnit, ko)} /{" "}
          {approvalAmount(study.budgetCeiling, study.budgetUnit, ko, false)}
        </dd>
      </div>
      {state?.account && (
        <div>
          <dt>{ko ? "남은 예산" : "Available budget"}</dt>
          <dd>{approvalAmount(state.account.available, study.budgetUnit, ko)}</dd>
        </div>
      )}
      <div>
        <dt>{ko ? "만료 시각" : "Expires"}</dt>
        <dd>{new Date(study.expiresAt).toLocaleString(ko ? "ko-KR" : "en-US")}</dd>
      </div>
    </>
  );
  return (
    <div
      role="group"
      aria-label={ko ? "실행 조건" : "Execution conditions"}
      className={cn(
        "@container/conditions min-w-0 space-y-3 border-y border-border/60 py-3 text-sm",
        inline && !plan && "space-y-1 py-1",
        plan && "space-y-2 py-2",
      )}
    >
      {study && (
        <>
          <h5 className={inline || plan ? "sr-only" : "font-semibold"}>
            {ko ? "실행 조건" : "Execution conditions"}
          </h5>
          <div className="@container/design -mt-2 mb-1">
            <DesignComparison
              baseline={study.baselineCommand}
              experiment={option.commandOverride ?? study.experimentCommand}
              metric={metricLabel(study.metric, ko)}
              ko={ko}
            />
          </div>
          <dl className={cn(description, !plan && !inline && "@2xl/conditions:grid-cols-3")}>
            {host?.mode !== "local" && (
              <div>
                <dt>{ko ? "장비" : "Target"}</dt>
                <dd>{host?.sshHost ?? host?.label ?? option.targetId}</dd>
              </div>
            )}
            {!plan && location}
            <div>
              <dt>{text.studyMetricLabel}</dt>
              <dd>
                {metricLabel(study.metric, ko)} ({study.metricUnit}) ·{" "}
                {study.metricDirection === "lower_is_better"
                  ? text.studyLowerIsBetter
                  : text.studyHigherIsBetter}
              </dd>
            </div>
            {!plan && budget}
          </dl>
          {plan && study.workspaceMode === "project_cwd" && (
            <p className="font-medium text-warning-foreground">
              {ko
                ? "승인하면 프로젝트 원본 폴더에서 명령을 실행해요."
                : "Approved commands will run in your original project folder."}
            </p>
          )}
          {option.commandOverride && option.commandOverride !== study.experimentCommand && (
            <p className="font-medium">
              {ko
                ? "이 계획은 기존과 다른 비교 조건으로 실행해요."
                : "This plan runs a different comparison condition."}
            </p>
          )}
          {(!host || !host.allowed) && (
            <p className="text-destructive">
              {ko ? "허용된 장비인지 확인할 수 없어요." : "Could not verify the allowed target."}
            </p>
          )}
          {(plan || samples !== "1") && (
            <p className="text-detail text-secondary-ink">
              {ko
                ? "명령당 " + samples + "회 측정"
                : samples === "1"
                  ? "1 sample per command"
                  : samples + " samples per command"}
              {skipsFollowUp && (ko ? " · 후속 명령 생략" : " · follow-up skipped")}
            </p>
          )}
        </>
      )}
      {plan && (
        <details data-commands>
          <DisclosureSummary>{ko ? "실행 상세" : "Execution details"}</DisclosureSummary>
          <div className="mt-1 grid min-w-0 gap-2">
            {approvalTitle(question, option, state, ko) !== option.label && (
              <p className="font-medium">{option.label}</p>
            )}
            {study && (
              <dl className={description}>
                {location}
                {budget}
              </dl>
            )}
            <p className="text-secondary-ink">
              <MetricText unit={budgetUnit}>
                {approvalText(option.resourceImpact, budgetUnit, ko)}
              </MetricText>
            </p>
            {!question.freeTextAnswer && question.summary && (
              <p className="text-secondary-ink">
                <MetricText unit={budgetUnit}>
                  {approvalText(question.summary, budgetUnit, ko)}
                </MetricText>
              </p>
            )}
          </div>
        </details>
      )}
    </div>
  );
}
