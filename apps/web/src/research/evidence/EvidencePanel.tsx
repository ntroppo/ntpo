import { useImperativeHandle, useRef, type RefObject } from "react";
import type {
  ProjectId,
  ResearchEvidenceRef,
  ResearchObservedEvidence,
  ThreadId,
} from "@ntpo/contracts";

import { LayersIcon, GitBranchIcon, GitCommitIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";

import { useResearch, useResearchAction, useResearchCan, useResearchResource } from "../context";
import { useResearchLocale, useResearchText } from "../i18n";
import {
  DisclosureSummary,
  formatResearchTime,
  RecordKindLabel,
  ResearchFailureNotice,
  shortSha,
} from "../ui";

export function evidenceKey(projectId: ProjectId, threadId?: ThreadId): string {
  return threadId === undefined ? `evidence:${projectId}` : `evidence:${projectId}:${threadId}`;
}

// Summaries are free text. Only separate a complete, labelled measurement, never a
// progress percentage, threshold, date, run id, or one number out of a comparison.
function measurement(summary: string | null) {
  const match = summary
    ?.trim()
    .match(
      /^((?:[a-z_]+=\d+(?:\.\d+)?[ \t]+)?(?:평균|중앙값|정확도|응답 시간|실행 시간|mean|average|median|accuracy|latency|duration|p\d{1,2}))[ \t:]+([+-]?\d+(?:\.\d+)?[ \t]*(?:%|ms|s|초|밀리초))$/iu,
    );
  return match ? { label: match[1], value: match[2] } : null;
}

export function EvidenceEntry(props: { readonly evidence: ResearchObservedEvidence }) {
  const text = useResearchText();
  const locale = useResearchLocale();
  const { evidence } = props;
  const source = evidence.source;
  const ko = locale === "ko";
  const run = source.type === "thread_run" ? source : null;
  const failed = run?.runStatus === "failed" || run?.outcome === "failed";
  const succeeded = run?.runStatus === "completed" && run.outcome === "succeeded";
  const result = succeeded ? measurement(run.summary) : null;
  const note = evidence.note.trim() ? evidence.note : null;
  function outcomeLabel() {
    if (failed) return ko ? "실행 실패" : "Run failed";
    if (succeeded) return ko ? "실행 성공" : "Run succeeded";
    if (run?.outcome && run.outcome !== "succeeded") return text.runOutcome[run.outcome];
    switch (run?.runStatus) {
      case "cancelled":
        return text.runOutcome.cancelled;
      case "interrupted":
        return ko ? "실행 중단" : "Interrupted";
      case "rolled_back":
        return ko ? "실행 취소됨" : "Rolled back";
      default:
        return ko ? "결과 미확인" : "Outcome unknown";
    }
  }
  return (
    <li
      lang={locale}
      data-evidence-id={evidence.id}
      data-evidence-source={source.type}
      className="flex min-w-0 flex-col gap-2.5 border-t border-border py-4 text-sm leading-relaxed wrap-anywhere [:lang(ko)]:break-keep"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <RecordKindLabel kind="observed" />
        {run ? (
          <span
            data-outcome={failed ? "failed" : (run.outcome ?? undefined)}
            className={
              failed
                ? "font-semibold text-destructive-foreground"
                : succeeded
                  ? "font-medium text-success-foreground"
                  : "font-medium text-warning-foreground"
            }
          >
            {outcomeLabel()}
          </span>
        ) : (
          <span className="text-meta tabular-nums text-muted-foreground">
            <span className="sr-only">{text.recordedAt} </span>
            {formatResearchTime(evidence.recordedAt, locale)}
          </span>
        )}
      </div>
      {source.type === "thread_run" ? (
        result ? (
          <div className="space-y-1">
            <p className="text-page font-semibold tabular-nums">{result.value}</p>
            <p className="whitespace-pre-wrap text-muted-foreground">
              <span>{result.label}</span>
              {note && (
                <>
                  {" "}
                  · <span>{note}</span>
                </>
              )}
            </p>
          </div>
        ) : (
          <p className="text-reading font-semibold whitespace-pre-wrap">
            {source.summary?.trim() ? source.summary : text.noSummary}
          </p>
        )
      ) : (
        <p className="text-base font-semibold">
          {text.reportVersionEvidence(source.version)}
          <span className="mt-1 block font-mono text-meta font-normal text-muted-foreground">
            SHA-256 {shortSha(source.sha256)}
          </span>
        </p>
      )}
      {note && !result ? (
        <p className="border-s-2 border-info/60 ps-3 whitespace-pre-wrap text-foreground">
          {evidence.note}
        </p>
      ) : null}
      {source.type === "thread_run" && (
        <details>
          <DisclosureSummary>{ko ? "실행 상세" : text.runDetails}</DisclosureSummary>
          <dl className="mt-2 grid min-w-0 grid-cols-[fit-content(40%)_minmax(0,1fr)] gap-x-3 gap-y-2 rounded-md bg-muted/50 p-2.5 text-work-log">
            {result && (
              <>
                <dt className="text-muted-foreground">{text.summary}</dt>
                <dd className="whitespace-pre-wrap">{source.summary}</dd>
              </>
            )}
            <dt className="text-muted-foreground">{text.recordedAt}</dt>
            <dd>{formatResearchTime(evidence.recordedAt, locale)}</dd>
            <dt className="text-muted-foreground">{text.runStatus}</dt>
            <dd>{source.runStatus}</dd>
            {source.outcome !== null && (
              <>
                <dt className="text-muted-foreground">{text.outcome}</dt>
                <dd>{source.outcome}</dd>
              </>
            )}
            <dt className="text-muted-foreground">{text.reportedAt}</dt>
            <dd>
              {source.reportedAt === null
                ? text.none
                : formatResearchTime(source.reportedAt, locale)}
            </dd>
            {source.branch !== null ? (
              <>
                <dt className="text-muted-foreground">{text.branch}</dt>
                <dd className="flex min-w-0 items-center gap-1 font-mono">
                  <GitBranchIcon className="size-3 shrink-0" aria-hidden />
                  <span className="min-w-0">{source.branch}</span>
                </dd>
              </>
            ) : null}
            {source.commits.length > 0 ? (
              <>
                <dt className="text-muted-foreground">{text.commits}</dt>
                <dd className="flex flex-wrap gap-1 font-mono">
                  {source.commits.map((commit) => (
                    <span key={commit} className="inline-flex items-center gap-0.5">
                      <GitCommitIcon className="size-3" aria-hidden />
                      {shortSha(commit)}
                    </span>
                  ))}
                </dd>
              </>
            ) : null}
          </dl>
        </details>
      )}
    </li>
  );
}

export function EvidencePanel(props: {
  readonly projectId: ProjectId;
  readonly threadId?: ThreadId;
  readonly jump?: RefObject<null | ((ref: ResearchEvidenceRef) => void)>;
}) {
  const text = useResearchText();
  const locale = useResearchLocale();
  const { calls } = useResearch();
  const canLink = useResearchCan("evidenceLinkRun");
  const { projectId, threadId } = props;
  const evidence = useResearchResource(evidenceKey(projectId, threadId), (research) =>
    research.evidenceList({ projectId, ...(threadId === undefined ? {} : { threadId }) }),
  );
  const action = useResearchAction();

  const link = async () => {
    if (threadId === undefined || !canLink || action.pending) return;
    const result = await action.run(() => calls.evidenceLinkRun({ projectId, threadId }));
    if (result?.ok) await evidence.refresh();
  };

  const items = evidence.value?.evidence ?? [];
  const panel = useRef<HTMLElement>(null);
  useImperativeHandle(props.jump, () => (ref) => {
    const match = items.find(({ id, source }) => {
      if (ref.type === "evidence") return id === ref.evidenceId;
      if (ref.type === "thread_run")
        return (
          source.type === "thread_run" &&
          source.threadId === ref.threadId &&
          source.runId === ref.runId
        );
      return (
        source.type === "report_version" &&
        source.reportId === ref.reportId &&
        source.version === ref.version
      );
    });
    const row =
      match &&
      panel.current?.querySelector<HTMLElement>(`[data-evidence-id="${CSS.escape(match.id)}"]`);
    const target = row ?? panel.current;
    if (!target) return;
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start" });
  });
  return (
    <section
      lang={locale}
      ref={panel}
      aria-label={text.evidenceTitle}
      className="flex min-w-0 flex-col gap-3 wrap-anywhere [:lang(ko)]:break-keep"
    >
      <header className="space-y-2">
        <h3 className="flex items-center gap-2 text-section font-semibold">
          <LayersIcon aria-hidden className="size-4 text-info-foreground" />
          {text.evidenceTitle}
          {items.length > 0 && (
            <span className="text-sm tabular-nums text-info-foreground">{items.length}</span>
          )}
        </h3>
        {evidence.value !== null && items.length === 0 ? (
          <p className="pt-2 text-base leading-6">{text.evidenceEmpty}</p>
        ) : null}
        <p className="text-sm leading-relaxed text-muted-foreground">{text.evidenceSnapshot}</p>
      </header>
      {threadId !== undefined ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-h-9 self-start"
          aria-disabled={!canLink || action.pending}
          onClick={() => void link()}
        >
          {text.linkLatestRun}
        </Button>
      ) : null}
      <ResearchFailureNotice failure={action.failure} />
      <ResearchFailureNotice failure={evidence.failure} onRetry={() => void evidence.refresh()} />
      {evidence.value === null && evidence.failure === null ? (
        <p className="text-reading text-muted-foreground">{text.loading}</p>
      ) : null}
      <ul className="flex flex-col">
        {items.map((entry) => (
          <EvidenceEntry key={entry.id} evidence={entry} />
        ))}
      </ul>
    </section>
  );
}
