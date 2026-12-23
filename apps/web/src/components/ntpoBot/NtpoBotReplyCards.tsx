import type { EnvironmentId } from "@ntpo/contracts";
import type { ReactNode } from "react";

import { MarkdownTableCopyOnCard } from "../chat/markdownTableCopyOnCard";
import { NtpoBotLinkedText } from "./NtpoBotLinkedText";
import { ntpoBotReplyMarkdownPlugins } from "./ntpoBotReplyMarkdown";
import type { NtpoBotReplySplit } from "./ntpoBotReplyParts";

/**
 * One bot answer drawn as a stack of cards: the text around each table, and each table on a card
 * of its own. A card carries the reply's definitions, so a reference written after its table still
 * resolves. The last card ends with `trail`.
 */
export function NtpoBotReplyCards({
  reply,
  environmentId,
  trail,
}: {
  readonly reply: NtpoBotReplySplit;
  readonly environmentId: EnvironmentId | null;
  readonly trail: ReactNode;
}) {
  const last = reply.parts.length - 1;
  const markdownPlugins =
    reply.linkUrls === undefined ? undefined : ntpoBotReplyMarkdownPlugins(reply.linkUrls);
  return (
    <div className="flex w-full max-w-[min(100%,34rem)] min-w-0 flex-col items-start gap-1">
      {reply.parts.map((part, index) =>
        part.kind === "table" ? (
          <div
            // oxlint-disable-next-line react/no-array-index-key -- parts are positional and never reorder
            key={index}
            className="ntpo-bot-prose ntpo-bot-card ntpo-bot-table w-full min-w-0"
          >
            <MarkdownTableCopyOnCard value>
              <NtpoBotLinkedText
                text={part.source}
                environmentId={environmentId}
                {...(markdownPlugins === undefined ? {} : { markdownPlugins })}
              />
            </MarkdownTableCopyOnCard>
            {index === last ? trail : null}
          </div>
        ) : (
          <div
            // oxlint-disable-next-line react/no-array-index-key -- parts are positional and never reorder
            key={index}
            className="ntpo-bot-prose ntpo-bot-card w-fit max-w-full min-w-0"
          >
            <NtpoBotLinkedText
              text={part.source}
              environmentId={environmentId}
              {...(markdownPlugins === undefined ? {} : { markdownPlugins })}
            />
            {index === last ? trail : null}
          </div>
        ),
      )}
    </div>
  );
}
