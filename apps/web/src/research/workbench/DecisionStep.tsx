import { useState } from "react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Tooltip, TooltipTrigger, TooltipPopup } from "~/components/ui/tooltip";
import type { Decision } from "../../../../../packages/research-workbench-core/src/index.ts";
import { tr } from "./translations";
import type { Panel } from "./Inspector";

export function DecisionStep({
  state,
  claim,
  write,
  notify,
}: Pick<Panel, "state" | "claim" | "write" | "notify">) {
  const status: Record<Decision, string> = {
    supported: tr("채택"),
    needs_evidence: tr("보류"),
    rejected: tr("기각"),
  };
  const [verdict, decide] = useState<Decision | null>(null);
  const [reason, explain] = useState("");
  const [scope, limit] = useState("");
  const [question, ask] = useState("");
  const history = state.decisions.filter((d) => d.claim === claim.id).toReversed();
  const archived = state.project.archived;
  const comparisons = state.comparisons.filter((c) => c.claim === claim.id);
  const canAccept =
    !(claim.kind === "comparison" && comparisons.length === 0) &&
    !comparisons.some((c) => c.results.some((r) => r.status !== "comparable"));
  if (archived && !history.length) return null;
  // The worker enforces every rule; the form only asks for what a status cannot be saved without.
  const needsQuestion =
    verdict === "needs_evidence" &&
    !state.questions.some((q) => q.claim === claim.id && !q.resolution);
  const blocked =
    !verdict ||
    (verdict === "supported" && !scope.trim()) ||
    (needsQuestion && !question.trim()) ||
    (verdict === "rejected" &&
      !reason.trim() &&
      !state.evidence.some((e) => e.claim === claim.id && e.role === "counter"));
  const save = () => {
    if (!verdict || blocked) return;
    return write(
      "claims.decide",
      {
        status: verdict,
        reason: reason.trim(),
        scope: verdict === "supported" ? scope.trim() : "",
        ...(needsQuestion ? { newQuestion: question.trim() } : {}),
      },
      () => {
        decide(null);
        explain("");
        limit("");
        ask("");
        notify(tr("판단을 저장했어요."));
      },
    );
  };
  return (
    <section
      id="jump-decisions"
      tabIndex={-1}
      aria-label={tr("판단")}
      className="space-y-2 border-t border-border py-3"
    >
      <h3 className="text-section font-medium">{tr("판단")}</h3>
      {!archived && (
        <div className="min-w-0 space-y-2">
          <div role="group" aria-label={tr("판단 남기기")} className="grid grid-cols-3 gap-2">
            {(Object.keys(status) as Decision[]).map((id) => (
              <Button
                key={id}
                size="sm"
                variant={id === verdict ? "default" : "outline"}
                aria-pressed={id === verdict}
                disabled={id === "supported" && !canAccept}
                onClick={() => decide(id === verdict ? null : id)}
              >
                {status[id]}
              </Button>
            ))}
          </div>
          {!canAccept && (
            <p className="text-meta text-muted-foreground">
              {tr("조건이 다른 비교는 채택할 수 없어요.")}
            </p>
          )}
          {verdict && (
            <form
              className="min-w-0 space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
            >
              {verdict === "supported" && (
                <Input
                  nativeInput
                  size="sm"
                  aria-label={tr("적용 조건 (예: 배치 8 기준)")}
                  placeholder={tr("적용 조건 (예: 배치 8 기준)")}
                  maxLength={10000}
                  value={scope}
                  onChange={(e) => limit(e.target.value)}
                />
              )}
              {needsQuestion && (
                <Input
                  nativeInput
                  size="sm"
                  aria-label={tr("보류 질문")}
                  placeholder={tr("보류 질문")}
                  maxLength={10000}
                  value={question}
                  onChange={(e) => ask(e.target.value)}
                />
              )}
              <div className="flex min-w-0 items-center gap-2">
                <Input
                  nativeInput
                  size="sm"
                  aria-label={verdict === "rejected" ? tr("기각 이유") : tr("판단 이유")}
                  placeholder={verdict === "rejected" ? tr("기각 이유") : tr("판단 이유")}
                  maxLength={10000}
                  value={reason}
                  onChange={(e) => explain(e.target.value)}
                />
                <Button type="submit" size="sm" disabled={blocked}>
                  {tr("판단 저장")}
                </Button>
              </div>
            </form>
          )}
        </div>
      )}
      {history.map((d) => (
        <p className="flex items-center gap-2 text-reading text-muted-foreground" key={d.id}>
          <span className="shrink-0 font-medium text-foreground">{status[d.status]}</span>
          <Tooltip>
            <TooltipTrigger render={<span className="min-w-0 flex-1 truncate" />}>
              {[d.reason, d.scope].filter(Boolean).join(" · ")}
            </TooltipTrigger>
            <TooltipPopup>{[d.reason, d.scope].filter(Boolean).join(" · ")}</TooltipPopup>
          </Tooltip>
          <time dateTime={d.created}>{d.created.slice(0, 16).replace("T", " ")}</time>
        </p>
      ))}
    </section>
  );
}
