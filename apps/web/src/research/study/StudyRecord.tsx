import type { ResearchStudyState } from "@ntpo/contracts";
import { HistoryIcon } from "~/components/solar";

import { useResearchLocale, useResearchText } from "../i18n";
import { StudyLineageTimeline } from "./StudyLineageTimeline";

// Only quote recorded decisions and measurements. An option's AI rationale is not the user's reasoning.
export function StudyRecord({ state }: { state: ResearchStudyState }) {
  const ko = useResearchLocale() === "ko";
  const text = useResearchText();
  const questions = state.questions.toSorted((a, b) => a.createdAt - b.createdAt);
  const first = questions[0];
  const pending = questions.find((q) => q.status === "open");
  const lastDecision = questions
    .filter((q) => q.status === "confirmed" || q.status === "declined" || q.status === "hold")
    .toSorted((a, b) => b.updatedAt - a.updatedAt)[0];
  const lastResult = state.runs
    .filter((run) => run.status === "completed" && run.conditionValue != null)
    .toSorted((a, b) => (b.finishedAt ?? b.startedAt) - (a.finishedAt ?? a.startedAt))[0];
  const running = state.runs.find((run) => run.status === "running" || run.status === "queued");
  if (!lastDecision && !lastResult && !running) return null;
  const chosen = lastDecision?.options.find((o) => o.id === lastDecision.chosenOptionId);
  const answer = lastDecision?.freeTextAnswer?.trim() || chosen?.label;
  const unit = lastResult?.unit ?? state.study?.metricUnit ?? "";
  const decisionStatus =
    lastDecision?.status === "declined"
      ? text.studyDeclinedStatus
      : lastDecision?.status === "hold"
        ? text.studyHoldStatus
        : text.studyConfirmedStatus;
  const records = [
    [ko ? "첫 질문" : "First question", first?.question],
    [
      ko ? "최근 측정" : "Last measurement",
      lastResult
        ? [
            lastResult.conditionLabel,
            lastResult.baselineValue != null
              ? text.studyStepBaseline + " " + lastResult.baselineValue + " " + unit
              : null,
            lastResult.conditionValue + " " + unit,
          ]
            .filter(Boolean)
            .join(" · ")
        : null,
    ],
    [
      ko ? "내 마지막 판단" : "Last decision",
      lastDecision ? [decisionStatus, answer].filter(Boolean).join(" · ") : null,
    ],
    [ko ? "현재 실험" : "Current run", running?.conditionLabel],
    [ko ? "다음 결정" : "Next decision", pending && pending !== first ? pending.question : null],
  ] as const;
  return (
    <section>
      <h3 className="flex items-center gap-2 text-section font-medium">
        <HistoryIcon aria-hidden className="size-4" />
        {ko ? "실험 요약" : "Experiment summary"}
      </h3>
      <dl className="ml-3 space-y-3 border-l border-border px-3 py-2 text-sm wrap-anywhere">
        {records.map(([label, value]) =>
          value ? (
            <div key={label}>
              <dt className="mb-1 text-muted-foreground">{label}</dt>
              <dd className="leading-relaxed">{value}</dd>
            </div>
          ) : null,
        )}
      </dl>
      <StudyLineageTimeline state={state} ko={ko} />
    </section>
  );
}
