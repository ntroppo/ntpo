import type { MessageId, ResearchEvidenceRef, ThreadId } from "@ntpo/contracts";

import { InfoIcon } from "~/components/solar";

import type { ResearchResult } from "../client";
import { useRefreshResearch, useResearchCan, useResearchResource } from "../context";
import { useResearchText } from "../i18n";
import { DecisionCardView } from "./DecisionCardView";
import {
  type AgentMessagePromotion,
  type DecisionBlockProblem,
  inboxKey,
  promoteAgentMessage,
} from "./inboxLogic";

export function DecisionBlockNote(props: { readonly reason: DecisionBlockProblem }) {
  const text = useResearchText();
  return (
    <p
      role="note"
      data-block-problem={props.reason}
      className="flex items-center gap-1.5 text-2xs text-muted-foreground"
    >
      <InfoIcon className="size-3 shrink-0" aria-hidden />
      {text.agentBlockNote} ({text.agentBlockReason[props.reason]})
    </p>
  );
}

const asResult = async (
  promotion: Promise<AgentMessagePromotion>,
): Promise<ResearchResult<AgentMessagePromotion>> => ({ ok: true, value: await promotion });

function AgentMessagePromotionView(props: {
  readonly threadId: ThreadId;
  readonly messageId: MessageId;
  readonly onEvidence?: (ref: ResearchEvidenceRef) => void;
}) {
  const refresh = useRefreshResearch();
  const promotion = useResearchResource(
    `agent-card:${props.threadId}:${props.messageId}`,
    (calls) => asResult(promoteAgentMessage(calls, props.threadId, props.messageId)),
  );
  const value = promotion.value;
  if (value === null) return null;
  if (value.type === "invalid_block") return <DecisionBlockNote reason={value.reason} />;
  if (value.type !== "card") return null;
  return (
    <DecisionCardView
      card={value.card}
      onChanged={async () => {
        await Promise.all([promotion.refresh(), refresh(inboxKey(value.card.projectId))]);
      }}
      {...(props.onEvidence === undefined ? {} : { onEvidence: props.onEvidence })}
    />
  );
}

export function AgentMessageDecision(props: {
  readonly threadId: ThreadId;
  readonly messageId: MessageId;
  readonly onEvidence?: (ref: ResearchEvidenceRef) => void;
}) {
  const canPromote = useResearchCan("cardFromAgentMessage");
  if (!canPromote) return null;
  return <AgentMessagePromotionView {...props} />;
}
