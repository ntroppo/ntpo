import { useAtom } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { useSharedAction } from "./sharedAction";
import { ApprovalConditions, approvalTitle } from "./ApprovalConditions";
import type {
  ResearchStudyState,
  ProjectId,
  ResearchBudgetUnit,
  ResearchQuestionV2,
} from "@ntpo/contracts";
import { type KeyboardEvent, useState, useId } from "react";
import { QuestionV2Actions } from "./QuestionV2Actions";
import { CheckIcon } from "~/components/solar";
import { approvalAmount } from "./approvalBudget";
import { cn } from "~/lib/utils";
import { useResearch, useResearchCan } from "../context";
import { MetricText } from "../MetricText";
import { useResearchLocale, useResearchText } from "../i18n";
import { ResearchFailureNotice } from "../ui";

let nextQuestionKeySeq = 0;

function nextQuestionKey(): string {
  nextQuestionKeySeq += 1;
  return `q2-${Date.now()}-${nextQuestionKeySeq}`;
}

const answers = Atom.family((_key: string) =>
  Atom.make({ picked: -1, freeText: "", editor: null as string | null, key: nextQuestionKey() }),
);
export function QuestionV2Card(props: {
  readonly scope?: string;
  readonly inline?: boolean;
  readonly projectId: ProjectId;
  readonly question: ResearchQuestionV2;
  readonly studyState?: ResearchStudyState;
  readonly budgetUnit: ResearchBudgetUnit;
  readonly onChanged: () => Promise<unknown>;
}) {
  const text = useResearchText();
  const locale = useResearchLocale();
  const { calls } = useResearch();
  const canAnswer = useResearchCan("questionV2Answer");
  const instance = useId();
  const identity = JSON.stringify([
    props.scope ?? instance,
    props.projectId,
    props.question.studyId,
    props.question.id,
  ]);
  const action = useSharedAction("answer:" + identity);
  const [answer, setAnswer] = useAtom(answers(identity));
  const picked =
    answer.picked >= 0
      ? answer.picked
      : Math.max(
          0,
          props.question.options.findIndex((o) => o.recommended),
        );
  const freeText = answer.freeText;
  const setPicked = (index: number) => {
    if (!action.pending) setAnswer((prev) => ({ ...prev, picked: index }));
  };
  const setFreeText = (value: string) => setAnswer((prev) => ({ ...prev, freeText: value }));
  const [hint, setHint] = useState(false);
  const q = props.question;
  const option = picked === null ? undefined : q.options[picked];
  const study = props.studyState?.study;
  // The parent already displays the hypothesis above the plan and its conditions.
  const isPlan = q.kind === "plan_approval";
  const prefix = study && isPlan ? study.hypothesis + ": " : null;
  const question =
    prefix && q.question.startsWith(prefix)
      ? q.question.slice(prefix.length).trim() || q.question
      : q.question;
  const ko = locale === "ko";
  const closed = q.status === "confirmed" || q.status === "declined" || q.status === "superseded";
  const planReview = isPlan && !closed;
  const conditions = !closed && option && (
    <ApprovalConditions
      question={q}
      option={option}
      state={props.studyState}
      budgetUnit={props.budgetUnit}
      inline={!!props.inline}
    />
  );

  const sendAnswer = async (
    payload:
      | { readonly action: "confirm"; readonly optionId: string }
      | { readonly action: "decline" }
      | { readonly action: "hold" }
      | { readonly action: "free_text"; readonly freeText: string },
    keySuffix: string,
  ) => {
    if (!canAnswer || action.pending || closed) return;
    await action.run(
      () =>
        calls.questionV2Answer({
          projectId: props.projectId,
          questionId: q.id,
          ...payload,
          idempotencyKey: `${answer.key}-${keySuffix}`,
        }),
      async (result) => {
        if (result.ok && payload.action === "free_text") {
          setAnswer((prev) => ({ ...prev, freeText: "", editor: null }));
        }
        await props.onChanged();
      },
    );
  };

  const confirm = async () => {
    if (isPlan && answer.editor !== null) return;
    const selected = picked === null ? undefined : q.options[picked];
    if (selected === undefined) {
      setHint(true);
      return;
    }
    await sendAnswer({ action: "confirm", optionId: selected.id }, `confirm-${selected.id}`);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229 ||
      (isPlan && answer.editor !== null)
    )
      return;
    if (
      event.target instanceof HTMLElement &&
      event.target.closest(
        "input, textarea, [data-commands], select, [role=combobox], [role=menu], summary, details",
      )
    )
      return;
    if (event.metaKey || event.ctrlKey || event.altKey || closed) return;
    if (event.target instanceof HTMLButtonElement && (event.key === "Enter" || event.key === " "))
      return;
    if (/^[1-4]$/u.test(event.key)) {
      const idx = Number(event.key) - 1;
      if (idx < q.options.length) {
        event.preventDefault();
        setPicked(idx);
        setHint(false);
      }
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      void confirm();
      return;
    }
    if ((event.key === "h" || event.key === "H") && q.status !== "hold") {
      event.preventDefault();
      void sendAnswer({ action: "hold" }, "hold");
    }
  };

  const statusText =
    q.status === "confirmed"
      ? text.studyConfirmedStatus
      : q.status === "declined"
        ? text.studyDeclinedStatus
        : q.status === "hold"
          ? text.studyHoldStatus
          : q.status === "superseded"
            ? text.studySupersededStatus
            : null;

  return (
    <section
      lang={locale}
      tabIndex={-1}
      data-question-v2-id={q.id}
      data-question-v2-status={q.status}
      onKeyDown={onKeyDown}
      className={cn(
        "@container/question flex min-w-0 flex-col text-foreground [overflow-wrap:anywhere] [:lang(ko)]:break-keep outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        props.inline ? "gap-2 p-3" : planReview ? "gap-3 p-4" : "gap-4 p-4",
      )}
    >
      <div
        className={
          props.inline || planReview
            ? "sr-only"
            : "flex flex-wrap items-center justify-between gap-2"
        }
      >
        <span className="text-sm font-semibold text-warning-foreground">
          {text.studyQuestionKind[q.kind]}
        </span>
      </div>
      <h4 className="text-section font-semibold text-foreground">
        <MetricText unit={props.budgetUnit}>
          {q.kind === "budget_overrun" ? text.studyBudgetReview : question}
        </MetricText>
      </h4>
      {props.inline && study && <p className="text-sm">{study.hypothesis}</p>}
      {(planReview ? !!q.freeTextAnswer : !props.inline) && (
        <p className="text-reading text-secondary-ink">
          <MetricText unit={props.budgetUnit}>{q.summary}</MetricText>
        </p>
      )}
      {!isPlan && conditions}
      {q.kind === "budget_overrun" ? (
        <p className="text-sm leading-relaxed text-muted-foreground">
          {text.studyBudgetAccounting(props.budgetUnit)}
        </p>
      ) : null}
      {statusText ? (
        <div role="status" className="rounded-md bg-muted/60 px-2.5 py-1.5 text-sm font-medium">
          {statusText}
          {q.chosenOptionId
            ? ` · ${q.options.find((o) => o.id === q.chosenOptionId)?.label ?? q.chosenOptionId}`
            : ""}
          <MetricText unit={props.budgetUnit}>
            {q.reservedAmount !== null ? ` (${q.reservedAmount} ${props.budgetUnit})` : ""}
          </MetricText>
        </div>
      ) : null}
      {q.freeTextAnswer ? (
        <p className="text-sm leading-relaxed text-muted-foreground">{q.freeTextAnswer}</p>
      ) : null}
      {!closed ? (
        <>
          <div
            role="radiogroup"
            aria-label={text.optionsGroup}
            className={cn(
              "grid gap-2",
              isPlan
                ? "grid-cols-1 gap-1"
                : props.inline
                  ? "grid-cols-[repeat(auto-fit,minmax(min(14rem,100%),1fr))]"
                  : q.options.length > 1 && "@xl/question:grid-cols-2",
            )}
          >
            {q.options.map((option, index) => {
              const checked = picked === index;
              const showExplanation = checked || (!isPlan && !props.inline);
              return (
                <div
                  key={option.id}
                  role="radio"
                  aria-checked={checked}
                  aria-keyshortcuts={String(index + 1)}
                  tabIndex={checked || (picked === null && index === 0) ? 0 : -1}
                  data-v2-option-id={option.id}
                  onClick={() => {
                    setPicked(index);
                    setHint(false);
                  }}
                  className={cn(
                    "flex min-w-0 cursor-pointer items-start gap-2.5 rounded-lg border bg-muted/40 p-3 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    isPlan ? "px-3 py-2" : props.inline && "p-2",
                    checked ? "border-info" : "border-transparent hover:bg-muted/70",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "mt-1 grid size-4 shrink-0 place-items-center rounded-full",
                      checked
                        ? "bg-info text-white dark:text-background"
                        : "border border-muted-foreground",
                    )}
                  >
                    {checked && <CheckIcon className="size-3" />}
                  </span>
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-x-2">
                      <span className="text-reading font-semibold text-foreground">
                        <MetricText unit={props.budgetUnit}>
                          {approvalTitle(q, option, props.studyState, ko)}
                        </MetricText>
                      </span>
                      {option.recommended && (
                        <span className="text-detail font-medium text-muted-foreground">
                          {text.recommended}
                        </span>
                      )}
                    </div>
                    {(!isPlan || props.budgetUnit !== "cpu_ms") && (
                      <span className="text-sm font-medium text-foreground tabular-nums">
                        <MetricText unit={props.budgetUnit}>
                          {isPlan && option.amount > 0
                            ? approvalAmount(option.amount, props.budgetUnit, ko) +
                              (ko ? " 예약" : " reserved")
                            : option.resourceImpact}
                        </MetricText>
                      </span>
                    )}
                    {showExplanation && (!isPlan || option.rationale) && (
                      <span className="text-sm leading-relaxed text-secondary-ink">
                        <MetricText unit={props.budgetUnit}>
                          {q.kind === "budget_overrun" &&
                          props.budgetUnit === "cpu_ms" &&
                          option.purpose === "replication"
                            ? text.studyReplicateRemainingWhy
                            : option.rationale}
                        </MetricText>
                      </span>
                    )}
                    {option.uncertainty && showExplanation ? (
                      <span
                        className={
                          isPlan
                            ? "text-sm text-muted-foreground"
                            : "text-detail text-muted-foreground"
                        }
                      >
                        {!isPlan && text.studyUncertaintyLabel + ": "}
                        <MetricText unit={props.budgetUnit}>{option.uncertainty}</MetricText>
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
          {isPlan && conditions}
          <QuestionV2Actions
            inline={!!props.inline}
            plan={isPlan}
            run={isPlan && !!option && option.amount > 0}
            held={q.status === "hold"}
            pending={action.pending}
            canAnswer={canAnswer}
            editor={answer.editor}
            freeText={freeText}
            onEdit={(editor) => setAnswer((prev) => ({ ...prev, editor }))}
            onChange={setFreeText}
            onDecision={(action) => void sendAnswer({ action }, action)}
            onConfirm={() => void confirm()}
            onRequest={(value) =>
              void sendAnswer({ action: "free_text", freeText: value }, "free-text")
            }
          />
        </>
      ) : null}
      {hint ? (
        <p role="status" className="text-sm leading-relaxed text-muted-foreground">
          {text.pickFirst}
        </p>
      ) : null}
      <ResearchFailureNotice failure={action.failure} />
      {action.failure ? (
        <p className="text-sm leading-relaxed text-muted-foreground">
          {text.studyAnswerFailureRecovery}
        </p>
      ) : null}
    </section>
  );
}
