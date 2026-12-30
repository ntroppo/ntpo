import type { ResearchStudyRun, ResearchStudyState } from "@ntpo/contracts";
import { XIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { runReviewView, type DecisionFlowNode } from "./decisionFlowModel";
import { ReviewStart } from "./RunReviewCard";

const label = "text-meta font-medium text-muted-foreground";

function NodeLinks({
  title,
  empty,
  nodes,
  onSelect,
}: {
  readonly title: string;
  readonly empty: string;
  readonly nodes: ReadonlyArray<DecisionFlowNode>;
  readonly onSelect: (id: string) => void;
}) {
  return (
    <div className="space-y-1">
      <p className={label}>{title}</p>
      {nodes.length > 0 ? (
        <ul className="space-y-1">
          {nodes.map((node) => (
            <li key={node.id}>
              <button
                type="button"
                onClick={() => onSelect(node.id)}
                className="cursor-pointer text-left text-detail text-foreground underline-offset-2 hover:underline wrap-anywhere"
              >
                {node.badge}: {node.title}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-detail text-muted-foreground">{empty}</p>
      )}
    </div>
  );
}

function settledAnswer(node: DecisionFlowNode): string | null {
  const question = node.kind === "run" ? node.question : undefined;
  if (!question) return null;
  const answer =
    question.freeTextAnswer?.trim() ||
    question.options.find((option) => option.id === question.chosenOptionId)?.label;
  return answer ? `${question.question} · ${answer}` : question.question;
}

export function DecisionFlowInspector({
  node,
  nodes,
  state,
  ko,
  onSelect,
  onClose,
  onSelectRun,
  onChanged,
}: {
  readonly node: DecisionFlowNode;
  readonly nodes: ReadonlyMap<string, DecisionFlowNode>;
  readonly state: ResearchStudyState;
  readonly ko: boolean;
  readonly onSelect: (id: string) => void;
  readonly onClose: () => void;
  readonly onSelectRun: ((run: ResearchStudyRun) => void) | undefined;
  readonly onChanged: ((next: ResearchStudyState) => void) | undefined;
}) {
  const run = node.kind === "run" ? node.run : undefined;
  const approved = settledAnswer(node);
  const concerns = node.review?.latest?.concerns ?? [];
  const unverified = node.review?.latest?.verdict?.unverifiedNumbers ?? [];
  const linked = (ids: ReadonlyArray<string>) => ids.flatMap((id) => nodes.get(id) ?? []);
  const reviewHere =
    run && !nodes.has(`v:${run.runId}`) && runReviewView(state, run)?.stage === "ready";
  return (
    <div data-flow-inspector className="space-y-3 border-t border-border pt-3 text-detail">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <p className="font-semibold text-foreground wrap-anywhere">
            {node.badge} · {node.title}
          </p>
          {node.detail && node.detail !== node.title && (
            <p className="text-muted-foreground wrap-anywhere">{node.detail}</p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {run && onSelectRun && (
            <Button size="compact" variant="outline" onClick={() => onSelectRun(run)}>
              {ko ? "이 실행 보기" : "Inspect run"}
            </Button>
          )}
          <Button
            size="icon-sm"
            variant="ghost-muted"
            aria-label={ko ? "선택 해제" : "Clear selection"}
            onClick={onClose}
          >
            <XIcon aria-hidden className="size-3.5" />
          </Button>
        </div>
      </div>
      {approved && (
        <div className="space-y-1">
          <p className={label}>{ko ? "승인한 내용" : "Approved"}</p>
          <p className="text-foreground wrap-anywhere">{approved}</p>
        </div>
      )}
      {concerns.length > 0 && (
        <div className="space-y-1">
          <p className={label}>{ko ? "검수에서 짚은 점" : "Raised in the review"}</p>
          <ul className="list-disc space-y-1.5 ps-4">
            {concerns.map((concern) => (
              <li key={concern.text + concern.check} className="wrap-anywhere">
                <p className="text-foreground">{concern.text}</p>
                {concern.check && (
                  <p className="text-muted-foreground">
                    {ko ? "확인 방법: " : "How to check: "}
                    {concern.check}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {unverified.length > 0 && (
        <p className="text-warning-foreground wrap-anywhere">
          {ko ? "근거에서 확인하지 못한 수치: " : "Numbers not found in the evidence: "}
          {unverified.join(", ")}
        </p>
      )}
      {reviewHere && (
        <div className="flex max-w-xs flex-col gap-1.5">
          <p className={label}>{ko ? "검수" : "Review"}</p>
          <ReviewStart state={state} run={run} ko={ko} onChanged={onChanged} />
        </div>
      )}
      <div className="grid gap-2 border-t border-border/60 pt-2 sm:grid-cols-2">
        <NodeLinks
          title={ko ? "앞선 원인" : "Caused by"}
          empty={ko ? "시작 가설이에요." : "Root hypothesis."}
          nodes={linked(node.upstreamIds)}
          onSelect={onSelect}
        />
        <NodeLinks
          title={ko ? "이어진 결과" : "Led to"}
          empty={ko ? "아직 기록된 후속 단계가 없어요." : "No follow-up recorded yet."}
          nodes={linked(node.downstreamIds)}
          onSelect={onSelect}
        />
      </div>
    </div>
  );
}
