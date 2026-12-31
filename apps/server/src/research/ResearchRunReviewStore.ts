import { ResearchRunReview } from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { nowMs } from "./researchStudyFlowModel.ts";

// The model call stops at 120 seconds, so an older running row lost its server.
const ABANDONED_AFTER_MS = 150_000;
const MAX_LISTED = 200;
const reviewJson = Schema.fromJsonString(ResearchRunReview);
const decodeReview = Schema.decodeEffect(reviewJson);
const encodeReview = Schema.encodeEffect(reviewJson);

const interrupted = (review: ResearchRunReview): ResearchRunReview => ({
  ...review,
  status: "failed",
  finishedAt: review.startedAt + ABANDONED_AFTER_MS,
  failure: "interrupted",
});

export const listRunReviews = Effect.fn("ResearchRunReviewStore.list")(function* (studyId: string) {
  const sql = yield* SqlClient.SqlClient;
  const now = yield* nowMs;
  const rows = yield* sql<{ body: string }>`SELECT body FROM (
    SELECT rowid AS n, body, started_at FROM research_study_reviews
    WHERE study_id=${studyId} ORDER BY started_at DESC, rowid DESC LIMIT ${MAX_LISTED}
  ) ORDER BY started_at, n`;
  const reviews = yield* Effect.forEach(rows, ({ body }) => decodeReview(body));
  return reviews.map((review) =>
    review.status === "running" && now - review.startedAt > ABANDONED_AFTER_MS
      ? interrupted(review)
      : review,
  );
});

export const finishRunReview = Effect.fn("ResearchRunReviewStore.finish")(function* (
  review: ResearchRunReview,
) {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`UPDATE research_study_reviews
    SET status=${review.status}, body=${yield* encodeReview(review)}
    WHERE review_id=${review.reviewId} AND status='running'`;
});

/** False when the run already has a review in progress. */
export const insertRunReview = Effect.fn("ResearchRunReviewStore.insert")(function* (
  studyId: string,
  review: ResearchRunReview,
) {
  const sql = yield* SqlClient.SqlClient;
  const abandoned = yield* sql<{ body: string }>`SELECT body FROM research_study_reviews
    WHERE status='running' AND started_at<${review.startedAt - ABANDONED_AFTER_MS}`;
  yield* Effect.forEach(abandoned, ({ body }) =>
    decodeReview(body).pipe(Effect.map(interrupted), Effect.flatMap(finishRunReview)),
  );
  const added = yield* sql`INSERT INTO research_study_reviews
    (review_id, study_id, run_id, status, body, started_at)
    VALUES (${review.reviewId}, ${studyId}, ${review.runId}, ${review.status},
      ${yield* encodeReview(review)}, ${review.startedAt})
    ON CONFLICT DO NOTHING RETURNING review_id`;
  return added.length > 0;
});

export const countRunningReviews = Effect.fn("ResearchRunReviewStore.countRunning")(function* () {
  const sql = yield* SqlClient.SqlClient;
  const since = (yield* nowMs) - ABANDONED_AFTER_MS;
  const [row] = yield* sql<{ n: number }>`SELECT COUNT(*) AS n FROM research_study_reviews
    WHERE status='running' AND started_at>=${since}`;
  return row?.n ?? 0;
});
