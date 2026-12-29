import type { ResearchStudyState, StudyView } from "@ntpo/contracts";
import { CompassIcon, GitBranchIcon } from "~/components/solar";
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
  hasSuggestion = false,
}: {
  readonly view: StudyView;
  readonly state: ResearchStudyState;
  readonly ko: boolean;
  readonly hasSuggestion?: boolean;
}) {
  const explained = explainStudyResult(view, state, ko);
  const showGuardrails =
    explained.guardrailSummary !== null && explained.guardrailSummary.tone !== "success";
  const cols =
    explained.decisionLink && showGuardrails ? "@md/reader:grid-cols-3" : "@md/reader:grid-cols-2";

  return (
    <section
      data-study="result-understanding"
      aria-label={ko ? "결과 해석 및 신뢰도" : "Reliability and interpretation"}
      className="space-y-2.5 border-t border-border/70 pt-3"
    >
      <div className={`grid gap-3 ${cols}`}>
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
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

        {showGuardrails && explained.guardrailSummary && (
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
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

      {!hasSuggestion && (
        <p className="flex items-start gap-2 pt-1 text-detail leading-snug text-muted-foreground">
          <CompassIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
          <span>{explained.nextGuidance}</span>
        </p>
      )}
    </section>
  );
}
