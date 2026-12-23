import { useState } from "react";
import { tr } from "./translations";
import type {
  Claim,
  Source,
  Resume,
  Version,
} from "../../../../../packages/research-workbench-core/src/model.ts";
import { latest } from "../../../../../packages/research-workbench-core/src/model.ts";
import type { Props, Writer } from "./Reader";
import { useReviewDraft } from "./drafts";

import { Button } from "~/components/ui/button";
import { ReviewDialog } from "./ReviewDialog";
import { InspectorHeader } from "./InspectorHeader";
import { EvidenceStep } from "./EvidenceStep";
import { CompareStep, ComparisonSummary } from "./CompareStep";
import { DecisionStep } from "./DecisionStep";
import { InspectorMore, PlanDialog } from "./InspectorMore";
export type Panel = Props & {
  requested: Props["destination"];
  selectedComparison: string;
  write: Writer;
  version: Version;
  claim: Claim;
  source: Source | null;
  resume: Resume;
  update: (patch: Partial<Resume>) => void;
  close: () => void;
  onSource: (s: Source, t: string) => void;
};

export function Inspector(props: Panel) {
  const { state, version, claim, requested } = props;
  const [question, ask] = useReviewDraft(state.project.id, version.id, claim.id, "question");
  type Tool = "compare" | "notes" | "compose" | "plan" | "decision" | null;
  const [planQuestion, selectPlan] = useState("");
  const [chosen, choose] = useState<{ request: Panel["requested"]; tool: Tool } | null>(null);
  const target = requested?.claimId && requested.claimId !== claim.id ? null : requested;
  const fromLink = chosen?.request !== requested;
  const tool = !fromLink
    ? chosen.tool
    : target?.panel === "compare"
      ? "compare"
      : target?.panel === "replies"
        ? "notes"
        : null;
  const open = (tool: Tool) => choose({ request: requested, tool });
  const close = () => open(null);
  const plan = (id: string) => {
    selectPlan(id);
    open("plan");
  };
  const note = (text: string) => {
    ask(question.trim() ? question + "\n" + text : text);
    open("compose");
  };
  const comparison = latest(state.comparisons, claim.id);
  const evidence = state.evidence.filter((e) => e.claim === claim.id);
  const questions = state.questions.filter((q) => q.claim === claim.id);
  const pending = questions.filter((q) => !q.resolution).length;
  const compareLabel = comparison ? tr("조건 비교") : tr("조건 비교 추가");
  const archived = state.project.archived;
  return (
    <>
      <InspectorHeader key={claim.id} {...props} />
      <div className="min-w-0 px-4 pb-4">
        <section className="min-w-0 space-y-1.5 py-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-section font-medium">
              {tr("근거")}
              {evidence.length > 2 && (
                <span className="ml-1 text-sm text-muted-foreground">{evidence.length}</span>
              )}
            </h3>
            <Button variant="ghost-muted" size="compact" onClick={() => open("compare")}>
              {compareLabel}
            </Button>
          </div>
          <EvidenceStep {...props} refs={evidence} />
          {comparison && <ComparisonSummary comparison={comparison} />}
        </section>
        <footer className="flex flex-wrap items-center justify-between gap-1 border-t border-border pt-2">
          <Button variant="ghost-muted" size="compact" onClick={() => open("notes")}>
            {tr("메모 · 질문")}
            {pending ? " (" + pending + ")" : ""}
          </Button>
          <Button variant="ghost-muted" size="compact" onClick={() => open("decision")}>
            {tr("판단")}
          </Button>
          <Button variant="ghost-muted" size="compact" onClick={() => plan("")}>
            {tr("다음 실험 계획")}
          </Button>
        </footer>
        {tool === "decision" && (
          <ReviewDialog withHeader title={tr("판단")} focusId="jump-decisions" dismiss={close}>
            <DecisionStep state={state} claim={claim} write={props.write} notify={props.notify} />
          </ReviewDialog>
        )}
        {tool === "compare" && (
          <ReviewDialog withHeader title={compareLabel} focusId="jump-compare" dismiss={close}>
            <fieldset id="jump-compare" tabIndex={-1} disabled={archived} className="min-w-0">
              <CompareStep
                {...props}
                selectedComparison={fromLink ? props.selectedComparison : ""}
                ask={note}
                close={close}
              />
            </fieldset>
          </ReviewDialog>
        )}
        {(tool === "notes" || tool === "compose") && (
          <ReviewDialog
            withHeader
            title={tr("메모 · 질문")}
            dismiss={close}
            focusId={
              tool === "compose"
                ? "review-question-input"
                : fromLink && target?.questionId
                  ? "reply-" + target.questionId
                  : undefined
            }
          >
            <InspectorMore
              {...props}
              plan={plan}
              compose={tool === "compose"}
              question={question}
              ask={ask}
            />
          </ReviewDialog>
        )}
        <PlanDialog
          {...props}
          selected={tool === "plan" ? planQuestion : null}
          questions={questions}
          close={close}
        />
      </div>
    </>
  );
}
