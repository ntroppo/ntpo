import {
  experimentRequestInTurn,
  nextExperimentChoice,
  nextExperimentOptions,
  nextExperimentQuestion,
} from "../study/nextExperiment";
import { revealChat } from "./revealChat";
import { parseInterview } from "../study/parseInterview";
import { type KeyboardEvent, useState } from "react";
import { useAtom, useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@ntpo/client-runtime/environment";
import type { ProjectId, ScopedThreadRef } from "@ntpo/contracts";
import { ArrowRightIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Kbd } from "~/components/ui/kbd";
import { composerTargetKey, useComposerDraftStore } from "~/composerDraftStore";

import { useRightPanelStore } from "~/rightPanelStore";
import { useThreadProjection } from "~/state/entities";
import { ResearchEnvironmentProvider, useResearchResource } from "../context";
import { sendWhenOpened } from "../home/autoSend";
import { useResearchLocale } from "../i18n";
import { useChosenWorkspaceView } from "../shell/workspaceView";
import { studyDraft } from "../study/setupDraft";
import { studySelection, studyKey } from "../study/studyNavigation";
import { StudyProposal } from "../study/StudyProposal";
import { StudyFlowPanel } from "../study/StudyFlowPanel";

type Props = { threadRef: ScopedThreadRef; projectId: ProjectId; saved: boolean };

export function ResearchChatActions(props: Props) {
  return (
    <ResearchEnvironmentProvider environmentId={props.threadRef.environmentId}>
      <ThreadActions key={scopedThreadKey(props.threadRef)} {...props} />
    </ResearchEnvironmentProvider>
  );
}

function splitInterviewOption(raw: string, index: number) {
  const body = raw.replace(/^\d+[.)]\s+/u, "").trim();
  const split =
    /^(.+?)\s+(?:—|–|-|:)\s+(.+)$/u.exec(body) ?? /^([^:：]{2,48})[:：]\s+(.+)$/u.exec(body);
  return {
    number: index + 1,
    raw,
    title: split?.[1]?.trim() || body,
    detail: split?.[2]?.trim() || "",
  };
}

