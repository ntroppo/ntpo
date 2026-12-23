import type {
  EnvironmentId,
  MasterRoute,
  ModelSelection,
  ProjectId,
  StudyInterviewOutput,
  StudyInterviewTurn,
} from "@ntpo/contracts";
import type { AtomRegistry } from "effect/reactivity";
import { type ReactNode, useRef, useState } from "react";
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, SparklesIcon } from "~/components/solar";
import { RingSpinner } from "~/components/micro/loading";
import { cn } from "~/lib/utils";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import { Kbd } from "~/components/ui/kbd";
import { environmentResearchClient } from "../environmentClient";

export interface InterviewHandoff {
  readonly topic: string;
  readonly hypothesis: string;
  readonly prompt: string;
}

interface InterviewSession {
  readonly environmentId: EnvironmentId;
  readonly projectId?: ProjectId | undefined;
  readonly topic: string;
  readonly history: readonly StudyInterviewTurn[];
  readonly prior?: readonly StudyInterviewOutput[];
  readonly finalizing?: boolean;
  readonly pendingAnswer: string | null;
  readonly result: StudyInterviewOutput | null;
  readonly selection?: ModelSelection | null;
  readonly effort?: string;
  readonly routes: readonly MasterRoute[];
  readonly route: MasterRoute | undefined;
  readonly busy: boolean;
  readonly error: string | null;
}

function buildInterviewBrief(
  topic: string,
  result: StudyInterviewOutput | null,
  history: readonly StudyInterviewTurn[],
  ko: boolean,
): InterviewHandoff {
  const hypothesis = result?.refinedHypothesis.trim() || topic.trim();
  const lines = [(ko ? "가설: " : "Hypothesis: ") + hypothesis];
  const clarified =
    result?.clarified.filter((item) => item.label.trim() && item.value.trim()) ?? [];
  if (clarified.length > 0) {
    for (const item of clarified) {
      lines.push(`- ${item.label.trim()}: ${item.value.trim()}`);
    }
  } else if (history.length > 0) {
    for (const turn of history) {
      lines.push(`- ${turn.focus || (ko ? "확정 사항" : "Decision")}: ${turn.answer}`);
    }
  }
  const handoff = result?.handoffPrompt.trim();
  return { topic: topic.trim(), hypothesis, prompt: handoff || lines.join("\n") };
}

const HYPOTHESIS_LINE = /^(?:가설|Hypothesis)\s*[:：]\s*(.+)$/imu;

/** The new thread's agent reads this; the person sees it in the sent message. */
export function researchHandoffPrompt(brief: string, ko: boolean) {
  const footer = ko
    ? [
        "실험은 아직 실행하지 말고 연구 설계 초안을 작성해 주세요.",
        "먼저 저장소에서 측정할 방법을 찾고, 연구 메모리를 검색할 수 있으면 관련된 지난 결과와 결정도 확인해 주세요.",
        "기준선 명령과 실험 명령은 바로 실행할 수 있게 적고, 지표는 `지표이름=숫자`로 출력하거나 $NTPO_METRICS_FILE에 기록하게 해 주세요.",
        "설계가 정해지면 ntpo 연구 설계 초안으로 저장해 주세요.",
      ]
    : [
        "Don't run the experiment yet. Draft the study design first.",
        "Look in the repository for a way to measure this, and search research memory for related past results and decisions if it's available.",
        "Write runnable baseline and experiment commands that print `metricName=number` or write to $NTPO_METRICS_FILE.",
        "When the design is settled, save it as the ntpo study setup draft.",
      ];
  return [brief.trim(), "", ...footer].join("\n");
}

