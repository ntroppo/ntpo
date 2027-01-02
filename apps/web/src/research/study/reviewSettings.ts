import { useAtomValue } from "@effect/atom-react";
import {
  autoReviewApplies,
  EnvironmentId,
  RESEARCH_AUTO_REVIEW_WINDOW_MS,
  type ResearchReviewStart,
  type ResearchStudyRun,
  type ResearchStudyState,
  type ServerSettings,
} from "@ntpo/contracts";
import { Atom } from "effect/reactivity";
import { use } from "react";
import { useEnvironmentProviders } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { ResearchHost } from "../context";

const noSettings = Atom.make((): ServerSettings | null => null);

/** Review settings of the environment that owns the study, not of this device. */
export function useReviewSettings() {
  const host = use(ResearchHost);
  const settings = useAtomValue(
    host === undefined ? noSettings : serverEnvironment.settingsValueAtom(EnvironmentId.make(host)),
  );
  return {
    start: settings?.researchReviewStart ?? "manual",
    hidesConclusion: settings?.researchReviewHidesConclusion ?? true,
    selection: settings?.researchReviewModelSelection ?? null,
  };
}

export interface ReviewerName {
  readonly driver: string | null;
  readonly name: string;
}

export function useReviewerNames() {
  const host = use(ResearchHost);
  const providers = useEnvironmentProviders();
  const known = host === undefined ? [] : (providers.get(EnvironmentId.make(host)) ?? []);
  return (reviewer: { readonly instanceId: string; readonly model: string }): ReviewerName => {
    const provider = known.find((candidate) => candidate.instanceId === reviewer.instanceId);
    const model = provider?.models.find((candidate) => candidate.slug === reviewer.model);
    return { driver: provider?.driver ?? null, name: model?.name ?? reviewer.model };
  };
}

// Matches the server's `rounded`, which treats values equal to 12 digits as no difference.
const rounded = (value: number) => Number(value.toPrecision(12));

/**
 * Whether the server skips this run's automatic review. The state carries no assessment, so this
 * reads what an inconclusive one leaves behind: a check that did not pass, equal values, or, for a
 * difference within noise, a next question that offers more samples.
 */
function checksWereInconclusive(state: ResearchStudyState, run: ResearchStudyRun): boolean {
  if (run.checks?.some((check) => check.status !== "passed")) return true;
  const { baselineValue, conditionValue } = run;
  if (
    baselineValue !== null &&
    conditionValue !== null &&
    rounded(baselineValue) === rounded(conditionValue)
  )
    return true;
  // The server opens this question in the same write, with the same time, that settles the run.
  return state.questions.some(
    (question) =>
      question.id.startsWith("q2_next_") &&
      question.createdAt === run.finishedAt &&
      question.options.some((option) => option.samplesOverride != null),
  );
}

/** Whether a review is running or an automatic one is still due, so the study keeps refreshing. */
export function reviewPending(
  state: ResearchStudyState | null,
  start: ResearchReviewStart,
  now: number,
): boolean {
  if (!state?.reviews) return false;
  if (state.reviews.some((review) => review.status === "running")) return true;
  if (!autoReviewApplies(start, state.study?.autoReview ?? false)) return false;
  const reviewed = new Set(state.reviews.map((review) => review.runId));
  return state.runs.some(
    (run) =>
      run.status === "completed" &&
      run.finishedAt != null &&
      now - run.finishedAt < RESEARCH_AUTO_REVIEW_WINDOW_MS &&
      !reviewed.has(run.runId) &&
      !checksWereInconclusive(state, run),
  );
}
