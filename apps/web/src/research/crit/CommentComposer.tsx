import type { ResearchReportId, ResearchReview } from "@ntpo/contracts";
import type { ReportBlock } from "@ntpo/shared/researchReportBlocks";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";

import { isResearchReason } from "../client";
import { useResearch, useResearchAction, useResearchResource } from "../context";
import { useResearchText } from "../i18n";
import { ResearchFailureNotice } from "../ui";
import { quoteWithinBlock } from "./critLogic";

function selectedTextWithin(blockText: string): string {
  const selection = globalThis.getSelection?.()?.toString() ?? "";
  return quoteWithinBlock(blockText, selection) ?? "";
}

export function CommentComposer(props: {
  readonly reportId: ResearchReportId;
  readonly expectedRound: number;
  readonly block: Pick<ReportBlock, "lineStart" | "lineEnd">;
  readonly blockText: string;
  readonly onAdded: (review: ResearchReview) => void;
  readonly onCancel: () => void;
}) {
  const text = useResearchText();
  const { calls } = useResearch();
  const review = useResearchResource(`review:${props.reportId}`, (research) =>
    research.reviewGet({ reportId: props.reportId }),
  );
  const action = useResearchAction();
  const [body, setBody] = useState("");
  const [quote, setQuote] = useState(() => selectedTextWithin(props.blockText));
  const lines = text.lines(props.block.lineStart, props.block.lineEnd);
  const quoteValid = quote.trim() === "" || quoteWithinBlock(props.blockText, quote) !== null;
  const ready = body.trim() !== "" && body.trim().length <= 4000 && quoteValid;

  const submit = async () => {
    if (!ready || action.pending) return;
    const trimmedQuote = quote.trim();
    const result = await action.run(() =>
      calls.reviewCommentAdd({
        reportId: props.reportId,
        expectedRound: props.expectedRound,
        lineStart: props.block.lineStart,
        lineEnd: props.block.lineEnd,
        body: body.trim(),
        ...(trimmedQuote === "" ? {} : { quote: trimmedQuote }),
      }),
    );
    if (result === null) return;
    if (result.ok) {
      props.onAdded(result.value);
      return;
    }
    if (isResearchReason(result.failure, "revision_conflict")) await review.refresh();
  };

  return (
    <form
      aria-label={text.commentOn(lines)}
      className="flex flex-col gap-1.5 rounded-md border border-border bg-background p-2"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <p className="text-2xs text-muted-foreground">{text.commentOn(lines)}</p>
      <Textarea
        size="sm"
        autoFocus
        aria-label={text.commentBody}
        placeholder={text.commentBody}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            void submit();
          }
          if (event.key === "Escape") props.onCancel();
        }}
      />
      <Input
        size="sm"
        aria-label={text.commentQuote}
        placeholder={text.commentQuote}
        aria-invalid={!quoteValid}
        value={quote}
        onChange={(event) => setQuote(event.target.value)}
      />
      <ResearchFailureNotice failure={action.failure} />
      <div className="flex justify-end gap-1.5">
        <Button size="xs" variant="ghost" onClick={props.onCancel}>
          {text.cancel}
        </Button>
        <Button type="submit" size="xs" aria-disabled={!ready || action.pending}>
          {text.addComment}
        </Button>
      </div>
    </form>
  );
}
