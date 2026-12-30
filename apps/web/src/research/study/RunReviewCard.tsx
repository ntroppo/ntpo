import {
  autoReviewApplies,
  reviewDecisionEntryId,
  type ResearchRunReview,
  type ResearchRunReviewFailure,
  type ResearchStudyRun,
  type ResearchStudyState,
} from "@ntpo/contracts";
import { useState } from "react";
import { LoadingText } from "~/components/micro/loading";
import { Button } from "~/components/ui/button";
import { useResearch, useResearchAction, useResearchCan, useResearchResource } from "../context";
import { ResearchFailureNotice } from "../ui";
import { elapsedLabel, FlowCard, FlowStatus, type FlowMark } from "./DecisionFlowCard";
import type { DecisionFlowNode, RunReviewView } from "./decisionFlowModel";
import { Reviewer, ReviewRouteSelect, routeKey } from "./ReviewRouteSelect";
import { useReviewerNames, useReviewSettings } from "./reviewSettings";

const caption = "text-meta text-muted-foreground";

interface ReviewActions {
  readonly state: ResearchStudyState;
  readonly run: ResearchStudyRun;
  readonly ko: boolean;
  readonly onChanged: ((next: ResearchStudyState) => void) | undefined;
}

/** Model choice and start button; the model list is requested only once this is on screen. */
export function ReviewStart({
  state,
  run,
  ko,
  onChanged,
  retry = false,
}: ReviewActions & { readonly retry?: boolean }) {
  const { calls } = useResearch();
  const canStart = useResearchCan("studyReviewStart");
  const canList = useResearchCan("masterModels");
  const allowed = canStart && canList && onChanged !== undefined;
  const settings = useReviewSettings();
  const models = useResearchResource(
    "masterModels",
    (research) => research.masterModels({}),
    allowed,
  );
  const action = useResearchAction();
  const [chosen, choose] = useState<string | null>(null);
  const study = state.study;
  if (!allowed || !study)
    return <p className={caption}>{ko ? "아직 검수하지 않았어요" : "Not reviewed yet"}</p>;
  if (models.failure && !models.loading)
    return <ResearchFailureNotice failure={models.failure} onRetry={() => void models.refresh()} />;
  if (models.value === null)
    return (
      <LoadingText className="text-detail">
        {ko ? "모델 불러오는 중" : "Loading models"}
      </LoadingText>
    );
  const preferred = chosen ?? (settings.selection ? routeKey(settings.selection) : null);
  const route = models.value.find((item) => routeKey(item) === preferred) ?? models.value[0];
  if (!route)
    return (
      <>
        <p className={caption}>
          {ko
            ? "검수할 모델이 없어요. 설정에서 AI 서비스를 연결해 주세요."
            : "No review model. Connect an AI provider in Settings."}
        </p>
        <div>
          <Button size="compact" variant="outline" onClick={() => void models.refresh()}>
            {ko ? "다시 확인" : "Check again"}
          </Button>
        </div>
      </>
    );
  const start = async () => {
    const result = await action.run(() =>
      calls.studyReviewStart({
        projectId: study.projectId,
        studyId: study.studyId,
        runId: run.runId,
        route,
        blind: settings.hidesConclusion,
      }),
    );
    if (result?.ok) onChanged(result.value);
  };
  return (
    <>
      <ReviewRouteSelect
        routes={models.value}
        route={route}
        disabled={action.pending}
        ko={ko}
        onChange={choose}
      />
      <p className={caption}>
        {settings.hidesConclusion
          ? ko
            ? "작성자 결론은 숨기고 보내요"
            : "Sent without the author's conclusion"
          : ko
            ? "작성자 결론도 함께 보내요"
            : "Sent with the author's conclusion"}
      </p>
      <div>
        <Button
          size="compact"
          variant="outline"
          disabled={action.pending}
          onClick={() => void start()}
        >
          {retry ? (ko ? "다시 검수" : "Review again") : ko ? "검수 시작" : "Start review"}
        </Button>
      </div>
      <ResearchFailureNotice failure={action.failure} />
    </>
  );
}

