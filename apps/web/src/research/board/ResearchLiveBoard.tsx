import { BoardHeader } from "~/components/SingleBoardHeader";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "~/components/ui/menu";
import { ReviewDialog } from "../workbench/ReviewDialog";
import { StudyStageFlow, StudyStageMiniFlow } from "./StudyStageFlow";
import { DecisionFlowGraph } from "../study/DecisionFlowGraph";
import { appendReadingQuestion } from "./revealChat";
import { BoardResult } from "./BoardResult";
import { Tooltip, TooltipTrigger, TooltipPopup } from "~/components/ui/tooltip";
import { useComposerDraftStore } from "~/composerDraftStore";
import { useRef, useState } from "react";
import { useAtom, useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@ntpo/client-runtime/environment";
import type { ProjectId, ResearchEvidenceRef, ScopedThreadRef } from "@ntpo/contracts";
import { EllipsisIcon, GitBranchIcon, MaximizeIcon, MinimizeIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { useRightPanelStore } from "~/rightPanelStore";
import { ResearchCompass } from "../compass/ResearchCompass";
import { useResearchResource } from "../context";
import { CritReportViewer, ReviewSidePanel } from "../crit/CritReportViewer";
import { EvidencePanel } from "../evidence/EvidencePanel";
import { useResearchLocale, useResearchText } from "../i18n";
import { DecisionInbox } from "../inbox/DecisionInbox";
import { ExperimentMemoryBanner } from "../memory/ExperimentMemoryBanner";
import { ExperimentMemoryTimeline } from "../memory/ExperimentMemoryTimeline";
import { saveExperimentMemoryToProject } from "../memory/saveExperimentMemoryToProject";
import { ReadingScope, useReadingScroll } from "../shell/readingPosition";
import { useThreadResearch } from "../shell/threadResearch";
import { StudyFlowPanel, studyStateKey } from "../study/StudyFlowPanel";
import { initialSetup, studyDraft } from "../study/setupDraft";
import { ClearDraftConfirm } from "../study/SetupDraftStatus";
import { studyKey, studySelection, studyPane, studyInfo } from "../study/studyNavigation";
import { DisclosureSummary } from "../ui";
import { cn } from "~/lib/utils";

export function ResearchLiveBoard({
  threadRef,
  projectId: fallback,
}: {
  threadRef: ScopedThreadRef;
  projectId: ProjectId | null;
}) {
  const unsaved = useComposerDraftStore((store) => store.getDraftIdByRef(threadRef) !== null);
  const { projectId: linked, context } = useThreadResearch(unsaved ? null : threadRef.threadId);
  const projectId = linked ?? fallback;
  const ko = useResearchLocale() === "ko";
  const text = useResearchText();
  if (!projectId)
    return (
      <BoardHeader ko={ko}>
        <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
          {context.loading ? text.loading : text.panelUnavailable}
        </p>
      </BoardHeader>
    );
  const key = scopedThreadKey(threadRef);
  return (
    <Board
      key={studyKey(key, projectId)}
      threadRef={threadRef}
      projectId={projectId}
      saved={linked !== null}
    />
  );
}

function Board({
  threadRef,
  projectId,
  saved,
}: {
  threadRef: ScopedThreadRef;
  projectId: ProjectId;
  saved: boolean;
}) {
  const ko = useResearchLocale() === "ko";
  const text = useResearchText();
  const key = scopedThreadKey(threadRef);
  const scope = studyKey(key, projectId);
  const selected = useAtomValue(studySelection(scope));
  const [draft, setDraft] = useAtom(studyDraft(scope));
  const [clearing, setClearing] = useState(false);
  const readingKey = JSON.stringify([scope, selected?.id]);
  const pane = useAtomValue(studyPane(readingKey));
  const showEvidence = useRef<null | ((ref: ResearchEvidenceRef) => void)>(null);
  const focusEvidence = (node: HTMLDivElement | null) => {
    if (!node || pane !== "evidence") return;
    const target = Array.from(node.querySelectorAll<HTMLElement>("[data-run-id]")).find(
      (row) => row.dataset.runId === selected?.run,
    );
    (target ?? node).scrollIntoView({ block: "nearest" });
  };
  const scrollRef = useReadingScroll("report:" + readingKey);
  const expanded = useRightPanelStore((s) => s.byThreadKey[key]?.maximized ?? false);
  const expand = expanded
    ? ko
      ? "대화 함께 보기"
      : "Split with chat"
    : ko
      ? "전체 창"
      : "Full window";
  const { value, set: setStudyState } = useResearchResource(
    studyStateKey(projectId) + (selected ? ":" + selected.id : ""),
    (c) => c.studyStateGet({ projectId, ...(selected ? { studyId: selected.id } : {}) }),
  );
  const study = value?.study;
  const design = !study || draft.showForm;
  const waiting = value?.questions.some((q) => q.status === "open" || q.status === "hold");
  const running = value?.runs.find((r) =>
    ["running", "queued", "cancel_requested", "unknown"].includes(r.status),
  );
  const result = !!value?.latestReportId && !design && !running;
  const title = design ? draft.question || draft.hypothesis : value && studyInfo(value).title;
  const stage = !value
    ? text.loading
    : design
      ? ko
        ? "설계 중"
        : "Design"
      : waiting
        ? ko
          ? "결정 필요"
          : "Decision"
        : running
          ? text.studyRunStatus[running.status]
          : result
            ? ko
              ? "결과"
              : "Results"
            : text.studyStatus[study.status];
  const tone =
    !value || design
      ? null
      : waiting || study?.status === "awaiting_plan"
        ? "bg-warning"
        : running
          ? "bg-info"
          : result || study?.status === "completed"
            ? "bg-success"
            : null;
  const thread = saved ? { threadId: threadRef.threadId } : {};
  const [summary, setSummary] = useState<HTMLDivElement | null>(null);
  const labels = {
    review: ko ? "검토 · 코멘트" : "Review & comments",
    files: ko ? "파일·스냅샷" : "Files & snapshots",
    goal: ko ? "연구 목표" : "Study goal",
    stages: ko ? "파이프라인 · 결정 흐름도" : "Pipeline & decision flow",
    memory: ko ? "실험 기록" : "Experiment log",
    settings: ko ? "연구 설정" : "Study settings",
  };
  const [reportTools, setReportTools] = useState(false);
  const reportToolsLabel = ko ? "보고서 도구" : "Report tools";
  type Tool = keyof typeof labels;
  const [tool, openTool] = useState<Tool | null>(null);
  const dismiss = () => openTool(null);
  const more = ko ? "연구 도구 더보기" : "More study tools";
  const nextRound = (prompt: string) => appendReadingQuestion(threadRef, prompt);
  const report = <CritReportViewer projectId={projectId} layout="body" />;
  return (
    <ReadingScope value={readingKey}>
      <BoardHeader ko={ko}>
        <Tooltip>
          <TooltipTrigger
            render={
              <h2 className="min-w-0 flex-1 truncate text-section font-semibold tracking-tight" />
            }
          >
            {title || (ko ? "연구 보드" : "Research board")}
          </TooltipTrigger>
          <TooltipPopup>{title || (ko ? "연구 보드" : "Research board")}</TooltipPopup>
        </Tooltip>
        <span className="flex shrink-0 items-center gap-1.5 text-detail text-secondary-ink">
          {tone && <span aria-hidden className={cn("size-1.5 rounded-full", tone)} />}
          {stage}
        </span>
        <Menu>
          <MenuTrigger
            render={<Button variant="ghost-muted" size="icon-sm" aria-label={more} title={more} />}
          >
            <EllipsisIcon />
          </MenuTrigger>
          <MenuPopup align="end">
            {result && (
              <MenuCheckboxItem closeOnClick checked={reportTools} onCheckedChange={setReportTools}>
                {reportToolsLabel}
              </MenuCheckboxItem>
            )}
            {(Object.keys(labels) as Tool[]).map((id) =>
              !study && id === "review" ? null : (
                <MenuItem key={id} onClick={() => openTool(id)}>
                  {labels[id]}
                </MenuItem>
              ),
            )}
            {design && draft !== initialSetup && (
              <>
                <MenuSeparator />
                <MenuItem onClick={() => setClearing(true)}>
                  {ko ? "설계 초안 지우기" : "Clear setup draft"}
                </MenuItem>
              </>
            )}
          </MenuPopup>
        </Menu>
        <Button
          type="button"
          variant="ghost-muted"
          size="compact"
          aria-label={expand}
          title={expand}
          onClick={() => useRightPanelStore.getState().setMaximized(threadRef, !expanded)}
        >
          {expanded ? <MinimizeIcon /> : <MaximizeIcon />}
          <span className="hidden @md/board-header:inline">{expand}</span>
        </Button>
      </BoardHeader>
      <div
        ref={scrollRef}
        role="region"
        aria-label={ko ? "연구 보드" : "Research board"}
        className="@container/research-chrome min-h-0 min-w-0 flex-1 overflow-y-auto scrollbar-gutter-both overscroll-contain px-4 pb-8"
      >
        <div
          className={
            "mx-auto flex min-w-0 flex-col gap-4 pt-4 " + (expanded ? "max-w-4xl" : "max-w-3xl")
          }
        >
          {value && tool === "stages" && (
            <ReviewDialog title={labels.stages} wide dismiss={dismiss}>
              <StudyStageFlow
                state={value}
                draft={design ? draft : undefined}
                onJump={() => {
                  const root = scrollRef.current;
                  if (!root) return;
                  dismiss();
                  const id = running?.runId ?? selected?.run ?? value.runs[0]?.runId;
                  const evidence = root.querySelector<HTMLElement>("[data-board-evidence]");
                  requestAnimationFrame(() => {
                    const node =
                      (waiting
                        ? root.querySelector<HTMLElement>("[data-question-v2-id]")
                        : Array.from(root.querySelectorAll<HTMLElement>("[data-run-id]")).find(
                            (r) => r.dataset.runId === id,
                          )) ??
                      evidence ??
                      summary?.firstElementChild;
                    if (node instanceof HTMLElement) {
                      node.tabIndex = -1;
                      node.focus({ preventScroll: true });
                      node.scrollIntoView({ block: "center" });
                    }
                  });
                }}
              />
              {value.study && (
                <DecisionFlowGraph
                  state={value}
                  ko={ko}
                  onChanged={setStudyState}
                  onDraft={(prompt) => {
                    dismiss();
                    nextRound(prompt);
                  }}
                />
              )}
            </ReviewDialog>
          )}
          {clearing && design && (
            <div className="flex flex-wrap items-center justify-end gap-1">
              <ClearDraftConfirm
                busy={false}
                cancel={() => setClearing(false)}
                clear={() => setDraft(initialSetup)}
              />
            </div>
          )}
          {value?.study && !design && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-card/40 px-3 py-1.5">
              <div className="min-w-0 flex-1 [&>span]:mt-0">
                <StudyStageMiniFlow state={value} />
              </div>
              <Button
                type="button"
                variant="ghost-muted"
                size="compact"
                onClick={() => openTool("stages")}
              >
                <GitBranchIcon aria-hidden className="size-3.5" />
                {ko ? "결정 흐름도" : "Decision flow"}
              </Button>
            </div>
          )}
          {!result && (
            <ExperimentMemoryBanner
              environmentId={threadRef.environmentId}
              projectKey={projectId}
              onUseInChat={nextRound}
              onOpenTimeline={() => openTool("memory")}
            />
          )}
          <div ref={setSummary} className="empty:hidden" />
          <StudyFlowPanel
            board
            boardTool={tool === "settings" || tool === "files" ? tool : null}
            onCloseTool={dismiss}
            report={
              result && value ? (
                <BoardResult
                  value={{
                    environmentId: threadRef.environmentId,
                    target: summary,
                    state: value,
                    onNextRound: nextRound,
                    showTools: reportTools,
                  }}
                >
                  {report}
                </BoardResult>
              ) : null
            }
            renderSections={(history, settings) => (
              <>
                {study && !design && (!result || pane === "evidence") && (
                  <div
                    data-board-evidence
                    ref={focusEvidence}
                    className="grid min-w-0 gap-5 empty:hidden"
                  >
                    {history}
                    {pane === "evidence" && <EvidencePanel projectId={projectId} {...thread} />}
                  </div>
                )}
                {tool && tool !== "stages" && (
                  <ReviewDialog
                    key={tool}
                    title={labels[tool]}
                    withHeader={tool !== "memory"}
                    wide
                    dismiss={dismiss}
                  >
                    {tool === "review" && (
                      <>
                        <ReviewSidePanel projectId={projectId} />
                        <DecisionInbox
                          projectId={projectId}
                          {...thread}
                          onEvidence={(ref) => showEvidence.current?.(ref)}
                        />
                        <EvidencePanel projectId={projectId} {...thread} jump={showEvidence} />
                        {!result && report}
                      </>
                    )}
                    {tool === "memory" && (
                      <ExperimentMemoryTimeline
                        environmentId={threadRef.environmentId}
                        projectKey={projectId}
                        onUseInChat={(prompt) => {
                          dismiss();
                          nextRound(prompt);
                        }}
                        onSyncRepo={(entries) =>
                          saveExperimentMemoryToProject(
                            { environmentId: threadRef.environmentId, projectId },
                            entries,
                          )
                        }
                      />
                    )}
                    {tool === "goal" && <ResearchCompass projectId={projectId} />}
                    {(tool === "settings" || tool === "files") && settings}
                    {tool === "settings" &&
                      result &&
                      pane !== "evidence" &&
                      !!value?.runs.length && (
                        <details>
                          <DisclosureSummary>{text.studyRunsTitle}</DisclosureSummary>
                          {history}
                        </details>
                      )}
                  </ReviewDialog>
                )}
              </>
            )}
            draftKey={key}
            threadRef={threadRef}
            projectId={projectId}
            {...thread}
          />
        </div>
      </div>
    </ReadingScope>
  );
}
