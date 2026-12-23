import { LoadingText } from "~/components/micro/loading";
import { ChoiceSelect } from "~/components/ui/choice-select";
import { ReportFind, focusPassage, type Passage } from "./ReportFind";
import type {
  ProjectId,
  ResearchReportDocument,
  ResearchReportId,
  ResearchReview,
} from "@ntpo/contracts";
import { blockText, type ReportBlock } from "@ntpo/shared/researchReportBlocks";
import { ReadingScope, useReadingChoice } from "../shell/readingPosition";
import { useState, useContext } from "react";

import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";

import { isResearchReason, type ResearchResult } from "../client";
import { useResearch, useResearchAction, useResearchCan, useResearchResource } from "../context";
import { useResearchLocale, useResearchText } from "../i18n";
import { ResearchFailureNotice } from "../ui";
import { CommentComposer } from "./CommentComposer";
import { ReportRevisionDiff } from "./ReportRevisionDiff";
import { BoardResult } from "../board/BoardResult";
import { ReviewHandoff } from "../board/ReviewHandoff";
import { StudyReader } from "./StudyReader";
import { commentsForRound, commentsOnBlock, openRound, roundByNumber } from "./critLogic";
import { FeedbackDispatchPanel } from "./FeedbackDispatchPanel";
import { computeReportBlocks } from "./reportBlocksClient";
import { useReportSelection } from "./reportSelection";
import { ReviewComments } from "./ReviewComments";

const BLOCK_STYLE: Partial<Record<ReportBlock["type"], string>> = {
  heading: "font-semibold leading-snug tracking-tight",
  code_line: "bg-muted/50 font-mono text-sm",
  table_row: "border-b border-border/50 font-mono text-sm",
  quote: "border-s-2 border-info/60 ps-3 text-muted-foreground",
};

function focusReportLine(lineStart: number) {
  const target = document.querySelector<HTMLElement>(`[data-line-start="${lineStart}"]`);
  if (!target) return;
  target.scrollIntoView({ behavior: "smooth", block: "center" });
  const focusable = target.querySelector<HTMLElement>("button") ?? target;
  focusable.focus({ preventScroll: true });
}

async function blocksResult(document: ResearchReportDocument) {
  const result = await computeReportBlocks(document.version.sha256, document.markdown);
  return result.ok
    ? ({ ok: true, value: result.blocks } as const)
    : ({ ok: false, failure: { kind: "unavailable", message: result.message } } as const);
}