// Interactive 1-on-1 interview card in chat: click or press 1-4 to send an answer immediately,
// or type a custom reply inline without overwriting unrelated unsent composer text.
export function Interview({
  threadRef,
  text,
  ko,
  next,
}: {
  threadRef: ScopedThreadRef;
  text: string;
  ko: boolean;
  next?: NonNullable<ReturnType<typeof parseInterview>>;
}) {
  const [conflict, setConflict] = useState<string | null>(null);
  const [custom, setCustom] = useState("");
  const preview = useComposerDraftStore((s) =>
    next ? s.getComposerDraft(s.getDraftIdByRef(threadRef) ?? threadRef)?.prompt : undefined,
  );
  const parsed = next ?? parseInterview(text);
  if (!parsed) return null;
  // This question is reserved for a validated request linked to a specific result.
  if (
    !next &&
    [true, false].some((language) => parsed.question === nextExperimentQuestion(language))
  )
    return null;
  const { question, answers } = parsed;
  const options = answers.map(splitInterviewOption);

  const choices = next ? options.map((option) => nextExperimentChoice(option, ko)) : [];
  const selectedChoice = (value: string) =>
    choices.findIndex((choice) => value === choice || value.endsWith("\n\n" + choice));
  const sendAnswer = (reply: string, force = false) => {
    const trimmed = reply.trim();
    if (!trimmed) return;
    const store = useComposerDraftStore.getState();
    const target = store.getDraftIdByRef(threadRef) ?? threadRef;
    const prompt = store.getComposerDraft(target)?.prompt ?? "";
    if (next) {
      // Replace only our own untouched suffix. Preserve typed text and edits.
      const choice = choices[answers.indexOf(trimmed)];
      if (!choice) return;
      const previous = choices[selectedChoice(prompt)];
      const prefix = previous
        ? prompt.slice(0, -previous.length)
        : prompt.trim()
          ? prompt + "\n\n"
          : "";
      store.setPrompt(target, prefix + choice);
      revealChat(threadRef, true);
      return;
    }
    const current = prompt.trim();
    if (!force && current && !answers.includes(current)) {
      setConflict(trimmed);
      return;
    }
    setConflict(null);
    store.setPrompt(target, trimmed);
    const autoKey = typeof target === "string" ? target : composerTargetKey(target);
    sendWhenOpened(autoKey, trimmed);
    setCustom("");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      (event.target instanceof HTMLElement && event.target.closest("input, textarea"))
    )
      return;
    if (/^[1-4]$/u.test(event.key)) {
      const chosen = options[Number(event.key) - 1];
      if (!chosen) return;
      event.preventDefault();
      sendAnswer(chosen.raw);
    }
  };

  if (next) {
    const selected = selectedChoice(preview ?? "");
    return (
      <section
        tabIndex={-1}
        onKeyDown={onKeyDown}
        data-review="live-interview"
        aria-label={ko ? "다음 실험 후보" : "Next experiments"}
        className="@container min-w-0 pb-3 text-reading outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <h4 className="mb-2 font-medium text-foreground">
          {ko ? "다음 실험 선택" : "Choose the next experiment"}
        </h4>
        <div className="flex flex-col gap-1.5 @sm:flex-row @sm:flex-wrap">
          {options.map((opt, index) => (
            <button
              key={opt.raw}
              type="button"
              aria-label={opt.raw}
              aria-pressed={selected === index}
              className="flex min-h-9 max-w-full items-baseline gap-2 rounded-lg border border-border px-3 py-1.5 text-left text-foreground transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:border-info aria-pressed:font-medium"
              onClick={() => sendAnswer(opt.raw)}
            >
              <span aria-hidden className="shrink-0 text-detail tabular-nums text-muted-foreground">
                {opt.number}.
              </span>
              <span className="min-w-0 wrap-anywhere">{opt.title}</span>
            </button>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section
      tabIndex={-1}
      onKeyDown={onKeyDown}
      data-review="live-interview"
      className="grid gap-2.5 border-t border-border bg-panel p-4 text-reading outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      aria-label={ko ? "연구 인터뷰" : "Study interview"}
    >
      <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
        <span className="font-medium text-foreground">{ko ? "AI 인터뷰" : "AI interview"}</span>
        <span>{ko ? `1–${options.length} 바로 선택` : `Press 1–${options.length} to answer`}</span>
      </div>
      <h4 className="text-base leading-snug font-semibold text-foreground">{question}</h4>
      <div className="grid gap-1.5">
        {options.map((opt) => (
          <button
            className="group flex items-start gap-2.5 rounded-lg border border-border/80 bg-background/60 px-3 py-2 text-left transition-colors hover:border-foreground/30 hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            type="button"
            key={opt.raw}
            aria-label={opt.raw}
            onClick={() => sendAnswer(opt.raw)}
          >
            <Kbd aria-hidden className="mt-0.5 shrink-0">
              {opt.number}
            </Kbd>
            <span className="min-w-0 flex-1 space-y-0.5">
              <span className="block font-medium text-foreground">{opt.title}</span>
              {opt.detail ? (
                <span className="block text-reading leading-relaxed text-muted-foreground">
                  {opt.detail}
                </span>
              ) : null}
            </span>
            <ArrowRightIcon
              aria-hidden
              className="mt-1 size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
            />
          </button>
        ))}
      </div>
      <form
        className="flex items-center gap-2 pt-0.5"
        onSubmit={(e) => {
          e.preventDefault();
          sendAnswer(custom);
        }}
      >
        <Input
          nativeInput
          size="sm"
          aria-label={ko ? "직접 답변 입력" : "Custom answer"}
          placeholder={ko ? "직접 답하기…" : "Write your own answer…"}
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
        />
        <Button
          type="submit"
          size="icon-sm"
          className="shrink-0"
          aria-label={ko ? "보내기" : "Send"}
          title={ko ? "보내기" : "Send"}
          disabled={!custom.trim()}
        >
          <ArrowRightIcon aria-hidden />
        </Button>
      </form>
      {conflict && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-2.5 py-1.5 text-sm"
        >
          <span>
            {ko ? "작성 중인 메시지를 먼저 확인해 주세요." : "Review the unsent message first."}
          </span>
          <Button
            type="button"
            size="compact"
            variant="secondary"
            onClick={() => sendAnswer(conflict, true)}
          >
            {ko ? "덮어쓰고 보내기" : "Replace and send"}
          </Button>
        </div>
      )}
    </section>
  );
}

export function ThreadActions({ threadRef, projectId, saved }: Props) {
  const key = scopedThreadKey(threadRef);
  const ko = useResearchLocale() === "ko";
  const scope = studyKey(key, projectId);
  const [draft, setDraft] = useAtom(studyDraft(scope));
  const selection = useAtomValue(studySelection(scope));
  const view = useChosenWorkspaceView(key);
  const open = useRightPanelStore(
    (s) => s.byThreadKey[key]?.isOpen && s.byThreadKey[key]?.activeSurfaceId === "research",
  );
  const { value: latest, failure } = useResearchResource(
    "study:" + projectId + (selection ? ":" + selection.id : ""),
    (c) => c.studyStateGet({ projectId, ...(selection ? { studyId: selection.id } : {}) }),
  );
  const linked =
    saved &&
    !failure &&
    latest?.study?.threadId === threadRef.threadId &&
    (latest.questions.some((q) => q.status === "open" || q.status === "hold") ||
      latest.runs.some((r) => r.status === "running"));
  const projection = useThreadProjection(threadRef)?.projection;
  const messages = projection?.messages;
  const last = messages?.at(-1);
  const interviewPrompt = messages?.findLast(
    (message) =>
      message.role === "user" &&
      (message.text.includes("연구 설계 초안") ||
        message.text.includes("Draft a study") ||
        message.text.includes("ntpo_research_study_draft_setup")) &&
      (message.text.includes("한 번에 하나씩 객관식") ||
        message.text.includes("one multiple-choice question at a time")),
  );
  const interviewing =
    !draft.baselineCommand && (draft.showForm || (!!interviewPrompt && !selection));
  const reply = last?.role === "assistant" && !last.streaming ? last : null;
  const request =
    reply && projection && latest?.study ? experimentRequestInTurn(projection, threadRef) : null;
  const next =
    saved && !failure && latest && !draft.showForm && reply && request
      ? nextExperimentOptions(latest, threadRef, projectId, request, reply.text, selection)
      : null;
  const active = linked || interviewing || selection || draft.showForm || view === "report" || open;
  if (!active && !(saved && reply)) return null;
  return (
    <div
      data-chat-study
      className="max-h-[40dvh] min-w-0 overflow-y-auto overscroll-contain wrap-anywhere empty:hidden"
    >
      {next && reply && (
        <Interview key={reply.id} threadRef={threadRef} text={reply.text} ko={ko} next={next} />
      )}
      {!next && !open && saved && reply && !active && (
        <StudyProposal
          silent
          scope={scope}
          projectId={projectId}
          threadRef={threadRef}
          threadId={threadRef.threadId}
          ko={ko}
          busy={false}
          draft={draft}
          auto
          apply={(values) => {
            setDraft((prev) => ({ ...prev, ...values, showForm: true }));
          }}
        />
      )}
      {active && (
        <StudyFlowPanel
          inline
          interview={
            !next && interviewing && reply ? (
              <Interview key={reply.id} threadRef={threadRef} text={reply.text} ko={ko} />
            ) : null
          }
          boardVisible={!!open}
          draftKey={key}
          projectId={projectId}
          threadRef={threadRef}
          {...(saved ? { threadId: threadRef.threadId } : {})}
        />
      )}
    </div>
  );
}
