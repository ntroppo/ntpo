import type { PullRequestReviewVerdict } from "@ntpo/contracts";

export const VERDICT_LABELS: Record<PullRequestReviewVerdict, string> = {
  comment: "review",
  approve: "approve",
  "request-changes": "request changes on",
};
