import { describe, expect, it } from "vite-plus/test";

import {
  createFakeResearch,
  directionPreviewFixture,
  feedbackDispatchFixture,
  feedbackPreviewFixture,
  fails,
  ok,
  PROJECT_ID,
  REPORT_ID,
  researchFails,
  SHA_A,
  SHA_B,
} from "../fixtures.testkit";
import {
  feedbackDispatchInput,
  findRequest,
  prepareFeedback,
  statusFromDispatch,
  statusFromRecord,
} from "./feedbackLogic";

const target = { projectId: PROJECT_ID, reportId: REPORT_ID as never };

describe("crit feedback dispatch", () => {
  it("previews the feedback markdown alone when direction is off", async () => {
    const preview = feedbackPreviewFixture();
    const fake = createFakeResearch({ reviewFeedbackPreview: () => ok(preview) });
    const result = await prepareFeedback(fake.calls, target);
    expect(result).toEqual({
      type: "ready",
      prepared: { preview, direction: null, sendText: preview.markdown },
    });
    expect(fake.inputsOf("directionContextPreview")).toEqual([]);
  });

  it("shows the direction bytes in front of the feedback when the digest matches", async () => {
    const preview = feedbackPreviewFixture({ expectedDirectionSha256: SHA_A });
    const direction = directionPreviewFixture();
    const fake = createFakeResearch({
      reviewFeedbackPreview: () => ok(preview),
      directionContextPreview: () => ok(direction),
    });
    const result = await prepareFeedback(fake.calls, target);
    expect(result).toMatchObject({
      type: "ready",
      prepared: { sendText: direction.payload.text + preview.markdown },
    });
  });

  it("asks for a fresh preview when the direction changed after the feedback preview", async () => {
    const fake = createFakeResearch({
      reviewFeedbackPreview: () => ok(feedbackPreviewFixture({ expectedDirectionSha256: SHA_B })),
      directionContextPreview: () => ok(directionPreviewFixture()),
    });
    expect(await prepareFeedback(fake.calls, target)).toEqual({ type: "direction_mismatch" });
  });

  it("sends the preview identity with the request id and the direction digest", () => {
    const preview = feedbackPreviewFixture({ expectedDirectionSha256: SHA_A });
    expect(feedbackDispatchInput(preview, "req-9")).toEqual({
      projectId: PROJECT_ID,
      reportId: REPORT_ID,
      threadId: preview.threadId,
      round: 2,
      version: 2,
      sha256: preview.sha256,
      expectedDirectionSha256: SHA_A,
      requestId: "req-9",
    });
  });

  it("maps each outcome: dispatched follows the run, unknown waits, not_submitted allows a new try", () => {
    const prepared = { preview: feedbackPreviewFixture(), direction: null, sendText: "x" };
    expect(statusFromDispatch(prepared, "req-1", ok(feedbackDispatchFixture()))).toMatchObject({
      phase: "dispatched",
    });
    expect(
      statusFromDispatch(prepared, "req-1", ok(feedbackDispatchFixture({ outcome: "unknown" }))),
    ).toMatchObject({ phase: "unknown", requestId: "req-1" });
    expect(
      statusFromDispatch(
        prepared,
        "req-1",
        ok(feedbackDispatchFixture({ outcome: "not_submitted" })),
      ),
    ).toMatchObject({ phase: "not_submitted" });
  });

  it("treats a lost response as unknown, and a research refusal as proven", () => {
    const prepared = { preview: feedbackPreviewFixture(), direction: null, sendText: "x" };
    expect(
      statusFromDispatch(prepared, "req-1", fails({ kind: "unavailable", message: "socket" })),
    ).toEqual({ phase: "unknown", prepared, requestId: "req-1", record: null });
    expect(statusFromDispatch(prepared, "req-1", researchFails("state_conflict"))).toMatchObject({
      phase: "refused",
      failure: { reason: "state_conflict" },
    });
  });

  it("reconciles an unknown send only from the history row with the same request id", () => {
    const prepared = { preview: feedbackPreviewFixture(), direction: null, sendText: "x" };
    const history = [
      {
        ...feedbackDispatchFixture({ requestId: "req-0" }),
        latestVersion: 2,
        currentRound: 2,
        answerVersion: null,
      },
      {
        ...feedbackDispatchFixture({ requestId: "req-1", outcome: "dispatched" }),
        latestVersion: 2,
        currentRound: 2,
        answerVersion: 3,
      },
    ];
    const record = findRequest(history, "req-1");
    expect(record?.requestId).toBe("req-1");
    expect(statusFromRecord(prepared, "req-1", record!)).toMatchObject({ phase: "dispatched" });
    expect(findRequest(history, "req-2")).toBeNull();
  });
});
