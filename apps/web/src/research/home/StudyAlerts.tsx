import { useEffect, useEffectEvent, useRef } from "react";
import { showBotStudyAlert, useBotStudyAlerts } from "~/components/ntpoBot/studyAlerts";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useResearchLocale } from "../i18n";
import type { HomeStudy } from "./useHomeStudies";

type Target = { scope: string; run?: string; question?: string };
type Notice = { target: Target; kind: "approval" | "failure" | "result" | "review" };
type History = {
  finished: Set<string>;
  questions: Set<string>;
  settlements: Map<number, "run" | "review">;
};

function scopeOf({ project, state }: HomeStudy) {
  return JSON.stringify([
    project.environmentId,
    project.id,
    state.study?.studyId,
    state.study?.threadId,
  ]);
}

export function useStudyAlerts(
  entries: HomeStudy[],
  loading: boolean,
  refresh: () => void,
  visit: (row?: HomeStudy, run?: string, question?: string) => void,
) {
  const ko = useResearchLocale() === "ko";
  const enabled = useBotStudyAlerts();
  const reload = useEffectEvent(refresh);
  const previous = useRef(new Map<string, History>());
  const follow = useStableCallback((target?: Target) => {
    const row =
      target &&
      entries.find((item) => scopeOf(item) === target.scope && item.state.study?.threadId);
    if (
      !row ||
      (target?.run && !row.state.runs.some((r) => r.runId === target.run)) ||
      (target?.question &&
        !row.state.questions.some((q) => q.id === target.question && q.status === "open"))
    )
      return visit();
    visit(row, target?.run, target?.question);
  });

  // oxlint-disable-next-line ntpo/react-effect-budget -- Observe study transitions even while alerts are off, so opting in never replays past events.
  useEffect(() => {
    if (loading) return;
    const next = new Map<string, History>();
    const notices: Notice[] = [];
    let watch = false;
    for (const row of entries) {
      const scope = scopeOf(row);
      if (next.has(scope)) continue;
      const { state, project } = row;
      const allowed = {
        result: enabled(project.environmentId, "result"),
        failure: enabled(project.environmentId, "failure"),
        approval: enabled(project.environmentId, "approval"),
        review: enabled(project.environmentId, "review"),
      };
      const prior = previous.current.get(scope);
      const history = prior ?? {
        finished: new Set<string>(),
        questions: new Set<string>(),
        settlements: new Map<number, "run" | "review">(),
      };
      next.set(scope, history);
      for (const run of state.runs) {
        if (!run.runId || history.finished.has(run.runId)) continue;
        if (["running", "queued", "unknown", "cancel_requested"].includes(run.status)) {
          if (Object.values(allowed).some(Boolean)) watch = true;
          continue;
        }
        history.finished.add(run.runId);
        const kind = run.status === "completed" ? "result" : "failure";
        // The server creates its next_step at the same instant as run settlement.
        // Keep that association across refreshes, including review-only opt-ins.
        if (run.finishedAt != null) {
          const paired = history.settlements.get(run.finishedAt) === "review";
          if (!prior || allowed[kind] || !allowed.review || run.status === "stopped")
            history.settlements.set(run.finishedAt, "run");
          if (paired) continue;
        }
        if (prior && run.status !== "stopped" && allowed[kind])
          notices.push({ kind, target: { scope, run: run.runId } });
      }
      for (const q of state.questions) {
        if (!q.id || q.status !== "open" || history.questions.has(q.id)) continue;
        history.questions.add(q.id);
        const kind = q.kind === "next_step" ? "review" : "approval";
        if (kind === "review") {
          if (history.settlements.has(q.createdAt)) continue;
          if (!prior || allowed.review) history.settlements.set(q.createdAt, "review");
        }
        if (prior && allowed[kind]) notices.push({ kind, target: { scope, question: q.id } });
      }
    }
    previous.current = next;
    if (notices.length) {
      const single = notices.length === 1 ? notices[0] : undefined;
      const labels = {
        result: ko ? "실행 완료" : "Run completed",
        failure: ko ? "실행 실패" : "Run failed",
        approval: ko ? "승인·질문" : "Approval or question",
        review: ko ? "결과 검토" : "Review results",
      };
      const body = single
        ? labels[single.kind]
        : ko
          ? notices.length + "건의 새 소식 · 홈에서 확인해 주세요."
          : notices.length + " updates. Check Home.";
      const silent = notices.every(({ kind }) => kind === "result" || kind === "review");
      showBotStudyAlert(body, () => follow(single?.target), silent);
    }
    if (!watch) return;
    const timer = window.setTimeout(() => reload(), 30000);
    return () => window.clearTimeout(timer);
  }, [entries, loading, ko, follow, enabled]);
}
