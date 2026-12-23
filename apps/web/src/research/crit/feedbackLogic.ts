import type {
  ProjectId,
  ResearchDirectionPreview,
  ResearchFeedbackDispatch,
  ResearchFeedbackPreview,
  ResearchReportId,
} from "@ntpo/contracts";

import { randomUUID } from "~/lib/utils";

import type { ResearchClient, ResearchFailure, ResearchInput, ResearchOutput } from "../client";

export interface FeedbackTarget {
  readonly projectId: ProjectId;
  readonly reportId: ResearchReportId;
}

export interface PreparedFeedback {
  readonly preview: ResearchFeedbackPreview;
  readonly direction: ResearchDirectionPreview | null;
  readonly sendText: string;
}

export type PrepareResult =
  | { readonly type: "ready"; readonly prepared: PreparedFeedback }
  | { readonly type: "direction_mismatch" }
  | { readonly type: "failed"; readonly failure: ResearchFailure };

export async function prepareFeedback(
  calls: Pick<ResearchClient, "reviewFeedbackPreview" | "directionContextPreview">,
  target: FeedbackTarget,
): Promise<PrepareResult> {
  const preview = await calls.reviewFeedbackPreview(target);
  if (!preview.ok) return { type: "failed", failure: preview.failure };
  const expected = preview.value.expectedDirectionSha256;
  if (expected === null) {
    return {
      type: "ready",
      prepared: { preview: preview.value, direction: null, sendText: preview.value.markdown },
    };
  }
  const direction = await calls.directionContextPreview({ projectId: target.projectId });
  if (!direction.ok) return { type: "failed", failure: direction.failure };
  if (!direction.value.enabled || direction.value.payload.sha256 !== expected) {
    return { type: "direction_mismatch" };
  }
  return {
    type: "ready",
    prepared: {
      preview: preview.value,
      direction: direction.value,
      sendText: direction.value.payload.text + preview.value.markdown,
    },
  };
}

export function feedbackDispatchInput(
  preview: ResearchFeedbackPreview,
  requestId: string,
): ResearchInput<"reviewFeedbackDispatch"> {
  return {
    projectId: preview.projectId,
    reportId: preview.reportId,
    threadId: preview.threadId,
    round: preview.round,
    version: preview.version,
    sha256: preview.sha256,
    expectedDirectionSha256: preview.expectedDirectionSha256,
    requestId,
  };
}

export type FeedbackStatus =
  | { readonly phase: "idle" }
  | { readonly phase: "preparing" }
  | { readonly phase: "confirming"; readonly prepared: PreparedFeedback }
  | {
      readonly phase: "dispatching";
      readonly prepared: PreparedFeedback;
      readonly requestId: string;
    }
  | { readonly phase: "dispatched"; readonly record: ResearchFeedbackDispatch }
  | {
      readonly phase: "unknown";
      readonly prepared: PreparedFeedback;
      readonly requestId: string;
      readonly record: ResearchFeedbackDispatch | null;
    }
  | { readonly phase: "not_submitted"; readonly record: ResearchFeedbackDispatch | null }
  | { readonly phase: "refused"; readonly failure: ResearchFailure }
  | { readonly phase: "direction_mismatch" };

export function statusFromDispatch(
  prepared: PreparedFeedback,
  requestId: string,
  result: Awaited<ReturnType<ResearchClient["reviewFeedbackDispatch"]>>,
): FeedbackStatus {
  if (result.ok) return statusFromRecord(prepared, requestId, result.value);
  const failure = result.failure;
  if (failure.kind === "research") return { phase: "refused", failure };
  if (failure.kind === "authorization") return { phase: "refused", failure };
  return { phase: "unknown", prepared, requestId, record: null };
}

export function statusFromRecord(
  prepared: PreparedFeedback,
  requestId: string,
  record: ResearchFeedbackDispatch,
): FeedbackStatus {
  switch (record.outcome) {
    case "dispatched":
      return { phase: "dispatched", record };
    case "not_submitted":
      return { phase: "not_submitted", record };
    case "unknown":
      return { phase: "unknown", prepared, requestId, record };
  }
}

export function findRequest(
  history: ReadonlyArray<ResearchOutput<"reviewFeedbackHistory">[number]>,
  requestId: string,
): ResearchFeedbackDispatch | null {
  return history.find((record) => record.requestId === requestId) ?? null;
}

export function newRequestId(): string {
  return randomUUID();
}