export function useHypothesisInterview(registry: AtomRegistry.AtomRegistry, locale: "ko" | "en") {
  const [session, setSession] = useState<InterviewSession | null>(null);
  const requestSeq = useRef(0);

  const runStep = async (
    next: InterviewSession,
    options?: { readonly finalize?: boolean; readonly loadModels?: boolean },
  ) => {
    const seq = ++requestSeq.current;
    setSession({ ...next, busy: true, finalizing: !!options?.finalize, error: null });
    const client = environmentResearchClient(registry, next.environmentId);

    if (typeof client.studyInterviewStep !== "function") {
      setSession((current) =>
        requestSeq.current === seq && current
          ? {
              ...current,
              busy: false,
              error:
                locale === "ko"
                  ? "연결된 AI 인터뷰 서비스를 찾지 못했어요."
                  : "AI interview service is unavailable.",
            }
          : current,
      );
      return;
    }

    try {
      let route = next.route;
      // Resolve before the first request. A late catalog must never change the model mid-interview.
      if (!route && (options?.loadModels || next.selection)) {
        const catalog =
          typeof client.masterModels === "function"
            ? await client.masterModels({}).catch(() => null)
            : null;
        if (requestSeq.current !== seq) return;
        const routes = catalog?.ok ? catalog.value : [];
        const pick = next.selection;
        route = pick
          ? routes.find(
              (r) =>
                r.instanceId === pick.instanceId &&
                r.model === pick.model &&
                r.destination === pick.instanceId,
            )
          : routes[0];
        if (pick && !route) {
          setSession({
            ...next,
            busy: false,
            error:
              locale === "ko"
                ? "선택한 모델로 인터뷰를 시작할 수 없어요. 연결을 확인하거나 다른 모델을 선택해 주세요."
                : "The selected model is unavailable for interviews. Check the connection or choose another model.",
          });
          return;
        }
        setSession((current) => (current ? { ...current, routes, route } : current));
      }
      const res = await client.studyInterviewStep({
        ...(route ? { route } : {}),
        ...(next.effort ? { effort: next.effort } : {}),
        ...(next.projectId ? { projectId: next.projectId } : {}),
        topic: next.topic,
        locale,
        history: [...next.history],
        ...(options?.finalize ? { finalize: true } : {}),
      });
      if (requestSeq.current !== seq) return;
      if (!res.ok) {
        setSession((current) =>
          current
            ? {
                ...current,
                busy: false,
                pendingAnswer: null,
                error:
                  res.failure.kind === "research" || res.failure.kind === "unavailable"
                    ? res.failure.message ||
                      (locale === "ko"
                        ? "AI 인터뷰 응답을 받지 못했어요. 연결된 모델을 확인해 주세요."
                        : "Could not get an AI interview response. Check your connected model.")
                    : locale === "ko"
                      ? "AI 인터뷰 요청이 중단되었어요."
                      : "AI interview request was interrupted.",
              }
            : current,
        );
        return;
      }
      setSession((current) =>
        current
          ? {
              ...current,
              busy: false,
              pendingAnswer: null,
              result: res.value,
              error: null,
            }
          : current,
      );
    } catch {
      if (requestSeq.current !== seq) return;
      setSession((current) =>
        current
          ? {
              ...current,
              busy: false,
              pendingAnswer: null,
              error:
                locale === "ko"
                  ? "AI 인터뷰 중 오류가 발생했어요."
                  : "Something went wrong during the AI interview.",
            }
          : current,
      );
    }
  };

  const begin = (
    environmentId: EnvironmentId,
    topic: string,
    selection: ModelSelection | null,
    effort?: string,
    projectId?: ProjectId,
  ) => {
    const trimmed = topic.trim();
    if (!trimmed) return;
    void runStep(
      {
        environmentId,
        ...(projectId ? { projectId } : {}),
        topic: trimmed,
        selection,
        ...(effort ? { effort } : {}),
        history: [],
        pendingAnswer: null,
        result: null,
        routes: [],
        route: undefined,
        busy: true,
        error: null,
      },
      { loadModels: true },
    );
  };

  const answer = (text: string) => {
    const trimmed = text.trim();
    if (!session?.result || session.busy || !trimmed) return;
    const activeQuestion = session.result?.question;
    const turn: StudyInterviewTurn = {
      focus: activeQuestion?.focus.trim() || (locale === "ko" ? "추가 요청" : "Refinement"),
      question:
        activeQuestion?.prompt.trim() ||
        (locale === "ko" ? "추가로 다듬고 싶은 내용이 있나요?" : "Anything else to refine?"),
      answer: trimmed,
    };
    void runStep({
      ...session,
      history: [...session.history, turn],
      prior: [...(session.prior ?? []), session.result],
      pendingAnswer: trimmed,
    });
  };

  const goBack = (index: number) => {
    const result = session?.prior?.[index];
    if (!session || session.busy || !result) return;
    setSession({
      ...session,
      result,
      error: null,
      finalizing: false,
      prior: session.prior?.slice(0, index) ?? [],
      history: session.history.slice(0, index),
      pendingAnswer: null,
    });
  };

  const finalize = () => {
    if (!session || session.busy) return;
    void runStep({ ...session, pendingAnswer: null }, { finalize: true });
  };

  const retry = () => {
    if (!session || session.busy) return;
    void runStep(session, { finalize: !!session.finalizing });
  };

  const close = () => {
    requestSeq.current++;
    setSession(null);
  };

  return { session, begin, answer, goBack, finalize, retry, close };
}