function ReportBody(props: {
  readonly hit: Passage | null;
  readonly document: ResearchReportDocument;
  readonly review: ResearchReview;
  readonly round: number;
  readonly onReview: (review: ResearchReview) => void;
}) {
  const text = useResearchText();
  const canComment = useResearchCan("reviewCommentAdd");
  const blocks = useResearchResource<ReadonlyArray<ReportBlock>>(
    `blocks:${props.document.version.sha256}`,
    () => blocksResult(props.document),
  );
  const ko = useResearchLocale() === "ko";
  const ask = useContext(BoardResult)?.onNextRound;
  const [selected, setSelected] = useState<{
    index: number;
    quote: string;
    composing: boolean;
  } | null>(null);
  const current = props.round === props.review.currentRound && openRound(props.review) !== null;
  const comments = commentsForRound(props.review, props.round);
  const markdown = props.document.markdown;
  if (blocks.value === null) {
    return <LoadingText className="text-sm">{text.blocksLoading}</LoadingText>;
  }
  return (
    <ol
      className="@container/report flex min-w-0 flex-col [:lang(ko)]:break-keep"
      aria-label={props.document.version.title}
      onKeyDown={(e) => {
        if (e.key === "Escape" && selected && !selected.composing) {
          e.stopPropagation();
          setSelected(null);
        }
      }}
    >
      {blocks.value.map((block) => {
        if (block.empty) return <li key={block.index} aria-hidden className="h-2" />;
        const onBlock = commentsOnBlock(comments, block);
        const isSelected = selected?.index === block.index;
        const found =
          props.hit && block.lineStart <= props.hit.line && props.hit.line <= block.lineEnd;
        const content = blockText(markdown, block);
        const heading = block.type === "heading";
        // Only format the displayed label. Keep Markdown offsets and comment quotes intact.
        const display = heading
          ? content
              .replace(/^ {0,3}#{1,6}[ \t]+/u, "")
              .replace(/\r?\n {0,3}(?:=+|-+)[ \t]*$/u, "")
              .trim() || content
          : content;
        return (
          <li
            key={block.index}
            ref={found ? focusPassage : undefined}
            tabIndex={found ? -1 : undefined}
            data-block-index={block.index}
            data-line-start={block.lineStart}
            className={cn(
              "group flex flex-col rounded-sm",
              heading && "mt-3 mb-1 first:mt-1",
              (isSelected || found) && "bg-info/10",
            )}
          >
            <div className="flex items-start gap-1 @md/report:gap-2">
              <span className="w-5 shrink-0 select-none pt-1.5 text-end text-meta tabular-nums text-muted-foreground @md/report:w-7">
                {block.lineStart}
              </span>
              <button
                type="button"
                disabled={!ask && (!current || !canComment)}
                aria-label={
                  ask
                    ? text.lines(block.lineStart, block.lineEnd)
                    : text.commentOn(text.lines(block.lineStart, block.lineEnd))
                }
                onClick={(event) => {
                  const range = window.getSelection();
                  const quote =
                    range && !range.isCollapsed && event.currentTarget.contains(range.anchorNode)
                      ? range.toString().trim()
                      : "";
                  setSelected(
                    isSelected && !quote
                      ? null
                      : { index: block.index, quote: quote || display, composing: false },
                  );
                }}
                className={cn(
                  "min-w-0 flex-1 cursor-text whitespace-pre-wrap wrap-anywhere rounded-sm px-2 py-0.5 text-start text-reading text-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  current && canComment && "hover:bg-muted/30",
                  BLOCK_STYLE[block.type],
                  heading && (block.headingDepth === 1 ? "text-page" : "text-section"),
                  block.listDepth !== undefined && "ps-3",
                )}
              >
                {display}
              </button>
              {onBlock.length > 0 ? (
                <span
                  data-comment-count={onBlock.length}
                  className="mt-0.5 shrink-0 rounded-sm bg-info/10 px-1.5 text-sm text-info-foreground font-semibold"
                >
                  {onBlock.length}
                </span>
              ) : null}
            </div>
            {isSelected && !selected.composing && (
              <div
                role="group"
                aria-label={ko ? "선택한 문단" : "Selected passage"}
                className="flex flex-wrap items-center gap-2 border-t border-border bg-panel py-2 @md/report:ms-11"
              >
                {ask && (
                  <Button
                    variant="secondary"
                    size="compact"
                    onClick={() => {
                      ask(
                        (ko
                          ? "이 문단의 근거와 한계를 설명해 주세요."
                          : "Explain the evidence and limitations of this passage.") +
                          "\n\n" +
                          props.document.version.title +
                          "\n" +
                          selected.quote,
                      );
                      setSelected(null);
                    }}
                  >
                    {ko ? "AI에게 묻기" : "Ask AI"}
                  </Button>
                )}
                {current && canComment && (
                  <Button
                    variant="ghost-muted"
                    size="compact"
                    onClick={() => setSelected({ ...selected, composing: true })}
                  >
                    {ko ? "코멘트 작성" : "Add comment"}
                  </Button>
                )}
                <Button variant="ghost-muted" size="compact" onClick={() => setSelected(null)}>
                  {ko ? "선택 해제" : "Clear selection"}
                </Button>
              </div>
            )}
            {isSelected && selected.composing && current && canComment ? (
              <div className="mt-1.5 mb-2 @md/report:ms-11">
                <CommentComposer
                  reportId={props.review.reportId}
                  expectedRound={props.review.currentRound}
                  block={block}
                  blockText={content}
                  onAdded={(review) => {
                    props.onReview(review);
                    setSelected(null);
                  }}
                  onCancel={() => setSelected(null)}
                />
              </div>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

function ReportReview(props: {
  readonly projectId: ProjectId;
  readonly reportId: ResearchReportId;
  readonly layout: "full" | "body";
}) {
  const text = useResearchText();
  const { calls } = useResearch();
  const ko = useResearchLocale() === "ko";
  const [studyMode, setStudyMode] = useState<"structured" | "markdown">("structured");
  const [showDiff, setShowDiff] = useState(false);
  const [reviewTarget, setReviewTarget] = useState<HTMLDivElement | null>(null);
  const canRead = useResearchCan("reportRead");
  const canStart = useResearchCan("reviewRoundStart");
  const reportId = props.reportId;
  const review = useResearchResource(`review:${reportId}`, (research) =>
    research.reviewGet({ reportId }),
  );
  const scope = useContext(ReadingScope);
  const board = useContext(BoardResult);
  const [round, setRound] = useReadingChoice<number | null>(
    scope && !board ? "round:" + JSON.stringify([scope, reportId]) : null,
    (raw) => (raw !== null && Number.isSafeInteger(Number(raw)) ? Number(raw) : null),
  );
  const [hit, mark] = useState<Passage | null>(null);
  const startAction = useResearchAction();
  const value = review.value;
  const shownRound =
    round !== null && value && roundByNumber(value, round) ? round : (value?.currentRound ?? null);
  const roundInfo = value !== null && shownRound !== null ? roundByNumber(value, shownRound) : null;
  const version = roundInfo?.version ?? value?.latestVersion ?? null;
  const document = useResearchResource<ResearchReportDocument | null>(
    `report:${reportId}:${version ?? "none"}`,
    (research): Promise<ResearchResult<ResearchReportDocument | null>> =>
      version === null
        ? Promise.resolve({ ok: true, value: null })
        : research.reportRead({ reportId, version }),
  );
  const isStudy = Boolean(document.value?.studyAvailable);

  const match =
    hit &&
    hit.round === shownRound &&
    hit.version === version &&
    hit.digest === document.value?.version.sha256
      ? hit
      : null;
  const startRound = async () => {
    if (value === null || !canStart || startAction.pending) return;
    const result = await startAction.run(() =>
      calls.reviewRoundStart({ reportId, expectedRound: value.currentRound }),
    );
    if (result === null) return;
    if (result.ok) {
      review.set(result.value);
      setRound(null);
    } else if (isResearchReason(result.failure, "revision_conflict")) {
      await review.refresh();
    }
  };

  if (value === null) {
    return (
      <div className="flex flex-col gap-2">
        {review.failure === null ? (
          <LoadingText className="text-sm">{text.loading}</LoadingText>
        ) : null}
        <ResearchFailureNotice failure={review.failure} onRetry={() => void review.refresh()} />
      </div>
    );
  }
  const comments = commentsForRound(value, shownRound ?? value.currentRound);
  const current = shownRound === value.currentRound && version === value.latestVersion;
  const boardStudy = board?.state.latestReportId === reportId && isStudy;
  const boardSummary = boardStudy && current && studyMode === "structured";
  const collapsible = boardSummary && !showDiff;
  return (
    <div
      className={cn(
        "grid min-w-0 grid-cols-1 gap-4",
        props.layout === "full" && "lg:grid-cols-[minmax(0,1fr)_20rem]",
      )}
    >
      <div className={cn("flex min-w-0 flex-col gap-2", boardStudy && "mx-auto w-full max-w-2xl")}>
        <div hidden={collapsible && !board?.showTools} className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {value.rounds.length > 1 && (
              <ChoiceSelect
                inline
                aria-label={text.roundSwitcher}
                value={String(shownRound)}
                options={value.rounds.map((entry) => ({
                  value: String(entry.round),
                  label: `${entry.label} ${text.versionLabel(entry.version)} ${entry.state === "open" ? text.roundOpen : text.roundClosed}`,
                }))}
                onValueChange={(v) => {
                  mark(null);
                  setRound(Number(v));
                }}
              />
            )}
            {roundInfo !== null && (!boardStudy || value.rounds.length === 1) ? (
              <span className="text-sm text-muted-foreground">
                {text.versionLabel(roundInfo.version)} ·{" "}
                {roundInfo.state === "open" ? text.roundOpen : text.roundClosed}
              </span>
            ) : null}
            <span className="flex-1" />
            {new Set(value.rounds.map((r) => r.version)).size >= 2 ? (
              <Button
                size={boardSummary ? "default" : "xs"}
                variant={showDiff ? "secondary" : "outline"}
                aria-pressed={showDiff}
                onClick={() => setShowDiff((open) => !open)}
              >
                {ko ? "버전 비교" : "Compare revisions"}
              </Button>
            ) : null}
            {boardSummary && (
              <div ref={setReviewTarget} className="max-w-full wrap-anywhere empty:hidden" />
            )}
            <Button
              size={boardSummary ? "default" : "xs"}
              variant="outline"
              aria-disabled={!canStart || startAction.pending}
              onClick={() => void startRound()}
            >
              {boardSummary
                ? ko
                  ? "새 검토 회차 시작"
                  : "Start new review round"
                : text.startRound}
            </Button>
          </div>
          {showDiff && version !== null ? (
            <ReportRevisionDiff
              projectId={props.projectId}
              reportId={reportId}
              review={value}
              defaultRightVersion={version}
            />
          ) : null}

          {canRead && !review.failure && !document.failure && (
            <ReportFind
              key={JSON.stringify([props.projectId, reportId, value.currentRound])}
              projectId={props.projectId}
              review={value}
              jump={(next) => {
                mark(next);
                if (next) setRound(next.round);
              }}
            />
          )}
          {isStudy && (
            <Button
              type="button"
              size="compact"
              className="self-start"
              variant="ghost-muted"
              aria-expanded={studyMode === "markdown"}
              onClick={() => setStudyMode(studyMode === "structured" ? "markdown" : "structured")}
            >
              {studyMode === "structured"
                ? ko
                  ? "원문·인라인 코멘트"
                  : "Markdown & comments"
                : ko
                  ? "요약으로 돌아가기"
                  : "Back to summary"}
            </Button>
          )}
        </div>
        {hit && !match && !document.loading && (
          <p role="alert" className="text-reading text-warning">
            {ko
              ? "선택한 버전을 확인할 수 없어요. 다시 검색해 주세요."
              : "Selected version unavailable. Search again."}
          </p>
        )}
        <ResearchFailureNotice failure={startAction.failure} />
        {shownRound !== value.currentRound ? (
          <p role="note" className="text-reading text-muted-foreground">
            {text.pastRound}
          </p>
        ) : null}
        <ResearchFailureNotice failure={document.failure} onRetry={() => void document.refresh()} />
        {canRead &&
          !document.loading &&
          !document.failure &&
          document.value?.version.projectId === props.projectId &&
          version === value.latestVersion &&
          (!isStudy || studyMode === "markdown") && <ReviewHandoff document={document.value} />}
        {isStudy && studyMode === "structured" ? (
          canRead &&
          !document.loading &&
          !document.failure &&
          document.value?.version.projectId === props.projectId ? (
            <StudyReader
              current={current}
              reviewTarget={reviewTarget}
              key={props.projectId + reportId + version}
              hitLine={match?.line}
              document={document.value}
              locator={document.value.version}
            />
          ) : null
        ) : document.value !== null && document.value !== undefined && shownRound !== null ? (
          <ReportBody
            hit={match}
            document={document.value}
            review={value}
            round={shownRound}
            onReview={review.set}
          />
        ) : null}
      </div>
      {props.layout === "full" ? (
        <div className="flex min-w-0 flex-col gap-3">
          <h4 className="text-section font-semibold text-foreground">{text.commentsTitle}</h4>
          <ReviewComments
            comments={comments}
            onReview={review.set}
            onFocusLines={focusReportLine}
          />
          <FeedbackDispatchPanel target={{ projectId: props.projectId, reportId }} />
        </div>
      ) : null}
    </div>
  );
}

export function ReviewSidePanel(props: { readonly projectId: ProjectId }) {
  const text = useResearchText();
  const projectId = props.projectId;
  const reports = useResearchResource(`reports:${projectId}`, (calls) =>
    calls.reportList({ projectId }),
  );
  const [chosen] = useReportSelection(projectId);
  const active =
    reports.value?.reports.find((item) => item.reportId === chosen)?.reportId ??
    reports.value?.reports[0]?.reportId ??
    null;
  if (active === null) {
    if (reports.failure !== null) {
      return (
        <ResearchFailureNotice failure={reports.failure} onRetry={() => void reports.refresh()} />
      );
    }
    return reports.value === null ? (
      <LoadingText className="text-sm">{text.loading}</LoadingText>
    ) : (
      <p role="status" className="text-sm leading-relaxed text-muted-foreground">
        {text.reportsEmpty}
      </p>
    );
  }
  return <ReviewSideColumn key={active} projectId={projectId} reportId={active} />;
}

function ReviewSideColumn(props: {
  readonly projectId: ProjectId;
  readonly reportId: ResearchReportId;
}) {
  const text = useResearchText();
  const reportId = props.reportId;
  const review = useResearchResource(`review:${reportId}`, (research) =>
    research.reviewGet({ reportId }),
  );
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <ResearchFailureNotice failure={review.failure} onRetry={() => void review.refresh()} />
      {review.value !== null ? (
        <ReviewComments
          comments={commentsForRound(review.value, review.value.currentRound)}
          onReview={review.set}
          onFocusLines={focusReportLine}
        />
      ) : (
        <LoadingText className="text-sm">{text.loading}</LoadingText>
      )}
      <FeedbackDispatchPanel target={{ projectId: props.projectId, reportId }} />
    </div>
  );
}

export function CritReportViewer(props: {
  readonly projectId: ProjectId;
  readonly layout?: "full" | "body";
}) {
  const text = useResearchText();
  const projectId = props.projectId;
  const reports = useResearchResource(`reports:${projectId}`, (calls) =>
    calls.reportList({ projectId }),
  );
  const [chosen, setChosen] = useReportSelection(projectId);
  const latest = useContext(BoardResult)?.state.latestReportId;
  const list = reports.value?.reports ?? [];
  const active =
    latest ??
    list.find((report) => report.reportId === chosen)?.reportId ??
    list[0]?.reportId ??
    null;
  return (
    <section aria-label={text.reportsTitle} className="flex min-w-0 flex-col gap-3">
      <ResearchFailureNotice failure={reports.failure} onRetry={() => void reports.refresh()} />
      {reports.value !== null && list.length === 0 ? (
        <p className="py-4 text-start text-sm text-muted-foreground">{text.reportsEmpty}</p>
      ) : null}
      {!latest && list.length > 1 ? (
        <ChoiceSelect
          aria-label={text.reportsTitle}
          value={active ?? ""}
          options={list.map((report) => ({
            value: report.reportId,
            label: report.title + " · " + text.versionLabel(report.version),
          }))}
          onValueChange={(id) => {
            const report = list.find((row) => row.reportId === id);
            if (report) setChosen(report.reportId);
          }}
        />
      ) : null}
      {active !== null ? (
        <ReportReview
          key={active}
          projectId={projectId}
          reportId={active}
          layout={props.layout ?? "full"}
        />
      ) : null}
    </section>
  );
}
