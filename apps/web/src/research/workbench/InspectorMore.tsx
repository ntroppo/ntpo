import { Checkbox } from "~/components/ui/checkbox";
import { PlanFields } from "./PlanFields";
import { lazy, Suspense, useState, useEffect, useEffectEvent } from "react";
import { ReviewDialog } from "./ReviewDialog";
import { Button } from "~/components/ui/button";
import { Textarea } from "~/components/ui/textarea";
import { ChoiceSelect } from "~/components/ui/choice-select";
import { tr } from "./translations";
import type { Panel } from "./Inspector";
import type { Inquiry } from "../../../../../packages/research-workbench-core/src/model.ts";
import type { MasterPlan } from "../../../../../packages/research-workbench-core/src/master.ts";
import {
  designFields,
  prefillPlanDesign,
} from "../../../../../packages/research-workbench-core/src/handoff.ts";
import { useReviewDraft } from "./drafts";

const PlanChat = lazy(() => import("./PlanChat"));
export function InspectorMore(
  props: Panel & {
    compose: boolean;
    plan: (id: string) => void;
    question: string;
    ask: (text: string) => void;
  },
) {
  const { state, claim, write, question, ask } = props;
  const [adding, setAdding] = useState(props.compose);
  const status = { supported: tr("채택"), needs_evidence: tr("보류"), rejected: tr("기각") };
  const [counterId, counter] = useState("");
  const inquiries = state.questions.filter((q) => q.claim === claim?.id);
  const [profile, setProfile] = useState("");
  const readProfile = useEffectEvent(() =>
    props.run<{ name: string } | null>("sync.profile", { savedOnly: true }),
  );
  const hasThreads = inquiries.length > 0;
  // oxlint-disable-next-line ntpo/react-effect-budget -- Read the local team identity once for all visible threads.
  useEffect(() => {
    if (!hasThreads) return;
    let live = true;
    void readProfile()
      .then((actor) => {
        if (live) setProfile(actor?.name ?? "");
      })
      .catch(() => {
        if (live) setProfile("");
      });
    return () => {
      live = false;
    };
  }, [hasThreads]);
  const refs = state.evidence.filter((e) => e.claim === claim?.id);

  const counters = refs.filter((e) => e.role === "counter");
  const composing = adding || !!question.trim();
  if (!claim) return null;
  return (
    <section id="review-questions" className="space-y-3">
      <fieldset className="min-w-0 space-y-3" disabled={state.project.archived}>
        {composing ? (
          <div className="space-y-2">
            <Textarea
              id="review-question-input"
              placeholder={tr("질문이나 리뷰 의견을 남겨 주세요")}
              value={question}
              onChange={(e) => ask(e.target.value)}
            />
            {counters.length > 0 && (
              <div data-review="row" className="flex min-w-0 flex-wrap items-center gap-2">
                <ChoiceSelect
                  inline
                  aria-label={tr("반대 근거 연결")}
                  value={String(counterId ?? "")}
                  options={[
                    { value: String(""), label: String(tr("반대 근거 연결")) },
                    ...counters.map((e) => ({ value: String(e.id), label: String(e.excerpt) })),
                  ]}
                  onValueChange={(selected) => counter(selected)}
                />
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={!question.trim()}
                onClick={() =>
                  write("questions.create", { body: question, checkpoint: "", counterId }, () => {
                    ask("");
                    setAdding(false);
                  })
                }
              >
                {tr("질문 남기기")}
              </Button>
              <Button
                variant="ghost-muted"
                size="sm"
                onClick={() => {
                  ask("");
                  setAdding(false);
                }}
              >
                {tr("취소")}
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="ghost-muted" size="sm" onClick={() => setAdding(true)}>
            + {tr("메모 · 질문 추가")}
          </Button>
        )}
        {inquiries.map((q) => (
          <Thread profile={profile} key={q.id} {...props} q={q} />
        ))}
        {state.peers?.some((p) => p.claim === claim.id) && (
          <section>
            <h3 className="text-section font-semibold text-foreground">
              {tr("팀원별 판단과 의견")}
            </h3>
            <div data-review="peer-grid" className="grid gap-3">
              {state.peers
                .filter((p) => p.claim === claim.id && !["claims", "evidence"].includes(p.kind))
                .map((p) => (
                  <article key={p.id}>
                    <strong>
                      {p.name} ·
                      {status[p.kind as keyof typeof status] ??
                        (p.kind === "counter"
                          ? tr("반론")
                          : p.kind === "questions"
                            ? tr("질문")
                            : tr("응답"))}
                    </strong>
                    {p.url && <small className="text-sm text-muted-foreground">{p.url}</small>}
                    <p className="text-sm leading-relaxed text-muted-foreground">{p.text}</p>
                    {["counter", "rejected"].includes(p.kind) &&
                      (p.resolved ? (
                        <small className="text-sm text-muted-foreground">{tr("검토함")}</small>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => write("sync.resolve", { id: p.id })}
                        >
                          {tr("이견 검토 완료")}
                        </Button>
                      ))}
                  </article>
                ))}
            </div>
          </section>
        )}
      </fieldset>
    </section>
  );
}
function Thread({
  profile,
  plan,
  q,
  state,
  version,
  claim,
  run,
  write,
  task,
  refresh,
  notify,
  resume,
}: Panel & { q: Inquiry; profile: string; plan: (id: string) => void }) {
  const [reply, enter] = useReviewDraft(state.project.id, q.id, "reply");
  const [replying, setReplying] = useState(false);
  const author = profile || tr("나");
  const copySummary = () =>
    void task(async () => {
      const payload = { question: q.id, include: false, hidden: resume.hidden };
      const preview = await run<{ hash: string }>("handoffs.preview", payload);
      await run("handoffs.copy", {
        version: version.id,
        claim: claim?.id,
        ...payload,
        hash: preview.hash,
        confirmed: true,
      });
      await refresh();
      notify(tr("클립보드에 복사했어요."));
    });
  return (
    <div data-review="question" className="my-3 space-y-3 border-t border-border/70 pt-4">
      <p className="text-sm leading-relaxed text-foreground">{q.body}</p>
      <section id={"reply-" + q.id} tabIndex={-1} className="space-y-1.5">
        {(q.resolution || state.replies.some((r) => r.question === q.id)) && (
          <h4 className="text-section font-medium text-muted-foreground">
            {q.resolution ? tr("해소 ·") + " " + q.resolution : tr("회신")}
          </h4>
        )}
        {state.replies
          .filter((r) => r.question === q.id)
          .map((r) => (
            <p key={r.id} className="text-sm text-muted-foreground">
              <span className="text-sm">
                {tr("버전")} {state.versions.find((v) => v.id === r.version)?.seq} · {r.author}
              </span>
              <br />
              <span className="text-foreground">{r.body}</span>
            </p>
          ))}
      </section>
      <div className="flex min-w-0 flex-wrap items-center gap-1 border-t border-border pt-2">
        <Button size="compact" variant="ghost" onClick={copySummary}>
          {tr("질문·근거 복사")}
        </Button>
        <Button size="compact" variant="ghost" onClick={() => plan(q.id)}>
          {tr("다음 실험 계획")}
        </Button>
        {!q.resolution && (
          <Button
            size="compact"
            variant={replying ? "secondary" : "ghost"}
            aria-expanded={replying}
            aria-controls={"compose-" + q.id}
            onClick={() => setReplying(!replying)}
          >
            {tr("회신 · 해소")}
          </Button>
        )}
      </div>
      {replying && !q.resolution && (
        <div id={"compose-" + q.id} className="space-y-2">
          <Textarea
            value={reply}
            onChange={(e) => enter(e.target.value)}
            placeholder={tr("회신 또는 해소 이유")}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={!reply.trim()}
              onClick={() =>
                write(
                  "questions.reply",
                  { question: q.id, body: reply, author, kind: "agree" },
                  () => {
                    enter("");
                    setReplying(false);
                  },
                )
              }
            >
              {tr("회신 기록")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!reply.trim()}
              onClick={() =>
                write("questions.resolve", { question: q.id, reason: reply }, () => {
                  enter("");
                  setReplying(false);
                })
              }
            >
              {tr("해소")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function PlanDialog({
  state,
  claim,
  version,
  suggestion,
  write,
  run,
  notify,
  questions,
  selected,
  close,
}: Panel & {
  questions: Inquiry[];
  selected: string | null;
  suggestion?: MasterPlan;
  close: () => void;
}) {
  const [choice, pick] = useState("");
  const [created, setCreated] = useState("");
  const [acknowledged, acknowledge] = useState(false);
  const [edits, setEdits] = useState<Record<string, Record<string, string>>>({});
  if (selected === null || !claim) return null;
  const createdQuestion = state.plans.find((p) => p.id === created)?.question;
  const q =
    questions.find((item) => item.id === choice) ??
    questions.find((item) => item.id === selected) ??
    questions.find((item) => item.id === createdQuestion) ??
    questions.findLast((item) => !item.resolution) ??
    questions.at(-1);
  const last = q && state.plans.findLast((p) => p.question === q.id);
  const key = q?.id ?? "";
  const suggested = suggestion
    ? {
        question: suggestion.question,
        baseline: suggestion.baseline ?? "",
        candidate: suggestion.candidate ?? "",
        fixed: suggestion.controls.join(", "),
        criterion: suggestion.criterion,
      }
    : {};
  const saved = Object.fromEntries(
    Object.entries(last?.design ?? suggested).filter(([, v]) => v?.trim()),
  );
  const design: Record<string, string> = edits[key] ?? {
    ...prefillPlanDesign(state, claim.id, version, tr),
    question:
      q?.body ||
      state.evidence.findLast((e) => e.claim === claim.id && e.role === "counter")?.excerpt ||
      claim.text,
    ...saved,
  };
  const goal = design.question?.trim() ?? "";
  const keys = Object.keys(designFields);
  const complete = !!goal && keys.every((k) => design[k]?.trim());
  const current =
    last?.status === "ready" &&
    goal === (last.design.question?.trim() || q?.body.trim()) &&
    keys.every((k) => design[k] === last.design[k]);
  const needsReview =
    !!q &&
    ((!q.resolution && state.replies.some((r) => r.question === q.id && r.kind === "counter")) ||
      state.versions.some((v) => v.seq > version.seq && v.changed?.includes(q.claim)));
  const confirmed = needsReview && acknowledged;
  const { linkedProjectId, linkedEnvironmentId, sample } = state.project;
  const linked =
    !window.reviewBridge?.offline && !sample && linkedProjectId && linkedEnvironmentId
      ? { project: linkedProjectId, environment: linkedEnvironmentId }
      : null;
  const dismiss = () => {
    pick("");
    setCreated("");
    acknowledge(false);
    close();
  };
  const save = (status: "draft" | "ready", after?: (id: string) => void) => {
    const source = q ? { question: q.id, plan: last?.id } : { newQuestion: goal };
    write("plans.save", { ...source, design, status }, (id) => {
      if (!q) {
        setEdits({});
        setCreated(id);
      }
      if (suggestion) dismiss();
      after?.(id);
    });
  };
  return (
    <ReviewDialog wide withHeader title={tr("다음 실험 계획")} dismiss={dismiss}>
      <fieldset disabled={state.project.archived} className="min-w-0 space-y-3">
        <PlanFields
          key={key}
          design={design}
          edit={(next) => {
            acknowledge(false);
            setEdits({ ...edits, [key]: next });
          }}
        >
          {questions.length > 1 && (
            <ChoiceSelect
              aria-label={tr("계획의 질문")}
              value={key}
              options={questions.map((item) => ({ value: item.id, label: item.body }))}
              onValueChange={(id) => {
                acknowledge(false);
                pick(id);
              }}
            />
          )}
        </PlanFields>
        {needsReview && (linked || current) && (
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={acknowledged} onCheckedChange={acknowledge} />
            {tr("근거 변경과 이견을 확인했어요")}
          </label>
        )}
        {goal && !complete && <p role="status">{tr("비어 있는 세부 항목을 확인해 주세요.")}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
          <Button variant="secondary" size="sm" disabled={!goal} onClick={() => save("draft")}>
            {suggestion ? tr("질문과 초안 저장") : tr("초안 저장")}
          </Button>
          {current && (
            <Button
              variant="outline"
              size="sm"
              disabled={needsReview && !confirmed}
              onClick={() =>
                write("plans.export", { plan: last.id, markdown: true, confirmed }, () =>
                  notify(tr("계획을 저장했어요.")),
                )
              }
            >
              {tr("Markdown 저장")}
            </Button>
          )}
          <Button size="sm" disabled={!complete || current} onClick={() => save("ready")}>
            {tr("계획 확정")}
          </Button>
          {linked && (
            <Suspense fallback={null}>
              <PlanChat
                {...linked}
                prepare={(start) => (current ? start(last.id) : save("ready", start))}
                disabled={!complete || (needsReview && !confirmed)}
                confirmed={confirmed}
                run={run}
              />
            </Suspense>
          )}
        </div>
        {linked && !current && (
          <p className="text-reading text-muted-foreground">
            {tr("대화 초안으로 넘기면 계획이 확정돼요. 메시지는 전송되지 않아요.")}
          </p>
        )}
        {last?.status === "ready" && !current && (
          <p role="status" className="text-sm text-muted-foreground">
            {tr("변경한 계획을 다시 확정하면 내보낼 수 있어요.")}
          </p>
        )}
      </fieldset>
    </ReviewDialog>
  );
}