function failureLine(failure: ResearchRunReviewFailure | null, ko: boolean): string {
  switch (failure) {
    case "no_model":
      return ko ? "설정한 검수 모델을 쓸 수 없어요" : "The review model is not available";
    case "too_large":
      return ko ? "근거가 너무 커서 보내지 못했어요" : "The evidence was too large to send";
    case "interrupted":
      return ko ? "서버가 다시 시작돼 검수가 끊겼어요" : "The server restarted during the review";
    default:
      return ko ? "모델이 답을 보내지 못했어요" : "The model did not return an answer";
  }
}

export function draftFromReview(label: string, review: ResearchRunReview, ko: boolean): string {
  const { verdict } = review;
  if (!verdict) return "";
  return ko
    ? `${label} 검수에서 문제가 나왔어요.\n이유: ${verdict.reason}\n제안: ${verdict.proposal}\n\n이 제안을 반영한 다음 실험 계획을 세워 주세요. 실행하기 전에 먼저 보여 주세요.`
    : `The review of ${label} found a problem.\nReason: ${verdict.reason}\nProposal: ${verdict.proposal}\n\nPlan the next experiment with this proposal, and show me the plan before running it.`;
}

function ReviewDecision({
  state,
  run,
  review,
  label,
  primary,
  ko,
  onChanged,
  onDraft,
}: ReviewActions & {
  readonly review: ResearchRunReview;
  readonly label: string;
  readonly primary: boolean;
  readonly onDraft: ((prompt: string) => void) | undefined;
}) {
  const { calls } = useResearch();
  const canDecide = useResearchCan("studyEntryAdd");
  const action = useResearchAction();
  const study = state.study;
  const verdict = review.verdict;
  if (!study || !verdict) return null;
  const decide = async (kind: "keep" | "revise") => {
    const result = await action.run(() =>
      calls.studyEntryAdd({
        projectId: study.projectId,
        studyId: study.studyId,
        entryId: reviewDecisionEntryId(review.reviewId),
        kind,
        runId: run.runId,
        text:
          kind === "revise"
            ? (verdict.proposal || verdict.reason).slice(0, 2000)
            : ko
              ? "검수 의견을 확인하고 이 결과를 그대로 두기로 했어요."
              : "Read the review and left this result as it is.",
      }),
    );
    if (!result?.ok) return;
    onChanged?.(result.value);
    if (kind === "revise") onDraft?.(draftFromReview(label, review, ko));
  };
  return (
    <div className="mt-1 space-y-2 border-t border-warning/40 pt-2">
      {verdict.proposal && (
        <p className="text-detail text-foreground wrap-anywhere">
          {ko ? "제안: " : "Proposal: "}
          {verdict.proposal}
        </p>
      )}
      {canDecide && onChanged && (
        <>
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="compact"
              variant={primary ? "default" : "outline"}
              disabled={action.pending}
              onClick={() => void decide("revise")}
            >
              {ko ? "수정 · 재실험" : "Revise & rerun"}
            </Button>
            <Button
              size="compact"
              variant="outline"
              disabled={action.pending}
              onClick={() => void decide("keep")}
            >
              {ko ? "그대로 두기" : "Leave as is"}
            </Button>
          </div>
          <p className={caption}>
            {ko ? "누르기 전에는 아무것도 실행되지 않아요" : "Nothing runs until you choose"}
          </p>
        </>
      )}
      <ResearchFailureNotice failure={action.failure} />
    </div>
  );
}

const judgmentMark = (view: RunReviewView): FlowMark | null => {
  switch (view.latest?.verdict?.judgment) {
    case "consistent":
      return "passed";
    case "inconsistent":
      return "failed";
    case "inconclusive":
      return "unsure";
    default:
      return null;
  }
};

