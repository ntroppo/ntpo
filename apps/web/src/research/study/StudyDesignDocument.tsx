import { useRef, useState, type ReactNode } from "react";
import type { ScopedThreadRef } from "@ntpo/contracts";
import { MessageSquareIcon, PencilIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { CollapsibleRegion, DisclosureChevron } from "~/components/ui/collapsible";
import { cn } from "~/lib/utils";
import { useThreadProjection } from "~/state/entities";
import { useResearchLocale } from "../i18n";
import { DesignComparison } from "./DesignComparison";
import { chosenMetric, DesignMetric } from "./DesignMetric";
import { extractPlan } from "./StudyFromChat";
import { StudyDesignPreview } from "./StudyDesignPreview";
import { StudyExecutionEditor } from "./StudyExecutionEditor";
import { SetupDraftStatus, DraftStorageNotice } from "./SetupDraftStatus";
import { initialSetup, suggestedFields } from "./setupDraft";
import { InterviewDecisions } from "./InterviewDecisions";
import { DisclosureSummary } from "../ui";

type Draft = typeof initialSetup;

function revealPlan(section: HTMLElement | null) {
  section?.scrollIntoView({ block: "start" });
}

function DesignText({
  field,
  value,
  editing,
  edit,
  patch,
  busy,
  children,
}: {
  field: "question" | "hypothesis";
  value: string;
  editing: string | null;
  edit: (value: string | null) => void;
  patch: (values: Partial<Draft>) => void;
  busy: boolean;
  children: ReactNode;
}) {
  const ko = useResearchLocale() === "ko";
  const pencil = useRef<HTMLButtonElement>(null);
  const question = field === "question";
  const label = question ? (ko ? "연구 질문" : "Research question") : ko ? "가설" : "Hypothesis";
  const action = ko ? label + " 수정" : question ? "Edit research question" : "Edit hypothesis";
  // Blur saves, so Enter and Escape must not save twice when the textarea unmounts.
  const settled = useRef(false);
  const close = (refocus: boolean) => {
    settled.current = true;
    edit(null);
    if (refocus) requestAnimationFrame(() => pencil.current?.focus());
  };
  const save = (refocus: boolean) => {
    const next = editing?.trim();
    if (next && !busy && next !== value) patch({ [field]: next });
    close(refocus);
  };
  if (editing === null) {
    const button = (
      <Button
        ref={pencil}
        variant="ghost-muted"
        size="icon-sm"
        type="button"
        disabled={busy}
        aria-label={action}
        title={action}
        // Keep focus in an open field until the click lands; its blur save reflows the page.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          settled.current = false;
          edit(value);
        }}
      >
        <PencilIcon aria-hidden />
      </Button>
    );
    // The hypothesis is running text: a pencil column beside it would wrap it early on phones.
    return question ? (
      <div className="flex min-w-0 flex-1 items-start gap-2">
        {children}
        {button}
      </div>
    ) : (
      <p className="min-w-0 flex-1 text-reading text-muted-foreground">
        {children}
        <span className="-my-1.5 ml-1 inline-flex align-middle">{button}</span>
      </p>
    );
  }
  return (
    <div role="group" aria-label={label} className="grid min-w-0 flex-1 gap-1">
      <div className="-mx-2 flex min-w-0 items-baseline gap-2 rounded-lg px-2 py-1 ring-1 ring-border transition-shadow focus-within:ring-ring/60">
        {!question && <span className="shrink-0 font-medium text-foreground">{label}</span>}
        <textarea
          autoFocus
          rows={1}
          aria-label={label}
          maxLength={question ? 2000 : 500}
          placeholder={
            question
              ? ko
                ? "연구 질문을 적어주세요"
                : "Add a research question"
              : ko
                ? "가설을 적어주세요"
                : "Add a hypothesis"
          }
          value={editing}
          className={cn(
            "field-sizing-content max-h-64 min-w-0 flex-1 resize-none bg-transparent outline-none placeholder:text-muted-foreground/60",
            question
              ? "text-xl leading-snug font-semibold tracking-tight @lg/study:text-2xl"
              : "text-reading text-foreground",
          )}
          onChange={(event) => edit(event.target.value)}
          onBlur={() => {
            if (!settled.current) save(false);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === "Escape") {
              event.preventDefault();
              close(true);
            }
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              if (editing.trim()) save(true);
            }
          }}
        />
      </div>
      <p className="text-meta text-muted-foreground">
        {ko
          ? "Enter 저장 · Shift+Enter 줄바꿈 · Esc 취소"
          : "Enter to save · Shift+Enter for a new line · Esc to cancel"}
      </p>
    </div>
  );
}

