import { useEffect, useEffectEvent, useState } from "react";
import type { ProjectId, ScopedThreadRef, ThreadId } from "@ntpo/contracts";
import { useThreadProjection } from "~/state/entities";
import { Button } from "~/components/ui/button";
import { useResearch } from "../context";
import { useReadingChoice } from "../shell/readingPosition";
import { StudyDesignPreview } from "./StudyDesignPreview";
import { initialSetup, parseServerSetupDraft, suggestedFields } from "./setupDraft";

type Proposal = { stamp: number; fields: Partial<typeof initialSetup> };

type ProposalProps = {
  silent?: boolean;
  scope: string;
  projectId: ProjectId;
  threadId: ThreadId | undefined;
  threadRef: ScopedThreadRef;
  ko: boolean;
  busy: boolean;
  draft: typeof initialSetup;
  auto: boolean;
  apply: (values: Partial<typeof initialSetup>) => void;
};

export function StudyProposal(props: ProposalProps) {
  const last = useThreadProjection(props.threadRef)?.projection.messages.findLast(
    (m) => m.role === "assistant" && !m.streaming,
  );
  const [revision, reload] = useState(0);
  const [project, openProject] = useState(false);
  if (!props.threadId && !project) {
    return (
      <Button
        type="button"
        className="self-start"
        size="compact"
        variant="ghost-muted"
        onClick={() => openProject(true)}
      >
        {props.ko ? "프로젝트의 최근 AI 설계 불러오기" : "Load latest project design"}
      </Button>
    );
  }
  return (
    <ThreadProposal
      key={JSON.stringify([props.threadId, last?.id, revision])}
      {...props}
      auto={props.auto && revision === 0}
      retry={() => reload((n) => n + 1)}
      closeProject={() => openProject(false)}
    />
  );
}

function ThreadProposal({
  scope,
  silent,
  projectId,
  threadId,
  ko,
  busy,
  draft,
  auto,
  apply,
  retry,
  closeProject,
}: ProposalProps & { retry: () => void; closeProject: () => void }) {
  const { calls } = useResearch();
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [failed, setFailed] = useState(false);
  const [reviewed, markReviewed] = useReadingChoice(
    threadId ? "ai-study-reviewed:" + scope : null,
    Number,
  );
  const [initial] = useState(draft);
  const [empty, setEmpty] = useState(false);
  const [reopen, setReopen] = useState(false);
  const receive = useEffectEvent((next: Proposal) => {
    // Never merge into a branch, a manual design, or a question edited during the read.
    // A hypothesis alone (the Home interview's handoff) is not a design yet.
    if (
      threadId &&
      auto &&
      !busy &&
      draft === initial &&
      next.stamp > reviewed &&
      !draft.parent &&
      !draft.baselineCommand.trim() &&
      !draft.experimentCommand.trim() &&
      !draft.followUpCommand &&
      !draft.metricChosen &&
      draft.metric === initialSetup.metric &&
      draft.metricUnit === initialSetup.metricUnit &&
      draft.metricDirection === initialSetup.metricDirection &&
      draft.samples === initialSetup.samples &&
      draft.workspaceMode === initialSetup.workspaceMode
    ) {
      apply(suggestedFields(next.fields, draft.question));
      markReviewed(next.stamp);
    }
    setProposal(next);
  });
  // oxlint-disable-next-line ntpo/react-effect-budget -- Read suggestions written by the agent while the user is in Chat. Ignore superseded reads.
  useEffect(() => {
    let cancelled = false;
    async function load() {
      const result = await calls.workspaceStateGet({
        projectId,
        kind: "setup_draft",
        ...(threadId ? { scopeKey: threadId } : {}),
      });
      if (cancelled) return;
      if (!result.ok) {
        setFailed(result.failure.kind !== "interrupted");
        return;
      }
      const { payloadJson, updatedAt } = result.value;
      if (payloadJson && updatedAt !== null) {
        receive({ stamp: updatedAt, fields: parseServerSetupDraft(payloadJson) });
      } else {
        setEmpty(true);
      }
      setFailed(false);
    }
    void load().catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [calls, projectId, threadId]);
  if (silent && (failed || !proposal || proposal.stamp <= reviewed)) return null;
  if (failed)
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        {ko
          ? "AI 제안을 불러오지 못했어요. 직접 입력할 수 있어요."
          : "Could not load the AI suggestion. You can still edit manually."}
        <Button size="compact" type="button" variant="outline" onClick={retry}>
          {ko ? "다시 시도" : "Retry"}
        </Button>
      </div>
    );
  if (!threadId && empty)
    return (
      <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        {ko ? "프로젝트에 저장된 AI 설계가 없어요." : "No saved project design yet."}
        <Button size="compact" type="button" variant="ghost-muted" onClick={retry}>
          {ko ? "다시 확인" : "Refresh"}
        </Button>
      </div>
    );
  if (!proposal) return null;
  if (proposal.stamp <= reviewed && !reopen) {
    if (!auto || draft.baselineCommand || draft.experimentCommand || !draft.hypothesis) return null;
    return (
      <Button
        type="button"
        size="compact"
        variant="ghost-muted"
        className="self-start"
        onClick={() => setReopen(true)}
      >
        {ko ? "저장된 AI 설계 다시 보기" : "Review saved AI design"}
      </Button>
    );
  }
  const fields = suggestedFields(proposal.fields, draft.question);
  const dismiss = () => {
    if (!threadId) return closeProject();
    setReopen(false);
    markReviewed(proposal.stamp);
  };
  return (
    <section
      className="grid gap-3 rounded-lg border border-border bg-muted/20 p-4"
      aria-label={ko ? "AI 설계 제안" : "AI design suggestion"}
    >
      <h4 className="text-sm font-semibold">
        {threadId
          ? ko
            ? "AI가 제안한 연구 설계"
            : "Suggested study design"
          : ko
            ? "이 프로젝트의 최근 AI 설계"
            : "Latest project design"}
      </h4>
      <StudyDesignPreview fields={fields} ko={ko} />
      <p className="text-reading leading-relaxed text-muted-foreground">
        {ko
          ? "적용하면 가설과 측정 조건을 교체해요. 직접 적은 질문과 장비, 예산은 유지되고 실행은 별도 승인이 필요해요."
          : "Applying replaces the hypothesis and measurement settings. Your question, targets and budget stay intact. Running requires separate approval."}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          type="button"
          disabled={busy}
          onClick={() => {
            apply(fields);
            dismiss();
          }}
        >
          {ko ? "내 초안에 적용" : "Apply to draft"}
        </Button>
        <Button
          size="compact"
          variant="ghost-muted"
          type="button"
          disabled={busy}
          onClick={dismiss}
        >
          {ko ? "이 제안 넘기기" : "Dismiss suggestion"}
        </Button>
      </div>
    </section>
  );
}