export function judgmentLabel(review: ResearchRunReview | null, ko: boolean): string | undefined {
  switch (review?.verdict?.judgment) {
    case "consistent":
      return ko ? "근거와 일치" : "Matches the evidence";
    case "inconsistent":
      return ko ? "근거와 어긋남" : "Does not match the evidence";
    case "inconclusive":
      return ko ? "판단 보류" : "Inconclusive";
    default:
      return undefined;
  }
}

export function RunReviewCard({
  node,
  view,
  state,
  now,
  primary,
  selected,
  inChain,
  ko,
  onSelect,
  onChanged,
  onDraft,
}: {
  readonly node: DecisionFlowNode;
  readonly view: RunReviewView;
  readonly state: ResearchStudyState;
  readonly now: number;
  readonly primary: boolean;
  readonly selected: boolean;
  readonly inChain: boolean;
  readonly ko: boolean;
  readonly onSelect: () => void;
  readonly onChanged: ((next: ResearchStudyState) => void) | undefined;
  readonly onDraft: ((prompt: string) => void) | undefined;
}) {
  const nameOf = useReviewerNames();
  const { start } = useReviewSettings();
  const { run } = node;
  if (!run) return null;
  const { stage, latest, decision } = view;
  const actions = { state, run, ko, onChanged };
  const verdict = judgmentLabel(latest, ko);
  const elapsed = latest ? elapsedLabel(latest.startedAt, latest.finishedAt, now, ko) : null;
  const automatic = autoReviewApplies(start, state.study?.autoReview ?? false);
  return (
    <FlowCard
      node={node}
      selected={selected}
      inChain={inChain}
      onSelect={onSelect}
      mark={judgmentMark(view)}
      markLabel={verdict}
      title={
        <span className="text-sm leading-5 font-semibold text-foreground">
          {`${node.badge} · ${node.title}`}
        </span>
      }
    >
      {latest?.reviewer && (
        <p className={`flex min-w-0 items-center gap-1 ${caption}`}>
          <Reviewer name={nameOf(latest.reviewer)} />
          {elapsed && <span className="shrink-0">· {elapsed}</span>}
        </p>
      )}
      {stage === "waiting" && (
        <p className={caption}>
          {automatic
            ? ko
              ? "실험이 끝나면 자동으로 시작해요"
              : "Starts automatically when the run finishes"
            : ko
              ? "실험이 끝나면 시작할 수 있어요"
              : "Available when the run finishes"}
        </p>
      )}
      {stage === "running" && (
        <>
          <p className="text-detail text-foreground">
            {ko ? "측정값과 근거를 읽고 있어요" : "Reading the measurements and evidence"}
          </p>
          <FlowStatus tone="info">{ko ? "검수 중" : "Reviewing"}</FlowStatus>
        </>
      )}
      {latest?.verdict && (
        <>
          <p className="line-clamp-4 text-detail text-foreground wrap-anywhere">
            {latest.verdict.reason}
          </p>
          <FlowStatus tone={node.tone}>
            {stage === "attention"
              ? `${verdict} · ${ko ? "내 차례" : "your turn"}`
              : stage === "resolved"
                ? `${verdict} · ${
                    decision?.kind === "revise"
                      ? ko
                        ? "재실험하기로 함"
                        : "rerun chosen"
                      : ko
                        ? "그대로 두기로 함"
                        : "left as is"
                  }`
                : verdict}
          </FlowStatus>
        </>
      )}
      {stage === "failed" && (
        <FlowStatus tone="destructive">{failureLine(latest?.failure ?? null, ko)}</FlowStatus>
      )}
      {(stage === "ready" || stage === "failed") && (
        <div className="relative mt-1 flex min-w-0 flex-col gap-1.5">
          <ReviewStart {...actions} retry={stage === "failed"} />
        </div>
      )}
      {stage === "attention" && latest && (
        <div className="relative">
          <ReviewDecision
            {...actions}
            review={latest}
            label={`${node.title}(${run.conditionLabel})`}
            primary={primary}
            onDraft={onDraft}
          />
        </div>
      )}
    </FlowCard>
  );
}