export function StudyDesignDocument({
  thread,
  scope,
  draft,
  patch,
  busy,
  clear,
  discuss,
  review,
  proposal,
  notices,
}: {
  thread: ScopedThreadRef;
  scope: string;
  draft: Draft;
  patch: (values: Partial<Draft>) => void;
  busy: boolean;
  clear: () => void;
  discuss: () => void;
  review: ReactNode;
  proposal: ReactNode;
  notices: ReactNode;
}) {
  const ko = useResearchLocale() === "ko";
  const [showPlan, setShowPlan] = useState(false);
  const [questionEdit, editQuestion] = useState<string | null>(null);
  const [hypothesisEdit, editHypothesis] = useState<string | null>(null);
  const editing = questionEdit !== null || hypothesisEdit !== null;
  const question = draft.question.trim();
  const hypothesis = draft.hypothesis.trim();
  const title = question || (ko ? "연구 질문을 적어주세요" : "Add a research question");
  const metric = chosenMetric(draft, ko);
  const baseline = draft.baselineCommand.trim();
  const experiment = draft.experimentCommand.trim();
  const messages = useThreadProjection(thread)?.projection.messages;
  const replies =
    messages
      ?.filter((m) => m.role === "assistant" && !m.streaming)
      .slice(-12)
      .reverse() ?? [];
  const plans = replies.map((message) => extractPlan(message.text));
  const latest = suggestedFields(plans[0] ?? {}, question);
  const choices = plans.filter(
    (plan, i) => !!plan.metric && plans.findIndex((p) => p.metric === plan.metric) === i,
  );
  const hasSuggestion =
    !!latest.hypothesis || !!(latest.baselineCommand && latest.experimentCommand);
  const differs = Object.entries(latest).some(
    ([key, value]) => draft[key as keyof Draft] !== value,
  );
  return (
    <article
      lang={ko ? "ko" : "en"}
      className="@container/study min-w-0 text-reading leading-relaxed wrap-anywhere [:lang(ko)]:break-keep"
    >
      <div className="flex flex-wrap items-start gap-x-2 gap-y-1">
        <DesignText
          field="question"
          value={question}
          editing={questionEdit}
          edit={editQuestion}
          patch={patch}
          busy={busy}
        >
          <h2 className="min-w-0 text-xl leading-snug font-semibold tracking-tight @lg/study:text-2xl">
            {title}
          </h2>
        </DesignText>
        <SetupDraftStatus
          scope={scope}
          hasDraft={draft !== initialSetup}
          hasCommands={!!(draft.sshHost.trim() || draft.sshConfigFile.trim())}
          compact
          busy={busy}
          clear={() => {
            editQuestion(null);
            editHypothesis(null);
            clear();
          }}
        />
      </div>
      <div className="mt-2">
        <DesignText
          field="hypothesis"
          value={hypothesis}
          editing={hypothesisEdit}
          edit={editHypothesis}
          patch={patch}
          busy={busy}
        >
          {hypothesis ? (
            <>
              <span className="mr-2 font-medium text-foreground">{ko ? "가설" : "Hypothesis"}</span>
              <span>
                {hypothesis === question
                  ? ko
                    ? "연구 질문과 같음"
                    : "Same as the research question"
                  : hypothesis}
              </span>
            </>
          ) : ko ? (
            "가설을 적어주세요"
          ) : (
            "Add a hypothesis"
          )}
        </DesignText>
      </div>
      <DesignComparison baseline={baseline} experiment={experiment} metric={metric} ko={ko} />
      <div className="mt-5 flex flex-wrap items-center gap-x-2 gap-y-1">
        {metric && <span>{ko ? "측정 기준" : "Metric"}</span>}
        <DesignMetric draft={draft} patch={patch} ko={ko} busy={busy} suggestions={choices} />
        {metric && (
          <span className="text-muted-foreground">
            {[
              draft.metricUnit.trim(),
              draft.metricDirection === "lower_is_better"
                ? ko
                  ? "낮을수록 좋음"
                  : "Lower is better"
                : ko
                  ? "높을수록 좋음"
                  : "Higher is better",
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
      </div>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost-muted" type="button" onClick={discuss}>
          <MessageSquareIcon aria-hidden />
          {ko ? "대화에서 다듬기" : "Refine in chat"}
        </Button>
        <Button
          type="button"
          variant={showPlan ? "ghost-muted" : "default"}
          aria-expanded={showPlan}
          onClick={() => setShowPlan(!showPlan)}
        >
          {showPlan
            ? ko
              ? "계획 접기"
              : "Hide plan"
            : ko
              ? "실험 계획 보기"
              : "View experiment plan"}
          <DisclosureChevron open={showPlan} placement="trailing" />
        </Button>
      </div>
      <CollapsibleRegion open={showPlan}>
        <section
          ref={revealPlan}
          className="mt-6 grid min-w-0 scroll-mt-20 gap-4 border-t pt-5"
          aria-label={ko ? "실험 계획" : "Experiment plan"}
        >
          <StudyDesignPreview
            fields={{
              ...(baseline || experiment
                ? { workspaceMode: draft.workspaceMode, samples: draft.samples }
                : {}),
              baselineCommand: baseline,
              experimentCommand: experiment,
              followUpCommand: draft.followUpCommand,
              aiRationale: draft.aiRationale,
              aiAssumptions: draft.aiAssumptions,
            }}
            ko={ko}
          />
          <StudyExecutionEditor
            draft={draft}
            patch={patch}
            busy={busy}
            source={thread.environmentId}
            ko={ko}
          />
          {draft.workspaceMode === "project_cwd" && (
            <p className="text-sm text-warning-foreground">
              {ko
                ? "승인하면 프로젝트 원본 폴더에서 명령을 실행해요."
                : "Approved commands will run in your original project folder."}
            </p>
          )}
          {editing && (
            <p role="status" className="text-sm text-muted-foreground">
              {ko
                ? "계획을 만들려면 먼저 편집을 완료하거나 취소해 주세요."
                : "Finish or cancel your edits before creating the plan."}
            </p>
          )}
          <fieldset disabled={editing} className="min-w-0">
            {review}
          </fieldset>
        </section>
      </CollapsibleRegion>
      <div className="mt-4 grid min-w-0 gap-3 empty:hidden">
        <DraftStorageNotice scope={scope} compact />
        {notices}
        {proposal}
        {hasSuggestion && differs && (
          <details className="min-w-0 text-sm">
            <DisclosureSummary>
              {ko ? "대화에서 제안한 설계" : "Suggested in chat"}
            </DisclosureSummary>
            <div className="mt-3 grid gap-3">
              <StudyDesignPreview fields={latest} ko={ko} />
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy}
                className="justify-self-start"
                onClick={() =>
                  patch({
                    aiRationale: "",
                    aiAssumptions: [],
                    ...latest,
                    ...(latest.metric ? { metricChosen: true } : {}),
                  })
                }
              >
                {ko ? "설계에 적용" : "Apply to draft"}
              </Button>
            </div>
          </details>
        )}
        <InterviewDecisions messages={messages} ko={ko} />
      </div>
    </article>
  );
}