export function HypothesisInterviewStage({
  session,
  locale,
  launching,
  onAnswer,
  onBack,
  onPrevious,
  onFinalize,
  onRetry,
  onComplete,
}: {
  readonly session: InterviewSession;
  readonly locale: "ko" | "en";
  readonly launching: boolean;
  readonly onAnswer: (text: string) => void;
  readonly onBack: () => void;
  readonly onPrevious: (index: number) => void;
  readonly onFinalize: () => void;
  readonly onRetry: () => void;
  readonly onComplete: (handoff: InterviewHandoff) => void;
}) {
  const ko = locale === "ko";
  const [custom, setCustom] = useState("");
  const [tweak, setTweak] = useState("");
  const result = session.result;
  const [revision, revise] = useState<{ source: StudyInterviewOutput; text: string } | null>(null);
  const brief = buildInterviewBrief(session.topic, result, session.history, ko);
  const editing = revision?.source === result;
  const prompt = editing ? revision.text : brief.prompt;
  const hypothesis = editing
    ? (HYPOTHESIS_LINE.exec(prompt)?.[1] ?? prompt.trim().split("\n")[0] ?? "").trim()
    : brief.hypothesis;
  const complete = () =>
    onComplete({ ...brief, hypothesis, prompt: researchHandoffPrompt(prompt, ko) });
  const question = result?.status === "question" ? result.question : null;
  const options = question?.options.filter((o) => o.title.trim()) ?? [];
  const isReady = result?.status === "ready";
  const pending = session.busy ? session.pendingAnswer : null;
  // An answer is applied in place: the question stays up with the pick marked until the next arrives.
  const asking = !!question && !session.error && (!session.busy || !!pending);
  const picked = pending ? options.findIndex((o) => answerOf(o).trim() === pending) : -1;
  const round = session.history.length + (asking && pending ? 0 : 1);
  const phase = session.error
    ? "error"
    : asking
      ? `question:${question.prompt}`
      : session.busy
        ? "waiting"
        : isReady
          ? "ready"
          : "empty";
  const applying = (
    <span className="flex shrink-0 items-center gap-1.5 self-center text-sm text-secondary-ink">
      <RingSpinner className="size-3.5" label={ko ? "답변 반영 중" : "Applying answer"} />
      {ko ? "반영 중" : "Applying"}
    </span>
  );

  const currentMarker = session.error ? (
    <span className="flex size-5 items-center justify-center rounded-full bg-destructive/15 text-meta font-semibold text-destructive">
      !
    </span>
  ) : session.busy ? (
    <RingSpinner className="size-5" />
  ) : isReady ? (
    <span className="flex size-5 items-center justify-center rounded-full bg-foreground text-background">
      <CheckIcon aria-hidden className="size-3" />
    </span>
  ) : (
    <span className="flex size-5 items-center justify-center rounded-full bg-muted text-2xs font-semibold text-secondary-ink tabular-nums ring-1 ring-inset ring-border">
      {round}
    </span>
  );

  const submitCustom = () => {
    const trimmed = custom.trim();
    if (!trimmed || session.busy) return;
    setCustom("");
    onAnswer(trimmed);
  };

  const submitTweak = () => {
    const trimmed = tweak.trim();
    if (!trimmed || session.busy) return;
    setTweak("");
    onAnswer(trimmed);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (session.busy || !question || options.length === 0) return;
    const tag = (event.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const index = Number(event.key) - 1;
    if (index >= 0 && index < options.length) {
      const choice = options[index];
      if (!choice) return;
      event.preventDefault();
      onAnswer(answerOf(choice));
    }
  };

  return (
    <section
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      aria-label={ko ? "AI 연구 인터뷰" : "AI study interview"}
      className="mx-auto w-full max-w-2xl space-y-4 px-3 pt-2 sm:px-0 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="ghost-muted" size="compact" onClick={onBack}>
          <ArrowLeftIcon aria-hidden />
          {ko ? "인터뷰 취소" : "Cancel interview"}
        </Button>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          {session.route && (
            <span className="max-w-48 truncate rounded-md bg-muted/60 px-2 py-0.5">
              {session.route.model}
            </span>
          )}
          <span className="rounded-md bg-muted/80 px-2 py-0.5 font-medium text-foreground tabular-nums">
            {isReady && !session.busy
              ? ko
                ? "정리 완료"
                : "Ready"
              : ko
                ? `질문 ${round}`
                : `Question ${round}`}
          </span>
        </div>
      </div>

      <ol aria-label={ko ? "인터뷰 흐름" : "Interview flow"}>
        <FlowStep
          marker={<span className="size-2 rounded-full bg-muted-foreground/70" />}
          line="solid"
        >
          <div className="rounded-xl bg-muted/80 p-3 text-reading ring-1 ring-inset ring-border/50 [view-transition-name:research-topic]">
            <p className="px-3 py-2 whitespace-pre-wrap text-foreground wrap-anywhere">
              {session.topic}
            </p>
            <p className="px-3 pt-1 text-reading font-medium text-muted-foreground">
              {ko ? "처음 가설" : "Initial idea"}
            </p>
          </div>
        </FlowStep>
        {session.history.map((turn, index) => (
          <FlowStep
            key={`${turn.question}\n${turn.answer}`}
            marker={
              <span className="flex size-5 items-center justify-center rounded-full bg-muted text-ink">
                <CheckIcon aria-hidden className="size-3" />
              </span>
            }
            line="solid"
          >
            <div className="flex items-start gap-3 border-b border-border/70 py-4 motion-safe:animate-micro-rise">
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-reading text-muted-foreground">
                  <span className="font-medium text-foreground">
                    {ko ? `질문 ${index + 1}` : `Question ${index + 1}`}
                  </span>
                  {turn.focus.trim() && ` · ${turn.focus.trim()}`}
                </p>
                <p className="text-reading text-secondary-ink wrap-anywhere">{turn.question}</p>
                <AnswerText answer={turn.answer} />
              </div>
              {!session.busy && (
                <Button
                  type="button"
                  variant="ghost-muted"
                  size="compact"
                  className="shrink-0"
                  onClick={() => {
                    setCustom("");
                    setTweak("");
                    revise(null);
                    onPrevious(index);
                  }}
                >
                  {ko ? "다시 답하기" : "Change"}
                </Button>
              )}
            </div>
          </FlowStep>
        ))}
        <FlowStep marker={currentMarker} line={isReady && !session.busy ? "none" : "dashed"}>
          <div className="py-3 [view-transition-name:research-interview-body]">
            <div key={phase} className="motion-safe:animate-micro-rise">
              {session.error ? (
                <div className="space-y-4" role="alert">
                  <p className="text-sm text-destructive">{session.error}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={onRetry}>
                      {ko ? "다시 시도" : "Retry"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={launching || !hypothesis}
                      onClick={complete}
                    >
                      {ko ? "이대로 바로 대화 시작" : "Start chat with current text"}
                      <ArrowRightIcon aria-hidden />
                    </Button>
                  </div>
                </div>
              ) : asking ? (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    {question.focus.trim() && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-sm font-medium text-secondary-ink">
                        <SparklesIcon className="size-3" aria-hidden />
                        {question.focus.trim()}
                      </span>
                    )}
                    <h2 className="text-section font-semibold text-foreground wrap-anywhere">
                      {question.prompt.trim()}
                    </h2>
                    {question.reason.trim() && (
                      <p className="text-detail text-secondary-ink">{question.reason.trim()}</p>
                    )}
                  </div>

                  {options.length > 0 && (
                    <div className="grid gap-2.5">
                      {options.map((opt, index) => {
                        const chosen = index === picked;
                        return (
                          <button
                            key={opt.id || `${index + 1}-${opt.title}`}
                            type="button"
                            disabled={session.busy}
                            className={cn(
                              "group flex items-start gap-3 rounded-lg border px-4 py-4 text-left transition-[opacity,border-color,background-color] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                              chosen
                                ? "border-foreground/60 bg-muted"
                                : "border-border/80 bg-background/60",
                              !session.busy && "hover:border-foreground/35 hover:bg-muted/60",
                              session.busy && !chosen && "opacity-40",
                            )}
                            onClick={() => onAnswer(answerOf(opt))}
                          >
                            <Kbd aria-hidden className="mt-0.5 shrink-0">
                              {index + 1}
                            </Kbd>
                            <span className="min-w-0 flex-1 space-y-0.5">
                              <span className="flex flex-wrap items-center gap-1.5">
                                <span className="text-reading font-medium text-ink">
                                  {opt.title}
                                </span>
                                {opt.recommended && (
                                  <span className="rounded bg-muted px-1.5 py-0.5 text-2xs font-medium text-muted-foreground">
                                    {ko ? "추천" : "Recommended"}
                                  </span>
                                )}
                              </span>
                              {opt.detail.trim() && (
                                <span className="block text-detail text-secondary-ink">
                                  {opt.detail.trim()}
                                </span>
                              )}
                            </span>
                            {chosen ? (
                              applying
                            ) : (
                              <ArrowRightIcon
                                aria-hidden
                                className="mt-1 size-4 shrink-0 text-muted-foreground/40 transition-colors group-hover:text-foreground"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {pending && picked < 0 ? (
                    <div className="flex items-start gap-3 rounded-xl border border-foreground/60 bg-muted px-4 py-3">
                      <span className="shrink-0 pt-px text-sm text-muted-foreground">
                        {ko ? "직접 입력" : "Your answer"}
                      </span>
                      <span className="min-w-0 flex-1 text-reading font-medium text-ink wrap-anywhere">
                        {pending}
                      </span>
                      {applying}
                    </div>
                  ) : (
                    <form
                      className="flex items-center gap-2 pt-1"
                      onSubmit={(e) => {
                        e.preventDefault();
                        submitCustom();
                      }}
                    >
                      <Input
                        nativeInput
                        size="sm"
                        aria-label={ko ? "직접 답변 입력" : "Custom answer"}
                        placeholder={
                          ko ? "보기 외에 직접 입력해서 답하기…" : "Or type your own answer…"
                        }
                        value={custom}
                        disabled={session.busy}
                        onChange={(e) => setCustom(e.target.value)}
                      />
                      <Button
                        type="submit"
                        size="icon-sm"
                        className="shrink-0"
                        aria-label={ko ? "보내기" : "Send"}
                        title={ko ? "보내기" : "Send"}
                        disabled={session.busy || !custom.trim()}
                      >
                        <ArrowRightIcon aria-hidden />
                      </Button>
                    </form>
                  )}

                  <div className="flex justify-end border-t border-border/70 pt-3">
                    <Button
                      type="button"
                      variant="ghost-muted"
                      size="compact"
                      disabled={session.busy}
                      onClick={onFinalize}
                    >
                      {ko ? "여기까지 정리하기" : "Review answers so far"}
                    </Button>
                  </div>
                </div>
              ) : session.busy ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
                    <RingSpinner className="size-4 shrink-0" />
                    <p role="status">
                      {session.pendingAnswer
                        ? ko
                          ? "보낸 내용을 가설에 반영하고 있어요…"
                          : "Adding what you sent to the hypothesis…"
                        : session.history.length === 0
                          ? ko
                            ? "가설에서 아직 정해지지 않은 부분을 찾고 있어요…"
                            : "Looking for what your hypothesis leaves open…"
                          : ko
                            ? "지금까지의 답을 바탕으로 다음 단계를 준비하고 있어요…"
                            : "Preparing the next step from your answers…"}
                    </p>
                  </div>
                  {session.pendingAnswer && (
                    <p className="rounded-lg bg-muted/50 px-3 py-2 text-sm text-foreground wrap-anywhere">
                      {session.pendingAnswer}
                    </p>
                  )}
                </div>
              ) : isReady ? (
                <div className="space-y-5">
                  <div className="space-y-2">
                    <div className="inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-secondary-ink">
                      <CheckIcon className="size-3.5" aria-hidden />
                      {ko ? "인터뷰가 정리됐어요" : "Hypothesis refined"}
                    </div>
                    <Button
                      variant="ghost-muted"
                      size="compact"
                      onClick={() =>
                        revise(editing ? null : { source: result, text: brief.prompt })
                      }
                    >
                      {editing
                        ? ko
                          ? "원래 요약으로 되돌리기"
                          : "Restore original"
                        : ko
                          ? "요약 수정"
                          : "Edit brief"}
                    </Button>
                  </div>
                  {editing ? (
                    <Textarea
                      aria-label={ko ? "연구 요약" : "Study brief"}
                      rows={5}
                      value={prompt}
                      onChange={(e) => revise({ source: result, text: e.target.value })}
                    />
                  ) : (
                    <>
                      <h2 className="text-section font-semibold text-ink wrap-anywhere">
                        {brief.hypothesis}
                      </h2>
                      {prompt.includes("\n") && (
                        <p className="text-reading whitespace-pre-wrap text-secondary-ink wrap-anywhere">
                          {prompt.slice(prompt.indexOf("\n") + 1)}
                        </p>
                      )}
                    </>
                  )}
                  {!editing && (
                    <form
                      className="flex items-center gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        submitTweak();
                      }}
                    >
                      <Input
                        nativeInput
                        size="sm"
                        aria-label={ko ? "추가로 다듬기" : "Refine further"}
                        placeholder={
                          ko
                            ? "더 보완하고 싶은 조건이 있다면 적어 주세요…"
                            : "Add anything else you want to refine…"
                        }
                        value={tweak}
                        onChange={(e) => setTweak(e.target.value)}
                      />
                      <Button
                        type="submit"
                        size="icon-sm"
                        variant="outline"
                        className="shrink-0"
                        aria-label={ko ? "보내기" : "Send"}
                        title={ko ? "보내기" : "Send"}
                        disabled={!tweak.trim()}
                      >
                        <ArrowRightIcon aria-hidden />
                      </Button>
                    </form>
                  )}

                  <div className="flex justify-end border-t border-border/70 pt-4">
                    <Button
                      type="button"
                      size="sm"
                      disabled={launching || !hypothesis}
                      onClick={complete}
                    >
                      {ko ? "이 내용으로 연구 시작" : "Start research with this brief"}
                      <ArrowRightIcon aria-hidden />
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </FlowStep>
        {!(isReady && !session.busy) && (
          <FlowStep
            marker={
              <span className="size-3 rounded-full border border-dashed border-muted-foreground/60" />
            }
            line="none"
          >
            <p className="pt-3 text-reading text-muted-foreground">
              <span className="font-medium text-foreground">{ko ? "가설 정리" : "Brief"}</span>
              {ko
                ? " · 질문이 끝나면 한 문장 가설로 정리해요"
                : " · Your answers become a one-line hypothesis"}
            </p>
          </FlowStep>
        )}
      </ol>
    </section>
  );
}

// One node of the interview flowchart: a marker on the rail, the rail down to the next marker.
function FlowStep({
  marker,
  line,
  children,
}: {
  readonly marker: ReactNode;
  readonly line: "solid" | "dashed" | "none";
  readonly children: ReactNode;
}) {
  return (
    <li className="relative grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3 pb-3 last:pb-0">
      {line !== "none" && (
        <span
          aria-hidden
          className={cn(
            "absolute top-9 -bottom-3 left-2.5 border-l border-border",
            line === "dashed" && "border-dashed",
          )}
        />
      )}
      <span aria-hidden className="mt-3.5 flex size-5 items-center justify-center">
        {marker}
      </span>
      <div className="min-w-0">{children}</div>
    </li>
  );
}

// Picked options arrive as "title: detail"; keep the title prominent and the detail quiet.
function AnswerText({ answer }: { readonly answer: string }) {
  const split = answer.indexOf(": ");
  return (
    <p className="text-reading text-ink wrap-anywhere">
      <span className="font-medium">{split < 0 ? answer : answer.slice(0, split)}</span>
      {split >= 0 && <span className="text-muted-foreground"> · {answer.slice(split + 2)}</span>}
    </p>
  );
}

function answerOf(option: { readonly title: string; readonly detail: string }) {
  return option.detail.trim() ? `${option.title}: ${option.detail}` : option.title;
}
