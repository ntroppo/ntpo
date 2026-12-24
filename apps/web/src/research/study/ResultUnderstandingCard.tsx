import type { ResearchStudyState, StudyView } from "@ntpo/contracts";
import { CompassIcon, GitBranchIcon, SparklesIcon } from "~/components/solar";
import { Badge } from "~/components/ui/badge";
import { explainStudyResult } from "./resultExplainer";

const badgeVariant = (tone: "success" | "warning" | "destructive" | "neutral") =>
  tone === "success"
    ? "success"
    : tone === "warning"
      ? "warning"
      : tone === "destructive"
        ? "error"
        : "secondary";

export function ResultUnderstandingCard({
  view,
  state,
  ko,
}: {
  readonly view: StudyView;
  readonly state: ResearchStudyState;
  readonly ko: boolean;
}) {
  const explained = explainStudyResult(view, state, ko);
  const cols =
    explained.decisionLink && explained.guardrailSummary
      ? "@md/reader:grid-cols-3"
      : "@md/reader:grid-cols-2";

  return (
    <section
      data-study="result-understanding"
      aria-label={ko ? "결과 쉽게 이해하기" : "Understanding this result"}
      className="space-y-3 rounded-xl border border-border/80 bg-card/70 p-4"
    >
      <div className="flex items-center gap-2">
        <SparklesIcon aria-hidden className="size-4 shrink-0 text-info" />
        <h4 className="text-sm font-semibold text-foreground">
          {ko ? "결과 쉽게 이해하기" : "Understanding this result"}
        </h4>
      </div>

      <p className="text-sm leading-relaxed text-foreground">{explained.headline}</p>

      <div className={`grid gap-3 border-t border-border/60 pt-3 ${cols}`}>
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <span className="text-meta font-medium text-muted-foreground">
              {ko ? "신뢰도" : "Reliability"}
            </span>
            <Badge size="sm" variant={badgeVariant(explained.reliability.tone)}>
              {explained.reliability.label}
            </Badge>
          </div>
          <p className="text-detail leading-snug text-muted-foreground">
            {explained.reliability.detail}
          </p>
        </div>

        {explained.guardrailSummary && (
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="text-meta font-medium text-muted-foreground">
                {ko ? "검사 · 보호 조건" : "Checks & guardrails"}
              </span>
              <Badge size="sm" variant={badgeVariant(explained.guardrailSummary.tone)}>
                {explained.guardrailSummary.label}
              </Badge>
            </div>
            <p className="text-detail leading-snug text-muted-foreground">
              {explained.guardrailSummary.detail}
            </p>
          </div>
        )}

        {explained.decisionLink && (
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1 text-meta font-medium text-muted-foreground">
              <GitBranchIcon aria-hidden className="size-3.5 shrink-0" />
              <span>{ko ? "연결된 결정" : "Triggering decision"}</span>
            </div>
            <p className="text-detail font-medium leading-snug text-foreground wrap-anywhere">
              {explained.decisionLink.decisionText}
            </p>
            {explained.decisionLink.conditionLabel && (
              <p className="text-meta text-muted-foreground wrap-anywhere">
                → {explained.decisionLink.conditionLabel}
              </p>
            )}
          </div>
        )}
      </div>

      <p className="flex items-start gap-2 border-t border-border/60 pt-2.5 text-detail leading-snug text-muted-foreground">
        <CompassIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
        <span>{explained.nextGuidance}</span>
      </p>
    </section>
  );
}
