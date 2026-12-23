import type {
  ResearchCommentPlacement,
  ResearchReview,
  ResearchReviewComment,
  ResearchReviewRound,
} from "@ntpo/contracts";
import type { ReportBlock } from "@ntpo/shared/researchReportBlocks";

import type { ResearchMessages } from "../i18n";

export type PlacementBadge = "in_place" | "relocated" | "edited" | "drifted";

export function placementBadge(placement: ResearchCommentPlacement): PlacementBadge {
  if (placement.status === "drifted") return "drifted";
  if (placement.status === "edited") return "edited";
  return placement.reason === "relocated" ? "relocated" : "in_place";
}

export function placementBadgeText(text: ResearchMessages, badge: PlacementBadge): string {
  return {
    in_place: text.placementResolved,
    relocated: text.placementRelocated,
    edited: text.placementEdited,
    drifted: text.placementDrifted,
  }[badge];
}

export interface PlacedLines {
  readonly lineStart: number;
  readonly lineEnd: number;
}

export function placementLines(placement: ResearchCommentPlacement): PlacedLines | null {
  if (placement.status === "drifted") return placement.predicted;
  return { lineStart: placement.lineStart, lineEnd: placement.lineEnd };
}

export interface DriftView {
  readonly quote: string;
  readonly original: PlacedLines & { readonly version: number };
  readonly predicted: PlacedLines | null;
  readonly reason: Extract<ResearchCommentPlacement, { status: "drifted" }>["reason"];
}

export function driftView(comment: ResearchReviewComment): DriftView | null {
  const placement = comment.placement;
  if (placement.status !== "drifted") return null;
  return {
    quote: comment.anchor.quote ?? comment.anchor.text,
    original: {
      version: comment.anchor.version,
      lineStart: comment.anchor.lineStart,
      lineEnd: comment.anchor.lineEnd,
    },
    predicted: placement.predicted,
    reason: placement.reason,
  };
}

export function openRound(review: ResearchReview): ResearchReviewRound | null {
  return review.rounds.find((round) => round.state === "open") ?? null;
}

export function roundByNumber(review: ResearchReview, round: number): ResearchReviewRound | null {
  return review.rounds.find((entry) => entry.round === round) ?? null;
}

export function commentsForRound(
  review: ResearchReview,
  round: number,
): ReadonlyArray<ResearchReviewComment> {
  const visible =
    round === review.currentRound
      ? review.comments.filter((comment) => comment.placement.round === round)
      : review.comments.filter(
          (comment) => comment.roundOpened <= round && comment.placement.round >= round,
        );
  return visible.toSorted((a, b) => {
    const aLines = placementLines(a.placement);
    const bLines = placementLines(b.placement);
    if (aLines === null || bLines === null) return aLines === null ? 1 : -1;
    return aLines.lineStart - bLines.lineStart || a.createdAt.localeCompare(b.createdAt);
  });
}

export function linesOverlap(a: PlacedLines, b: PlacedLines): boolean {
  return a.lineStart <= b.lineEnd && b.lineStart <= a.lineEnd;
}

export function commentsOnBlock(
  comments: ReadonlyArray<ResearchReviewComment>,
  block: Pick<ReportBlock, "lineStart" | "lineEnd">,
): ReadonlyArray<ResearchReviewComment> {
  return comments.filter((comment) => {
    const lines = placementLines(comment.placement);
    return lines !== null && comment.placement.status !== "drifted" && linesOverlap(lines, block);
  });
}

export function quoteWithinBlock(blockText: string, selection: string): string | null {
  const quote = selection.trim();
  if (quote === "" || quote.length > 2000) return null;
  return blockText.includes(quote) ? quote : null;
}
