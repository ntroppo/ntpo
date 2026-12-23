import type { ResearchReview, ResearchReviewComment } from "@ntpo/contracts";

import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";

import { useResearch, useResearchAction, useResearchCan } from "../context";
import { useResearchText } from "../i18n";
import { ResearchFailureNotice } from "../ui";
import { driftView, placementBadge, placementBadgeText, placementLines } from "./critLogic";

function PlacementBadge(props: { readonly comment: ResearchReviewComment }) {
  const text = useResearchText();
  const badge = placementBadge(props.comment.placement);
  return (
    <span
      data-placement={badge}
      className={cn(
        "inline-flex h-5 items-center rounded-sm border px-1.5 text-sm font-medium",
        badge === "drifted"
          ? "border-warning/30 bg-warning/10 text-warning-foreground"
          : "border-border text-muted-foreground",
        badge === "edited" && "border-dashed",
      )}
    >
      {placementBadgeText(text, badge)}
    </span>
  );
}

export function DriftedAnchor(props: { readonly comment: ResearchReviewComment }) {
  const text = useResearchText();
  const drift = driftView(props.comment);
  if (drift === null) return null;
  return (
    <div className="grid grid-cols-1 gap-2 @md/comments:grid-cols-2" data-testid="drifted-anchor">
      <figure className="min-w-0 border-t border-border/70 pt-4">
        <figcaption className="text-meta text-muted-foreground">
          {text.originalQuote} · {text.versionLabel(drift.original.version)}{" "}
          {text.lines(drift.original.lineStart, drift.original.lineEnd)}
        </figcaption>
        <blockquote className="mt-1 whitespace-pre-wrap wrap-anywhere text-sm leading-relaxed text-foreground">
          {drift.quote}
        </blockquote>
      </figure>
      <div className="min-w-0 border-t border-border/70 pt-4 text-sm">
        <p className="text-foreground">
          {drift.predicted === null
            ? text.noPrediction
            : text.predictedAt(text.lines(drift.predicted.lineStart, drift.predicted.lineEnd))}
        </p>
        <p className="text-muted-foreground">{text.driftReason[drift.reason]}</p>
      </div>
    </div>
  );
}

export function ReviewComments(props: {
  readonly comments: ReadonlyArray<ResearchReviewComment>;
  readonly onReview: (review: ResearchReview) => void;
  readonly onFocusLines?: (lineStart: number) => void;
}) {
  const text = useResearchText();
  const { calls } = useResearch();
  const canSetState = useResearchCan("reviewCommentSetState");
  const action = useResearchAction();
  const setState = async (comment: ResearchReviewComment) => {
    if (!canSetState || action.pending) return;
    const result = await action.run(() =>
      calls.reviewCommentSetState({
        commentId: comment.id,
        state: comment.state === "open" ? "resolved" : "open",
      }),
    );
    if (result?.ok) props.onReview(result.value);
  };
  return (
    <section
      aria-label={text.commentsTitle}
      className="@container/comments flex min-w-0 flex-col gap-3 wrap-anywhere [:lang(ko)]:break-keep"
    >
      <ResearchFailureNotice failure={action.failure} />
      {props.comments.length === 0 ? (
        <p className="py-4 text-center text-reading text-muted-foreground">{text.commentsEmpty}</p>
      ) : null}
      <ul className="flex flex-col gap-1.5">
        {props.comments.map((comment) => {
          const lines = placementLines(comment.placement);
          return (
            <li
              key={comment.id}
              data-comment-id={comment.id}
              data-comment-state={comment.state}
              className={cn(
                "flex flex-col gap-1.5 border-t border-border/70 pt-4",
                comment.state === "resolved" && "bg-muted/30",
              )}
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <PlacementBadge comment={comment} />
                {lines !== null && comment.placement.status !== "drifted" ? (
                  props.onFocusLines ? (
                    <Button
                      size="xs"
                      variant="link"
                      onClick={() => props.onFocusLines?.(lines.lineStart)}
                    >
                      {text.lines(lines.lineStart, lines.lineEnd)}
                    </Button>
                  ) : (
                    <span className="text-sm text-muted-foreground">
                      {text.lines(lines.lineStart, lines.lineEnd)}
                    </span>
                  )
                ) : null}
                {comment.carriedForward ? (
                  <span className="text-sm text-muted-foreground">{text.carriedForward}</span>
                ) : null}
                {comment.state === "resolved" ? (
                  <span className="text-sm text-muted-foreground">{text.resolvedState}</span>
                ) : null}
                <span className="flex-1" />
                <Button
                  size="xs"
                  variant="ghost"
                  aria-disabled={!canSetState || action.pending}
                  onClick={() => void setState(comment)}
                >
                  {comment.state === "open" ? text.resolveComment : text.reopenComment}
                </Button>
              </div>
              <DriftedAnchor comment={comment} />
              <p className="whitespace-pre-wrap wrap-anywhere text-sm leading-relaxed text-foreground">
                {comment.body}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
