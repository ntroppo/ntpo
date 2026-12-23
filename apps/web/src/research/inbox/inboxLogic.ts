import type {
  MessageId,
  ResearchCardFromAgentMessageResult,
  ResearchDecisionCard,
  ResearchDecisionOption,
  ResearchEvidenceRef,
  ResearchInboxState,
  ThreadId,
} from "@ntpo/contracts";

import type { ResearchClient, ResearchFailure } from "../client";
import type { ResearchMessages } from "../i18n";
import type { RecordKind } from "../ui";

export const INBOX_TABS: ReadonlyArray<ResearchInboxState> = ["active", "hold", "read"];

export function inboxKey(projectId: string, tab?: ResearchInboxState): string {
  return tab === undefined ? `inbox:${projectId}` : `inbox:${projectId}:${tab}`;
}

const newestFirst = (a: ResearchDecisionCard, b: ResearchDecisionCard) =>
  a.updatedAt === b.updatedAt
    ? b.createdAt.localeCompare(a.createdAt)
    : b.updatedAt.localeCompare(a.updatedAt);

export function sortInbox(
  cards: ReadonlyArray<ResearchDecisionCard>,
  tab: ResearchInboxState,
): ReadonlyArray<ResearchDecisionCard> {
  return cards.filter((card) => card.inbox === tab).toSorted(newestFirst);
}

export function cardRecordKind(card: ResearchDecisionCard): RecordKind {
  return card.author === "agent" ? "proposal" : "user_card";
}

export function optionIndexForKey(
  card: Pick<ResearchDecisionCard, "options">,
  key: string,
): number | null {
  if (!/^[1-9]$/u.test(key)) return null;
  const index = Number(key) - 1;
  return index < card.options.length ? index : null;
}

export function evidenceRefLabel(text: ResearchMessages, ref: ResearchEvidenceRef): string {
  switch (ref.type) {
    case "evidence":
      return text.refEvidence;
    case "thread_run":
      return text.refRun;
    case "report_lines":
      return text.refReport(ref.version, text.lines(ref.lineStart, ref.lineEnd));
  }
}

export function lockedOption(
  card: ResearchDecisionCard,
  label: string | null,
): ResearchDecisionOption | null {
  return card.options.find((option) => option.label === label) ?? null;
}

export type DecisionBlockProblem = Exclude<
  Extract<ResearchCardFromAgentMessageResult, { type: "plain_text" }>["reason"],
  "no_block"
>;

export type AgentMessagePromotion =
  | { readonly type: "card"; readonly card: ResearchDecisionCard }
  | { readonly type: "plain" }
  | { readonly type: "invalid_block"; readonly reason: DecisionBlockProblem }
  | { readonly type: "failed"; readonly failure: ResearchFailure };

export function promotionFromResult(
  result: ResearchCardFromAgentMessageResult,
): AgentMessagePromotion {
  if (result.type === "card") return { type: "card", card: result.card };
  if (result.reason === "no_block") return { type: "plain" };
  return { type: "invalid_block", reason: result.reason };
}

export async function promoteAgentMessage(
  calls: Pick<ResearchClient, "cardFromAgentMessage">,
  threadId: ThreadId,
  messageId: MessageId,
): Promise<AgentMessagePromotion> {
  const result = await calls.cardFromAgentMessage({ threadId, messageId });
  if (!result.ok) return { type: "failed", failure: result.failure };
  return promotionFromResult(result.value);
}
