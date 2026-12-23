import type { ProjectId, ResearchLockedDecision } from "@ntpo/contracts";
import { useRef, useState } from "react";

import { LockIcon, LockOpenIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";

import { useResearch, useResearchAction, useResearchCan } from "../context";
import { useResearchLocale, useResearchText } from "../i18n";
import { describeRule, type RuleDraft, rulesFromDrafts } from "../rules/lockRules";
import { LockRulesEditor } from "../rules/LockRulesEditor";
import { formatResearchTime, RecordKindLabel, ResearchFailureNotice } from "../ui";
import {
  useWithdrawDecision,
  WithdrawDecisionDialog,
  type WithdrawTarget,
} from "./WithdrawDecisionDialog";

export function LockedDecisionsEditor(props: {
  readonly projectId: ProjectId;
  readonly decisions: ReadonlyArray<ResearchLockedDecision>;
  readonly onChanged: () => Promise<unknown>;
}) {
  const text = useResearchText();
  const locale = useResearchLocale();
  const { calls } = useResearch();
  const canLock = useResearchCan("decisionLock");
  const canWithdraw = useResearchCan("decisionWithdraw");
  const lockAction = useResearchAction();
  const withdrawal = useWithdrawDecision(props.onChanged);
  const [question, setQuestion] = useState("");
  const [label, setLabel] = useState("");
  const [rationale, setRationale] = useState("");
  const [rules, setRules] = useState<ReadonlyArray<RuleDraft>>([]);
  const [withdrawing, setWithdrawing] = useState<WithdrawTarget | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const parsedRules = rulesFromDrafts(rules);
  const ready = canLock && question.trim() !== "" && label.trim() !== "" && parsedRules.ok;

  const lock = async () => {
    if (!ready || !parsedRules.ok || lockAction.pending) return;
    const result = await lockAction.run(() =>
      calls.decisionLock({
        projectId: props.projectId,
        question: question.trim(),
        label: label.trim(),
        ...(rationale.trim() === "" ? {} : { rationale: rationale.trim() }),
        ...(parsedRules.rules.length === 0 ? {} : { rules: [...parsedRules.rules] }),
      }),
    );
    if (result?.ok) {
      setQuestion("");
      setLabel("");
      setRationale("");
      setRules([]);
      await props.onChanged();
    }
  };

  const withdraw = async (target: WithdrawTarget) => {
    setWithdrawing(null);
    if (await withdrawal.withdraw(target)) listRef.current?.focus();
  };

  return (
    <div className="flex flex-col gap-3">
      <ul
        ref={listRef}
        tabIndex={-1}
        aria-label={text.lockedTitle}
        className="flex flex-col gap-1.5 outline-none"
      >
        {props.decisions.length === 0 ? (
          <li className="text-sm text-muted-foreground">{text.noLocked}</li>
        ) : null}
        {props.decisions.map((decision) => (
          <li
            key={decision.id}
            data-decision-id={decision.id}
            className="flex items-start gap-2 border-t border-border/70 pt-4"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <RecordKindLabel kind="decision" />
                <span className="text-sm text-muted-foreground">
                  {decision.choice.proposedBy === "agent"
                    ? text.proposedByAgent
                    : text.proposedByUser}
                  {" · "}
                  {formatResearchTime(decision.lockedAt, locale)}
                </span>
              </div>
              <p className="mt-1 text-reading text-muted-foreground">{decision.question}</p>
              <p className="text-sm font-semibold text-foreground">{decision.choice.label}</p>
              {decision.choice.rationale ? (
                <p className="text-reading text-muted-foreground">{decision.choice.rationale}</p>
              ) : null}
              {decision.rules.length > 0 ? (
                <ul
                  className="mt-1 flex flex-wrap gap-1"
                  aria-label={text.rulesCount(decision.rules.length)}
                >
                  {decision.rules
                    .filter((rule) => rule.kind !== "statement" || !!rule.text)
                    .map((rule) => (
                      <li
                        key={`${rule.kind}:${describeRule(rule)}`}
                        className="rounded-sm bg-muted px-1.5 py-px font-mono text-2xs text-muted-foreground"
                      >
                        {describeRule(rule)}
                      </li>
                    ))}
                </ul>
              ) : null}
            </div>
            <Button
              size="xs"
              variant="ghost"
              aria-disabled={!canWithdraw}
              onClick={() => {
                if (canWithdraw)
                  setWithdrawing({ decisionId: decision.id, label: decision.choice.label });
              }}
            >
              <LockOpenIcon />
              {text.withdraw}
            </Button>
          </li>
        ))}
      </ul>
      <ResearchFailureNotice failure={withdrawal.failure} />
      <form
        className="flex flex-col gap-2 border-t border-border/70 pt-4"
        onSubmit={(event) => {
          event.preventDefault();
          void lock();
        }}
      >
        <p className="text-reading font-semibold text-foreground">{text.lockNew}</p>
        <Input
          size="sm"
          aria-label={text.questionField}
          placeholder={text.questionField}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
        />
        <Input
          size="sm"
          aria-label={text.choiceField}
          placeholder={text.choiceField}
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
        <Textarea
          size="sm"
          aria-label={text.rationaleField}
          placeholder={text.rationaleField}
          value={rationale}
          onChange={(event) => setRationale(event.target.value)}
        />
        <LockRulesEditor idPrefix="lock-new" drafts={rules} onChange={setRules} />
        {!parsedRules.ok && parsedRules.problem === "incomplete" ? (
          <p className="text-reading text-muted-foreground">{text.ruleIncomplete}</p>
        ) : null}
        <ResearchFailureNotice failure={lockAction.failure} />
        <div className="flex justify-end">
          <Button type="submit" size="xs" aria-disabled={!ready || lockAction.pending}>
            <LockIcon />
            {text.lockSubmit}
          </Button>
        </div>
      </form>
      <WithdrawDecisionDialog
        target={withdrawing}
        onCancel={() => setWithdrawing(null)}
        onConfirm={(target) => void withdraw(target)}
      />
    </div>
  );
}
