import type { ResearchDecisionCard, ResearchEvidenceRef } from "@ntpo/contracts";
import { type KeyboardEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { CheckIcon, LockOpenIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { Kbd } from "~/components/ui/kbd";
import { cn } from "~/lib/utils";

import {
  useWithdrawDecision,
  WithdrawDecisionDialog,
  type WithdrawTarget,
} from "../compass/WithdrawDecisionDialog";
import { useResearch, useResearchAction, useResearchCan } from "../context";
import { useResearchLocale, useResearchText } from "../i18n";
import { type RuleDraft, rulesFromDrafts } from "../rules/lockRules";
import { LockRulesEditor } from "../rules/LockRulesEditor";
import { formatResearchTime, RecordKindLabel, ResearchFailureNotice } from "../ui";
import { cardRecordKind, evidenceRefLabel, optionIndexForKey } from "./inboxLogic";

export function DecisionCardView(props: {
  readonly card: ResearchDecisionCard;
  readonly lockedLabel?: string | null;
  readonly onChanged: () => Promise<unknown>;
  readonly onEvidence?: (ref: ResearchEvidenceRef) => void;
  readonly onLeave?: () => void;
}) {
  const text = useResearchText();
  const locale = useResearchLocale();
  const { calls } = useResearch();
  const canSelect = useResearchCan("cardSelect");
  const canMove = useResearchCan("inboxSetState");
  const canWithdraw = useResearchCan("decisionWithdraw");
  const select = useResearchAction();
  const move = useResearchAction();
  const [picked, setPicked] = useState<number | null>(null);
  const [rules, setRules] = useState<ReadonlyArray<RuleDraft>>([]);

  const [withdrawing, setWithdrawing] = useState<WithdrawTarget | null>(null);
  const [hint, setHint] = useState(false);
  const [selectedLabel, setSelectedLabel] = useState<string | null>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const withdrawal = useWithdrawDecision(props.onChanged);
  const card = props.card;
  const locked = card.status === "locked";
  const parsedRules = rulesFromDrafts(rules);
  const headingId = `research-card-${card.id}`;
  const lockedLabel = props.lockedLabel ?? selectedLabel;

  const leave = () => {
    if (props.onLeave === undefined) keepFocus();
    else props.onLeave();
  };

  const keepFocus = () => {
    const active = document.activeElement;
    if (active === null || active === document.body || !sectionRef.current?.contains(active)) {
      sectionRef.current?.focus();
    }
  };

  const confirm = async () => {
    if (locked || select.pending || !canSelect) return;
    const option = picked === null ? undefined : card.options[picked];
    if (option === undefined) {
      setHint(true);
      return;
    }
    if (!parsedRules.ok) return;
    const result = await select.run(() =>
      calls.cardSelect({
        cardId: card.id,
        optionId: option.id,
        ...(parsedRules.rules.length === 0 ? {} : { rules: [...parsedRules.rules] }),
      }),
    );
    if (result?.ok) {
      flushSync(() => {
        setSelectedLabel(result.value.decision.choice.label);
        setPicked(null);
        setRules([]);
      });
      leave();
      await props.onChanged();
    }
  };

  const setInbox = async (state: "active" | "hold" | "read") => {
    if (!canMove || move.pending) return;
    const result = await move.run(() => calls.inboxSetState({ cardId: card.id, state }));
    if (result?.ok) {
      leave();
      await props.onChanged();
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)
      return;
    if (event.metaKey || event.ctrlKey || event.altKey || locked) return;
    const onControl =
      event.target instanceof HTMLButtonElement || event.target instanceof HTMLAnchorElement;
    if (onControl && (event.key === "Enter" || event.key === " ")) return;
    const index = optionIndexForKey(card, event.key);
    if (index !== null) {
      event.preventDefault();
      setPicked(index);
      setHint(false);
      return;
    }
    const focusedOption =
      event.target instanceof HTMLElement ? event.target.dataset["optionIndex"] : undefined;
    if (event.key === " " && focusedOption !== undefined) {
      event.preventDefault();
      setPicked(Number(focusedOption));
      setHint(false);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      void confirm();
      return;
    }
    if ((event.key === "h" || event.key === "H") && card.inbox !== "hold") {
      event.preventDefault();
      void setInbox("hold");
    }
  };

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-labelledby={headingId}
      data-card-id={card.id}
      data-card-status={card.status}
      onKeyDown={onKeyDown}
      className={cn(
        "flex flex-col gap-2 border-t border-border/70 pt-4 text-card-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        card.author === "agent" ? "border-dashed border-foreground/30" : "border-border",
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <RecordKindLabel kind={cardRecordKind(card)} />
        <span className="text-sm text-muted-foreground">
          {card.kind === "proposal" ? text.cardKindProposal : text.cardKindQuestion}
          {" · "}
          {formatResearchTime(card.createdAt, locale)}
        </span>
      </div>
      <h4 id={headingId} className="text-sm font-semibold text-foreground">
        {card.question}
      </h4>
      {locked ? (
        <div role="status" className="flex items-start gap-2 rounded-md bg-muted/50 px-2.5 py-2">
          <CheckIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <div className="min-w-0 flex-1">
            <RecordKindLabel kind="decision" />
            <p className="mt-1 text-sm font-semibold">
              {lockedLabel === null ? text.lockedGeneric : text.lockedAs(lockedLabel)}
            </p>
            <p className="text-reading text-muted-foreground">{text.lockedNote}</p>
          </div>
          {card.lockedDecisionId !== null ? (
            <Button
              size="xs"
              variant="ghost"
              aria-disabled={!canWithdraw}
              onClick={() => {
                if (canWithdraw && card.lockedDecisionId !== null) {
                  setWithdrawing({
                    decisionId: card.lockedDecisionId,
                    label: lockedLabel ?? card.question,
                  });
                }
              }}
            >
              <LockOpenIcon />
              {text.withdraw}
            </Button>
          ) : null}
        </div>
      ) : (
        <div role="radiogroup" aria-label={text.optionsGroup} className="flex flex-col gap-1.5">
          {card.options.map((option, index) => {
            const checked = picked === index;
            return (
              <div
                key={option.id}
                role="radio"
                aria-checked={checked}
                tabIndex={checked || (picked === null && index === 0) ? 0 : -1}
                data-option-id={option.id}
                data-option-index={index}
                onClick={() => {
                  setPicked(index);
                  setHint(false);
                }}
                className={cn(
                  "flex cursor-pointer flex-col gap-0.5 border-t border-border/70 pt-4 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  checked ? "border-foreground bg-muted/40" : "border-border hover:bg-muted/30",
                )}
              >
                <div className="flex items-center gap-1.5">
                  <Kbd>{index + 1}</Kbd>
                  {option.recommended ? (
                    <span className="rounded-sm border border-border px-1 text-2xs font-medium">
                      {text.recommended}
                    </span>
                  ) : null}
                  <span className="flex-1" />
                  {option.evidenceRef !== null ? (
                    props.onEvidence ? (
                      <Button
                        size="xs"
                        variant="link"
                        onClick={(event) => {
                          event.stopPropagation();
                          if (option.evidenceRef !== null) props.onEvidence?.(option.evidenceRef);
                        }}
                      >
                        {text.seeEvidence} · {evidenceRefLabel(text, option.evidenceRef)}
                      </Button>
                    ) : (
                      <span className="text-sm text-muted-foreground">
                        {evidenceRefLabel(text, option.evidenceRef)}
                      </span>
                    )
                  ) : null}
                </div>
                <span className="text-sm font-semibold text-foreground">{option.label}</span>
                {option.rationale || option.cost ? (
                  <span className="text-sm text-muted-foreground">
                    {[option.cost, option.rationale].filter((part) => part !== "").join(" · ")}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
      {!locked ? (
        <LockRulesEditor idPrefix={`card-${card.id}`} drafts={rules} onChange={setRules} />
      ) : null}
      {hint ? (
        <p role="status" className="text-reading text-muted-foreground">
          {text.pickFirst}
        </p>
      ) : null}
      <ResearchFailureNotice failure={select.failure} />
      <ResearchFailureNotice failure={move.failure} />
      <ResearchFailureNotice failure={withdrawal.failure} />
      {!locked ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="flex-1" />
          {card.inbox === "hold" ? (
            <Button
              size="xs"
              variant="ghost"
              aria-disabled={!canMove}
              onClick={() => void setInbox("active")}
            >
              {text.backToActive}
            </Button>
          ) : (
            <Button
              size="xs"
              variant="ghost"
              aria-disabled={!canMove}
              onClick={() => void setInbox("hold")}
            >
              {text.hold} <Kbd>H</Kbd>
            </Button>
          )}
          <Button
            size="xs"
            data-testid="confirm-choice"
            aria-disabled={!canSelect || picked === null || select.pending || !parsedRules.ok}
            onClick={() => void confirm()}
          >
            {text.confirmChoice} <Kbd>↵</Kbd>
          </Button>
        </div>
      ) : card.inbox !== "read" ? (
        <div className="flex justify-end">
          <Button
            size="xs"
            variant="ghost"
            aria-disabled={!canMove}
            onClick={() => void setInbox("read")}
          >
            {text.markRead}
          </Button>
        </div>
      ) : null}
      <WithdrawDecisionDialog
        target={withdrawing}
        onCancel={() => setWithdrawing(null)}
        onConfirm={(target) => {
          setWithdrawing(null);
          void withdrawal.withdraw(target).then(leave);
        }}
      />
    </section>
  );
}
