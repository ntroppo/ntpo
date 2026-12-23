import { describe, expect, it } from "vite-plus/test";

import { commentFixture, reviewFixture } from "../fixtures.testkit";
import {
  commentsForRound,
  commentsOnBlock,
  driftView,
  placementBadge,
  quoteWithinBlock,
} from "./critLogic";

const drifted = commentFixture({
  id: "rcomment_drift",
  anchor: { version: 1, lineStart: 7, lineEnd: 8, text: "겹침 0.7%p", quote: "0.7%p" },
  placement: {
    status: "drifted",
    reason: "quote_missing",
    round: 2,
    version: 2,
    predicted: { lineStart: 9, lineEnd: 10 },
  },
});

describe("crit review logic", () => {
  it("shows a drifted comment's original quote next to its predicted lines", () => {
    const review = reviewFixture({ comments: [drifted] });
    expect(driftView(review.comments[0]!)).toEqual({
      quote: "0.7%p",
      original: { version: 1, lineStart: 7, lineEnd: 8 },
      predicted: { lineStart: 9, lineEnd: 10 },
      reason: "quote_missing",
    });
  });

  it("falls back to the anchored text when the drifted comment had no quote", () => {
    const review = reviewFixture({
      comments: [{ ...drifted, anchor: { ...drifted.anchor, quote: null } }],
    });
    expect(driftView(review.comments[0]!)?.quote).toBe("겹침 0.7%p");
    expect(driftView(reviewFixture().comments[0]!)).toBeNull();
  });

  it("badges resolved, relocated, edited and drifted placements apart", () => {
    const base = { round: 2, version: 2, lineStart: 1, lineEnd: 1, start: 0, end: 1 };
    expect(placementBadge({ status: "resolved", reason: "in_place", ...base })).toBe("in_place");
    expect(placementBadge({ status: "resolved", reason: "relocated", ...base })).toBe("relocated");
    expect(placementBadge({ status: "edited", reason: "similar", ...base })).toBe("edited");
    expect(placementBadge(reviewFixture({ comments: [drifted] }).comments[0]!.placement)).toBe(
      "drifted",
    );
  });

  it("lists the open round's comments and keeps drifted ones off the text", () => {
    const review = reviewFixture({ comments: [commentFixture(), drifted] });
    expect(commentsForRound(review, 2).map((comment) => comment.id)).toEqual([
      "rcomment_one",
      "rcomment_drift",
    ]);
    expect(commentsOnBlock(review.comments, { lineStart: 3, lineEnd: 3 })).toHaveLength(1);
    expect(commentsOnBlock(review.comments, { lineStart: 9, lineEnd: 10 })).toHaveLength(0);
  });

  it("accepts a quote only when it is inside the commented block", () => {
    expect(quoteWithinBlock("온도 4가 가장 높아요.", " 가장 높아요 ")).toBe("가장 높아요");
    expect(quoteWithinBlock("온도 4가 가장 높아요.", "시드")).toBeNull();
    expect(quoteWithinBlock("abc", "")).toBeNull();
  });
});
