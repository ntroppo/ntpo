import type { ProjectId, ResearchStudyState } from "@ntpo/contracts";
import { subscribeDocumentReturn } from "~/lib/documentActivity";
import type { ResearchClient } from "../client";
import { refreshResources } from "../resource";
import { ACTIVE_RUN } from "./decisionFlowModel";

const LOCAL_POLL_STEPS_MS = [1500, 3000, 6000, 12_000] as const;
const REMOTE_POLL_STEPS_MS = [5000, 10_000, 20_000] as const;

/** What a reader would notice changing. Live sample progress is left out: it has no report to refresh. */
const studySignature = (state: ResearchStudyState) =>
  [
    state.latestReportId ?? "",
    state.coordinator.status,
    ...state.runs.map((run) => run.runId + ":" + run.status),
    ...state.questions.map((question) => question.id + ":" + question.status),
    ...(state.reviews ?? []).map((review) => review.reviewId + ":" + review.status),
  ].join("|");

/** How to poll: `observeOnly` reads the state without asking the coordinator for a tick. */
export function studyPollMode(state: ResearchStudyState | null, reviewing: boolean) {
  const active = state?.runs.filter((run) => ACTIVE_RUN.has(run.status)) ?? [];
  const remote = active.some((run) => run.targetMode === "ssh");
  const waitsForReview =
    reviewing && active.length === 0 && state?.coordinator.status !== "reconciling";
  // The server monitor already observes dispatched SSH runs and backs off on
  // disconnect. Queued commands still need a coordinator tick for dispatch.
  const observeOnly =
    waitsForReview ||
    (remote && active.every((run) => run.targetMode === "ssh" && run.status !== "queued"));
  return { observeOnly, slow: remote || waitsForReview };
}

/** Polls one study until stopped, slowing down while nothing changes and pausing in a hidden tab. */
export function startStudyPolling(
  calls: ResearchClient,
  options: {
    readonly projectId: ProjectId;
    readonly studyId: string;
    readonly observeOnly: boolean;
    readonly slow: boolean;
    /** The state on screen, so a change the first poll finds still refreshes the reports. */
    readonly shown: ResearchStudyState | null;
    readonly onState: (state: ResearchStudyState) => void;
  },
): () => void {
  const { projectId, studyId } = options;
  const steps = options.slow ? REMOTE_POLL_STEPS_MS : LOCAL_POLL_STEPS_MS;
  const input = { projectId, studyId };
  let seen = options.shown ? studySignature(options.shown) : "";
  let step = 0;
  let stopped = false;
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const visible = () => document.visibilityState !== "hidden";
  const schedule = () => {
    clearTimeout(timer);
    if (!stopped && visible()) timer = setTimeout(poll, steps[step]);
  };
  const poll = () => {
    clearTimeout(timer);
    // Hiding the tab does not cancel a timer that is already set.
    if (stopped || pending || !visible()) return;
    pending = true;
    void (options.observeOnly ? calls.studyStateGet(input) : calls.studyTick(input))
      .then((result) => {
        if (stopped) return;
        step = Math.min(step + 1, steps.length - 1);
        if (!result.ok) return;
        const signature = studySignature(result.value);
        const changed = seen !== "" && signature !== seen;
        if (signature !== seen) step = 0;
        seen = signature;
        options.onState(result.value);
        if (!changed) return;
        void refreshResources(calls, `reports:${projectId}`);
        void refreshResources(calls, "review:");
      })
      .finally(() => {
        pending = false;
        schedule();
      });
  };

  const unsubscribe = subscribeDocumentReturn(poll);
  schedule();
  return () => {
    stopped = true;
    clearTimeout(timer);
    unsubscribe();
  };
}
