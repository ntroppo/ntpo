import { scopedThreadKey } from "@ntpo/client-runtime/environment";
import type { DecisionItem } from "@ntpo/client-runtime/state/decision-inbox";
import { AuthOrchestrationOperateScope } from "@ntpo/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";

import { UncheckedGateBadge } from "../../research/gate/UncheckedGateBadge";
import { useThreadShell } from "../../state/entities";
import { useEnvironmentScope } from "../../state/session";
import { buildThreadRouteParams } from "../../threadRoutes";
import { ComposerPendingApprovalActions } from "../chat/ComposerPendingApprovalActions";
import { ComposerPendingApprovalPanel } from "../chat/ComposerPendingApprovalPanel";
import { HandoffCard } from "../chat/HandoffCard";
import { canOpenSideChat } from "../sideChat/sideChat.logic";
import { queueSideChatQuestion } from "../sideChat/sideChatFromComposer";
import { DecisionDurableForm } from "./DecisionDurableForm";
import { DecisionUserInputForm } from "./DecisionUserInputForm";
import type { useDecisionInbox } from "./useDecisionInbox";

type Inbox = ReturnType<typeof useDecisionInbox>;

export function decisionBlockedBySync(snapshot: Inbox["snapshot"], item: DecisionItem): boolean {
  const same = (ref: DecisionItem["ref"]) =>
    ref.environmentId === item.ref.environmentId && ref.threadId === item.ref.threadId;
  return snapshot.loadingRefs.some(same) || snapshot.errors.some(({ ref }) => same(ref));
}

/** The answer controls for one waiting item, with why it cannot be answered when it cannot. */
export function DecisionAnswer({
  item,
  drafts,
  decisionDraft,
  onDecisionDraftChange,
  submission,
  onChange,
  onSubmit,
  blockedBySync,
  feedAway,
}: {
  readonly item: DecisionItem;
  readonly drafts: Inbox["drafts"][string];
  readonly decisionDraft: Inbox["decisionDrafts"][string] | undefined;
  readonly onDecisionDraftChange: (draft: Inbox["decisionDrafts"][string]) => void;
  readonly submission: Inbox["submissions"][string] | undefined;
  readonly onChange: (drafts: Inbox["drafts"][string]) => void;
  readonly onSubmit: (response: Parameters<Inbox["submit"]>[1]) => Promise<unknown>;
  readonly blockedBySync: boolean;
  /** A feed-owned item whose environment's feed is away: shown, not answerable. */
  readonly feedAway: boolean;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const shell = useThreadShell(item.ref);
  const parentShell = useThreadShell(item.routing.parentRef ?? null);
  const parentTitle = parentShell?.title || item.routing.parentTitle;
  const canOperate = useEnvironmentScope(item.ref.environmentId, AuthOrchestrationOperateScope);
  const busy = submission?.phase === "submitting" || submission?.phase === "awaitingProjection";
  // Durable decisions and approval handoffs are answered without the thread's live detail.
  const durable = item.kind === "decision" || item.kind === "handoff";
  const canRespond =
    canOperate &&
    (durable || (!blockedBySync && item.request.responseCapability !== "not_resumable"));
  const disabled = busy || !canRespond;
  return (
    <>
      {!canOperate ? <p role="status">{gt("This connection cannot answer decisions.")}</p> : null}
      {item.routing.routedTo === "parent" ? (
        <p role="status">
          {parentTitle
            ? gt("{agent} is handling this first. You can still answer.", { agent: parentTitle })
            : gt("Its parent agent is handling this first. You can still answer.")}
        </p>
      ) : null}
      {item.routing.escalation ? (
        <p role="status">
          {gt("Handed to you by {agent}: {reason}", {
            agent: item.routing.escalation.by,
            reason: item.routing.escalation.reason,
          })}
        </p>
      ) : null}
      {blockedBySync && !durable ? (
        <p role="status">{gt("Wait for this thread to reconnect before answering.")}</p>
      ) : null}
      {item.kind === "decision" ? (
        <DecisionDurableForm
          item={item}
          draft={decisionDraft}
          disabled={disabled}
          onChange={onDecisionDraftChange}
          onSubmit={onSubmit}
        />
      ) : item.kind === "user_input" && item.request.responseCapability === "not_resumable" ? (
        <p role="status">
          {gt("Provider process is gone. Open the thread to interrupt or restart the run.")}
        </p>
      ) : null}
      {item.kind === "handoff" ? (
        <div className="min-w-0">
          <HandoffCard
            environmentId={item.ref.environmentId}
            handoff={item.handoff}
            inherited={false}
            offline={feedAway}
          />
          {item.handoff.kind === "approval" ? <UncheckedGateBadge /> : null}
        </div>
      ) : null}
      {item.kind === "approval" ? (
        <>
          <ComposerPendingApprovalPanel
            approval={item.request}
            pendingCount={1}
            threadRef={item.ref}
          />
          <div className="flex flex-wrap items-center gap-2">
            <ComposerPendingApprovalActions
              scope={{ ...item.ref, requestId: item.request.requestId }}
              options={item.request.options}
              isResponding={busy}
              canRespond={canRespond}
              disabled={disabled}
              onRespondToApproval={(_, decision) => onSubmit(decision)}
            />
          </div>
        </>
      ) : item.kind === "user_input" ? (
        <DecisionUserInputForm
          item={item}
          drafts={drafts}
          disabled={disabled}
          sideChatAvailable={canOpenSideChat(shell)}
          onChange={onChange}
          onSubmit={onSubmit}
          onSideChat={(prompt) => {
            queueSideChatQuestion(scopedThreadKey(item.ref), item.ref, prompt);
            void navigate({
              to: "/$environmentId/$threadId",
              params: buildThreadRouteParams(item.ref),
            });
          }}
        />
      ) : null}
      {submission?.phase === "submitting" ? <p role="status">{gt("Sending answer…")}</p> : null}
      {submission?.phase === "awaitingProjection" ? (
        <p role="status">{gt("Answer sent. Waiting for the thread to update…")}</p>
      ) : null}
      {submission?.phase === "failed" ? <p role="alert">{submission.message}</p> : null}
    </>
  );
}
