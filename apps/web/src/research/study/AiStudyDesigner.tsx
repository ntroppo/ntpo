import type { EnvironmentId, ScopedThreadRef } from "@ntpo/contracts";
import { type ReactNode, useState } from "react";
import { composerTargetKey, useComposerDraftStore } from "~/composerDraftStore";
import { ArrowRightIcon, CheckIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { Textarea } from "~/components/ui/textarea";
import { Toggle } from "~/components/ui/toggle";
import { cn } from "~/lib/utils";
import { useThreadProjection } from "~/state/entities";

import { revealChat } from "../board/revealChat";
import { sendWhenOpened } from "../home/autoSend";
import type { ExperimentMemoryEntry } from "../memory/experimentMemoryModel";
import { useExperimentLog } from "../memory/useExperimentLog";
import { extractPlan } from "./StudyFromChat";
import { InterviewDecisions } from "./InterviewDecisions";
import { initialSetup, suggestedFields } from "./setupDraft";

import { buildStudyInterviewPrompt } from "./studyInterview";
import { StudyDesignPreview } from "./StudyDesignPreview";
import { DesignComparison } from "./DesignComparison";
import { chosenMetric } from "./DesignMetric";

export function AiStudyDesigner(props: {
  readonly threadRef?: ScopedThreadRef | undefined;
  /** Where that project's experiment log is kept. Defaults to the thread's server. */
  readonly environmentId?: EnvironmentId | undefined;
  /** The project whose experiment memories the interview starts from. */
  readonly projectKey?: string | undefined;
  readonly draft: typeof initialSetup;
  readonly patch: (values: Partial<typeof initialSetup>) => void;
  readonly ko: boolean;
  /** The surrounding header already shows the question, so the summary skips its title. */
  readonly hideTitle?: boolean;
  /** Placed under the design and above "Refine with AI", so the primary step comes first. */
  readonly actions?: ReactNode;
}) {
  const { draft, patch, ko, projectKey } = props;
  const [interviewFirst, setInterviewFirst] = useState(true);
  const [inspectRepo, setInspectRepo] = useState(true);
  /** Holds the records already chosen for the message, so replacing the draft asks nothing twice. */
  const [composerConflict, setComposerConflict] = useState<{
    readonly records: ReadonlyArray<ExperimentMemoryEntry>;
  } | null>(null);
  const [recordsRead, setRecordsRead] = useState<"idle" | "reading" | "failed">("idle");
  const log = useExperimentLog({
    environmentId: props.environmentId ?? props.threadRef?.environmentId,
    projectId: projectKey,
  });

  const projection = useThreadProjection(props.threadRef ?? null);
  const messages = projection?.projection.messages;
  const lastAssistant = messages?.findLast((m) => m.role === "assistant" && !m.streaming);
  const chatExtracted = suggestedFields(
    lastAssistant?.text ? extractPlan(lastAssistant.text) : {},
    draft.question,
  );
  const hasChatExtract = Object.keys(chatExtracted).length >= 2 || !!chatExtracted.hypothesis;
  // The interview prompt opens with the study question, which tells it apart from other chat.
  const topicSent = draft.question.trim();
  const interviewing =
    !!topicSent &&
    !!messages?.some((m) => m.role === "user" && m.text.trimStart().startsWith(topicSent));

  const deliver = (records: ReadonlyArray<ExperimentMemoryEntry>, overwrite = false) => {
    if (!props.threadRef) return;
    const topic = draft.question.trim() || draft.hypothesis.trim();
    if (!topic) return;
    const store = useComposerDraftStore.getState();
    const target = store.getDraftIdByRef(props.threadRef) ?? props.threadRef;
    const existing = store.getComposerDraft(target)?.prompt.trim();
    if (existing && !overwrite) {
      setComposerConflict({ records });
      return;
    }
    setComposerConflict(null);
    const prompt = buildStudyInterviewPrompt({
      topic,
      currentDraft: draft,
      interviewFirst,
      inspectRepo,
      ko,
      experimentMemory: records,
    });
    patch({ showForm: true });
    store.setPrompt(target, prompt);
    const autoKey = typeof target === "string" ? target : composerTargetKey(target);
    sendWhenOpened(autoKey, prompt);
    revealChat(props.threadRef);
  };

  const sendToInterview = async () => {
    if (!props.threadRef || recordsRead === "reading") return;
    if (!draft.question.trim() && !draft.hypothesis.trim()) return;
    let snapshot: Pick<typeof log, "entries" | "autoInject"> | null = log;
    // A log that is unread or out of date is read again, never taken for an empty one.
    if (!log.loaded || log.readFailed) {
      setRecordsRead("reading");
      snapshot = await log.reload();
    }
    if (!snapshot) {
      setRecordsRead("failed");
      return;
    }
    setRecordsRead("idle");
    deliver(snapshot.autoInject ? snapshot.entries : []);
  };

  const hasReadyDesign =
    Boolean(draft.hypothesis.trim()) &&
    Boolean(draft.baselineCommand.trim()) &&
    Boolean(draft.experimentCommand.trim());

  const hasCustomMetric =
    draft.metricChosen ||
    draft.metric !== initialSetup.metric ||
    draft.metricUnit !== initialSetup.metricUnit ||
    draft.metricDirection !== initialSetup.metricDirection ||
    hasReadyDesign;
  const conflict = composerConflict ? (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm"
    >
      <span>
        {ko
          ? "대화 입력창에 이미 작성 중인 메시지가 있어요."
          : "The chat composer already has unsent text."}
      </span>
      <div className="flex flex-wrap gap-1.5">
        <Button
          type="button"
          size="compact"
          variant="outline"
          onClick={() => {
            if (props.threadRef) {
              revealChat(props.threadRef);
            }
          }}
        >
          {ko ? "대화창 확인" : "Open chat"}
        </Button>
        <Button
          type="button"
          size="compact"
          variant="secondary"
          onClick={() => deliver(composerConflict.records, true)}
        >
          {ko ? "기존 메시지 교체" : "Replace message"}
        </Button>
      </div>
    </div>
  ) : null;

  const recordsNotice =
    recordsRead === "reading" ? (
      <p role="status" className="text-sm text-muted-foreground">
        {ko ? "실험 기록을 확인하고 있어요." : "Reading the experiment log."}
      </p>
    ) : recordsRead === "failed" ? (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm"
      >
        <span className="min-w-48 flex-1 wrap-anywhere">
          {ko
            ? "이 프로젝트의 실험 기록을 불러오지 못해서 아직 보내지 않았어요."
            : "Not sent yet, because this project's experiment log could not be loaded."}{" "}
          {log.error}
        </span>
        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            size="compact"
            variant="outline"
            onClick={() => void sendToInterview()}
          >
            {ko ? "다시 시도" : "Try again"}
          </Button>
          <Button
            type="button"
            size="compact"
            variant="secondary"
            onClick={() => {
              setRecordsRead("idle");
              deliver([]);
            }}
          >
            {ko ? "기록 없이 보내기" : "Send without records"}
          </Button>
        </div>
      </div>
    ) : null;

  const imported = hasChatExtract ? (
    <section className="border-t border-border/70 pt-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-medium">
          {ko ? "AI가 정리한 설계 제안" : "Proposed design from interview"}
        </h4>
        <Button
          size="compact"
          type="button"
          onClick={() =>
            patch({
              aiRationale: "",
              aiAssumptions: [],
              ...chatExtracted,
              ...(chatExtracted.metric ? { metricChosen: true } : {}),
            })
          }
        >
          {ko ? "설계에 적용" : "Apply to draft"}
        </Button>
      </div>
      <div className="mt-2.5">
        <StudyDesignPreview fields={chatExtracted} ko={ko} />
      </div>
    </section>
  ) : null;

  const promptBox = (
    <div className="space-y-2.5">
      <div className="rounded-xl bg-muted/80 p-3 text-reading ring-1 ring-inset ring-border/50 has-[textarea:focus]:ring-foreground/40">
        <Textarea
          rows={2}
          maxLength={2000}
          unstyled
          className="block [&_textarea]:resize-none"
          aria-label={ko ? "처음 질문" : "Original question"}
          value={draft.question}
          onChange={(e) => patch({ question: e.target.value })}
          placeholder={
            ko
              ? "검증하고 싶은 현상이나 아이디어를 적고 보내면 AI 인터뷰가 시작돼요."
              : "Describe what you want to test to start a live AI interview."
          }
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void sendToInterview();
          }}
        />
        <div className="flex items-center justify-between gap-2 pt-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Toggle
              variant="outline"
              size="xs"
              pressed={interviewFirst}
              onPressedChange={(pressed) => setInterviewFirst(pressed)}
            >
              {interviewFirst && <CheckIcon aria-hidden />}
              {ko ? "객관식 인터뷰" : "Multiple-choice interview"}
            </Toggle>
            <Toggle
              variant="outline"
              size="xs"
              pressed={inspectRepo}
              onPressedChange={(pressed) => setInspectRepo(pressed)}
            >
              {inspectRepo && <CheckIcon aria-hidden />}
              {ko ? "코드 탐색" : "Inspect repo"}
            </Toggle>
          </div>
          {props.threadRef ? (
            <Button
              type="button"
              size="icon-sm"
              className="shrink-0"
              aria-label={ko ? "보내기" : "Send"}
              title={ko ? "보내기" : "Send"}
              disabled={
                recordsRead === "reading" || (!draft.question.trim() && !draft.hypothesis.trim())
              }
              onClick={() => void sendToInterview()}
            >
              <ArrowRightIcon aria-hidden />
            </Button>
          ) : null}
        </div>
      </div>
      {recordsNotice}
      {conflict}
    </div>
  );

  const question = draft.question.trim();
  const hypothesis = draft.hypothesis.trim();
  const title = question || hypothesis || (ko ? "연구 설계" : "Study design");
  const metric = hasReadyDesign || hasCustomMetric ? chosenMetric(draft, ko) : "";
  return (
    <div className="grid min-w-0 gap-3">
      {!hasReadyDesign &&
        (interviewing ? (
          <div className="grid gap-3">
            <InterviewDecisions messages={messages} ko={ko} />
            {imported}
          </div>
        ) : (
          <div className="grid min-w-0 gap-3">
            {promptBox}
            {imported}
          </div>
        ))}
      {draft.hypothesis.trim() ||
      draft.baselineCommand.trim() ||
      draft.experimentCommand.trim() ||
      draft.followUpCommand.trim() ? (
        <section
          aria-label={ko ? "현재 연구 설계 요약" : "Current study design summary"}
          className={cn(
            "grid min-w-0 gap-3 @lg/study:p-4",
            (!hasReadyDesign || !props.hideTitle) && "border-t border-border/70 pt-4",
          )}
        >
          <div className="@container/design min-w-0">
            {!props.hideTitle && <h4 className="text-section font-semibold">{title}</h4>}
            {question && hypothesis && hypothesis !== question && (
              <p className={cn("text-reading text-muted-foreground", !props.hideTitle && "mt-1")}>
                <span className="mr-2 font-medium text-foreground">
                  {ko ? "가설" : "Hypothesis"}
                </span>
                <span>{hypothesis}</span>
              </p>
            )}
            <DesignComparison
              baseline={draft.baselineCommand.trim()}
              experiment={draft.experimentCommand.trim()}
              metric={metric}
              ko={ko}
            />
            {metric && (
              <p className="mt-4 text-reading">
                <span className="mr-2">{ko ? "측정 기준" : "Metric"}</span>
                <span className="font-medium">{metric}</span>
                <span className="text-muted-foreground">
                  {[
                    "",
                    draft.metricUnit.trim(),
                    draft.metricDirection === "lower_is_better"
                      ? ko
                        ? "낮을수록 좋음"
                        : "Lower is better"
                      : ko
                        ? "높을수록 좋음"
                        : "Higher is better",
                  ]
                    .filter((part, index) => index === 0 || part)
                    .join(" · ")}
                </span>
              </p>
            )}
          </div>
          {hasReadyDesign && (
            <StudyDesignPreview
              fields={{
                workspaceMode: draft.workspaceMode,
                samples: draft.samples,
                aiRationale: draft.aiRationale,
                aiAssumptions: draft.aiAssumptions,
              }}
              ko={ko}
            />
          )}
          {draft.workspaceMode === "project_cwd" && (
            <p className="text-sm text-warning-foreground">
              {ko
                ? "승인하면 프로젝트 원본 폴더에서 명령을 실행해요."
                : "Approved commands will run in your original project folder."}
            </p>
          )}
          {props.actions}
          {hasReadyDesign && (
            <section className="border-t border-border pt-3">
              <h3 className="text-section font-medium">
                {ko ? "AI와 가설·조건 다시 다듬기" : "Refine with AI"}
              </h3>
              <div className="pt-2.5">{promptBox}</div>
            </section>
          )}
        </section>
      ) : (
        props.actions
      )}
    </div>
  );
}
