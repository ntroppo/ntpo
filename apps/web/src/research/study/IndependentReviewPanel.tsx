import type {
  MasterRoute,
  ResearchIndependentReviewPoint,
  ResearchIndependentReviewResult,
  ResearchReportId,
} from "@ntpo/contracts";
import { useState } from "react";
import { LoadingText } from "~/components/micro/loading";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { ChoiceSelect } from "~/components/ui/choice-select";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import {
  useRefreshResearch,
  useResearch,
  useResearchAction,
  useResearchCan,
  useResearchResource,
} from "../context";
import { DisclosureSummary, ResearchFailureNotice } from "../ui";

const routeKey = (route: MasterRoute) => `${route.instanceId}/${route.model}`;

type Point = ResearchIndependentReviewPoint & { readonly note?: string | undefined };

function ReviewPoints({
  title,
  points,
  noteLabel,
  ko,
}: {
  readonly title: string;
  readonly points: ReadonlyArray<Point>;
  readonly noteLabel?: string;
  readonly ko: boolean;
}) {
  if (points.length === 0) return null;
  return (
    <section aria-label={title} className="space-y-1">
      <h5 className="text-detail font-semibold">{title}</h5>
      <ul className="list-disc space-y-2 ps-5">
        {points.map((point) => (
          <li key={JSON.stringify(point)}>
            <p className="text-reading">{point.text}</p>
            {point.note && (
              <p className="text-detail text-muted-foreground">
                {noteLabel}: {point.note}
              </p>
            )}
            <p className="text-meta text-muted-foreground">
              {point.evidenceIds.length > 0
                ? (ko ? "근거: " : "Evidence: ") + point.evidenceIds.join(", ")
                : ko
                  ? "인용한 근거 없음"
                  : "No evidence cited"}
              {point.unverifiedNumbers && point.unverifiedNumbers.length > 0 && (
                <span className="text-warning-foreground">
                  {(ko ? " · 미확인 수치: " : " · Unverified numbers: ") +
                    point.unverifiedNumbers.join(", ")}
                </span>
              )}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ReviewResult({
  result,
  ko,
}: {
  readonly result: ResearchIndependentReviewResult;
  readonly ko: boolean;
}) {
  const [copyFailed, setCopyFailed] = useState(false);
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    target: "review comment",
    onCopy: () => setCopyFailed(false),
    onError: () => setCopyFailed(true),
  });
  const { observations, interpretations, counterarguments, questions } = result;
  const dropped = result.droppedCitations.length;
  const unverified = result.unverifiedNumberCount;
  const warnings = [
    dropped > 0
      ? ko
        ? `출처를 찾지 못한 인용 ${dropped}건을 제외했어요.`
        : `Dropped citations with no matching source: ${dropped}.`
      : null,
    unverified > 0
      ? ko
        ? `근거에서 확인하지 못한 수치가 ${unverified}개 있어요.`
        : `Numbers not found in the evidence: ${unverified}.`
      : null,
  ].filter((part) => part !== null);
  const empty =
    observations.length + interpretations.length + counterarguments.length + questions.length === 0;
  return (
    <div className="space-y-4 border-t border-border/60 pt-3">
      <div className="space-y-1">
        <p role="status" className="text-detail font-medium">
          {ko ? "AI 의견" : "AI opinion"} · {result.provider} / {result.model} ·{" "}
          {result.blind
            ? ko
              ? "블라인드"
              : "Blind"
            : ko
              ? "작성자 결론 포함"
              : "Author conclusion included"}
        </p>
        <p className="text-detail text-muted-foreground">
          {ko
            ? "이 결과는 참고 의견이며 최종 승인은 사람이 결정합니다."
            : "Advisory only: final approval requires human decision."}
        </p>
      </div>
      {warnings.length > 0 && (
        <p role="note" className="text-detail text-warning-foreground">
          {warnings.join(" ")}
        </p>
      )}
      {empty && (
        <p className="text-reading">
          {ko
            ? "검토 의견이 없어요. 승인했다는 뜻은 아니에요."
            : "The review returned no points. That is not an approval."}
        </p>
      )}
      <ReviewPoints title={ko ? "관찰" : "Observations"} points={observations} ko={ko} />
      <ReviewPoints title={ko ? "해석" : "Interpretations"} points={interpretations} ko={ko} />
      <ReviewPoints
        title={ko ? "반론" : "Counterarguments"}
        points={counterarguments.map(({ checkExperiment, ...point }) => ({
          ...point,
          note: checkExperiment,
        }))}
        noteLabel={ko ? "확인 실험" : "Experiment to check"}
        ko={ko}
      />
      <ReviewPoints
        title={ko ? "남은 질문" : "Open questions"}
        points={questions.map(({ missingControl, ...point }) => ({
          ...point,
          note: missingControl,
        }))}
        noteLabel={ko ? "빠진 대조군" : "Missing control"}
        ko={ko}
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => copyToClipboard(result.summaryComment)}
        >
          {isCopied ? (ko ? "복사됨" : "Copied") : ko ? "요약 댓글 복사" : "Copy summary comment"}
        </Button>
        {result.commentRecorded && (
          <p className="text-detail text-muted-foreground">
            {ko ? "검토 댓글로 기록했어요." : "Recorded as a review comment."}
          </p>
        )}
        {copyFailed && (
          <p role="alert" className="text-detail text-destructive-foreground">
            {ko ? "클립보드에 복사하지 못했어요." : "Could not copy to the clipboard."}
          </p>
        )}
      </div>
    </div>
  );
}

function ReviewForm({
  reportId,
  version,
  ko,
}: {
  readonly reportId: ResearchReportId;
  readonly version: number;
  readonly ko: boolean;
}) {
  const { calls } = useResearch();
  const refresh = useRefreshResearch();
  const models = useResearchResource("masterModels", (research) => research.masterModels({}));
  const action = useResearchAction();
  const [selected, setSelected] = useState<string | null>(null);
  const [blind, setBlind] = useState(true);
  const [recordComment, setRecordComment] = useState(false);
  const [result, setResult] = useState<ResearchIndependentReviewResult | null>(null);

  if (models.failure && !models.loading)
    return <ResearchFailureNotice failure={models.failure} onRetry={() => void models.refresh()} />;
  if (models.value === null || models.loading)
    return (
      <LoadingText className="text-detail">
        {ko ? "검증 모델 불러오는 중" : "Loading review models"}
      </LoadingText>
    );
  const routes = models.value;
  const route = routes.find((item) => routeKey(item) === selected) ?? routes[0];
  if (!route)
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="text-detail text-muted-foreground">
          {ko
            ? "사용할 수 있는 모델이 없어요. 설정에서 AI 서비스를 연결한 뒤 다시 확인하세요."
            : "No model is available. Connect an AI provider in Settings, then check again."}
        </p>
        <Button type="button" size="sm" variant="outline" onClick={() => void models.refresh()}>
          {ko ? "다시 확인" : "Check again"}
        </Button>
      </div>
    );

  const run = async () => {
    setResult(null);
    const outcome = await action.run(() =>
      calls.independentReviewRun({ reportId, version, route, blind, recordComment }),
    );
    if (!outcome?.ok) return;
    setResult(outcome.value);
    if (outcome.value.commentRecorded) void refresh(`review:${reportId}`);
  };

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <ChoiceSelect
          inline
          aria-label={ko ? "검증 모델" : "Review model"}
          options={routes.map((item) => ({
            value: routeKey(item),
            label: `${item.label} · ${item.model}`,
          }))}
          value={routeKey(route)}
          disabled={action.pending}
          onValueChange={setSelected}
        />
        <label className="flex min-h-8 items-center gap-2.5 text-detail">
          <Checkbox checked={blind} disabled={action.pending} onCheckedChange={setBlind} />
          {ko ? "결론 숨기고 독립 검증" : "Hide author conclusion (blind)"}
        </label>
        <label className="flex min-h-8 items-center gap-2.5 text-detail">
          <Checkbox
            checked={recordComment}
            disabled={action.pending}
            onCheckedChange={setRecordComment}
          />
          {ko ? "결과를 검토 댓글로 기록" : "Record the result as a review comment"}
        </label>
        <p className="text-meta text-muted-foreground">
          {blind
            ? ko
              ? "원본 측정값·근거만 전송 (연구 질문과 검사 상태 포함)"
              : "Sends only raw measurements and evidence, with the study question and check status"
            : ko
              ? "작성자 결론 포함 전송 (측정값·근거·연구 질문·검사 상태와 함께)"
              : "Sends the author conclusion with the measurements, evidence, study question and check status"}
          {route.destination !== route.instanceId && ` → ${route.destination}`}
        </p>
      </div>
      <Button type="button" size="sm" disabled={action.pending} onClick={() => void run()}>
        {ko ? "독립 검증 실행" : "Run independent check"}
      </Button>
      {action.pending && (
        <LoadingText className="text-detail">
          {ko ? "모델이 근거를 검토하는 중" : "The model is reviewing the evidence"}
        </LoadingText>
      )}
      <ResearchFailureNotice failure={action.failure} onRetry={() => void run()} />
      {result && <ReviewResult result={result} ko={ko} />}
    </div>
  );
}

export function IndependentReviewPanel({
  reportId,
  version,
  ko,
}: {
  readonly reportId: ResearchReportId;
  readonly version: number;
  readonly ko: boolean;
}) {
  // The form mounts on first open, so reading a report never requests the model list.
  const [opened, setOpened] = useState(false);
  const canList = useResearchCan("masterModels");
  const canRun = useResearchCan("independentReviewRun");
  if (!canList || !canRun) return null;
  return (
    <details
      data-study="independent-review"
      className="min-w-0 border-t"
      onToggle={(event) => {
        if (event.currentTarget.open) setOpened(true);
      }}
    >
      <DisclosureSummary>{ko ? "독립 검증" : "Independent review"}</DisclosureSummary>
      {opened && (
        <div className="pt-1 pb-3">
          <ReviewForm
            key={`${reportId}@${version}`}
            reportId={reportId}
            version={version}
            ko={ko}
          />
        </div>
      )}
    </details>
  );
}
