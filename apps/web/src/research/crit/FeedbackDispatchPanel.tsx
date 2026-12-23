import { useRef, useState } from "react";
import { flushSync } from "react-dom";

import { LoadingText } from "~/components/micro/loading";
import { SendIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";

import { useResearch, useResearchCan, useResearchResource } from "../context";
import { useResearchLocale, useResearchText } from "../i18n";
import { createRequestGate } from "../resource";
import { formatResearchTime, ResearchFailureNotice } from "../ui";
import {
  type FeedbackStatus,
  type FeedbackTarget,
  feedbackDispatchInput,
  findRequest,
  newRequestId,
  prepareFeedback,
  statusFromDispatch,
  statusFromRecord,
} from "./feedbackLogic";

export function feedbackHistoryKey(target: FeedbackTarget): string {
  return `feedback:${target.projectId}:${target.reportId}`;
}

function FeedbackHistory(props: { readonly target: FeedbackTarget }) {
  const text = useResearchText();
  const locale = useResearchLocale();
  const history = useResearchResource(feedbackHistoryKey(props.target), (calls) =>
    calls.reviewFeedbackHistory({ ...props.target, limit: 50 }),
  );
  const rows = history.value ?? [];
  return (
    <section aria-label={text.feedbackHistory} className="flex flex-col gap-1">
      <h4 className="text-section font-semibold text-foreground">{text.feedbackHistory}</h4>
      <ResearchFailureNotice failure={history.failure} onRetry={() => void history.refresh()} />
      {history.value !== null && rows.length === 0 ? (
        <p className="text-reading text-muted-foreground">{text.feedbackHistoryEmpty}</p>
      ) : null}
      <ul className="flex flex-col gap-1">
        {rows.map((row) => (
          <li
            key={`${row.requestId}:${row.messageId}`}
            data-request-id={row.requestId}
            data-outcome={row.outcome}
            className="flex flex-wrap items-center gap-x-2 text-sm"
          >
            <span className="font-medium text-foreground">R{row.round}</span>
            <span className="text-muted-foreground">{text.versionLabel(row.version)}</span>
            <span className="rounded-sm border border-border px-1 text-2xs">
              {text.feedbackOutcome[row.outcome]}
            </span>
            <span className="text-muted-foreground">
              {formatResearchTime(row.dispatchedAt, locale)}
            </span>
            {row.answerVersion !== null ? (
              <span className="text-muted-foreground">{text.answeredIn(row.answerVersion)}</span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function FeedbackDispatchPanel(props: { readonly target: FeedbackTarget }) {
  const text = useResearchText();
  const { calls } = useResearch();
  const canPreview = useResearchCan("reviewFeedbackPreview");
  const canDispatch = useResearchCan("reviewFeedbackDispatch");
  const [status, setStatus] = useState<FeedbackStatus>({ phase: "idle" });
  const [gate] = useState(createRequestGate);
  const panelRef = useRef<HTMLElement>(null);
  const history = useResearchResource(feedbackHistoryKey(props.target), (research) =>
    research.reviewFeedbackHistory({ ...props.target, limit: 50 }),
  );

  const settle = (id: number, next: FeedbackStatus) => {
    if (!gate.isCurrent(id)) return;
    flushSync(() => setStatus(next));
    if (document.activeElement === document.body || document.activeElement === null) {
      panelRef.current?.focus();
    }
  };

  const prepare = async () => {
    if (!canPreview) return;
    const id = gate.begin();
    setStatus({ phase: "preparing" });
    const result = await prepareFeedback(calls, props.target);
    if (result.type === "ready") settle(id, { phase: "confirming", prepared: result.prepared });
    else if (result.type === "direction_mismatch") settle(id, { phase: "direction_mismatch" });
    else settle(id, { phase: "refused", failure: result.failure });
  };

  const send = async () => {
    if (status.phase !== "confirming" || !canDispatch) return;
    const prepared = status.prepared;
    const requestId = newRequestId();
    const id = gate.begin();
    setStatus({ phase: "dispatching", prepared, requestId });
    const result = await calls.reviewFeedbackDispatch(
      feedbackDispatchInput(prepared.preview, requestId),
    );
    settle(id, statusFromDispatch(prepared, requestId, result));
    void history.refresh();
  };

  const reconcile = async () => {
    if (status.phase !== "unknown") return;
    const { prepared, requestId } = status;
    const id = gate.begin();
    const result = await history.refresh();
    if (!result.ok) return;
    const record = findRequest(result.value, requestId);
    if (record === null) settle(id, { phase: "unknown", prepared, requestId, record: null });
    else settle(id, statusFromRecord(prepared, requestId, record));
  };

  const shown =
    status.phase === "confirming" || status.phase === "dispatching" ? status.prepared : null;

  return (
    <section
      ref={panelRef}
      tabIndex={-1}
      aria-label={text.feedbackTitle}
      data-feedback-phase={status.phase}
      className="flex flex-col gap-2 border-t border-border/70 pt-4 outline-none"
    >
      <div className="flex items-center gap-2">
        <h4 className="flex-1 text-section font-semibold text-foreground">{text.feedbackTitle}</h4>
        {status.phase === "idle" ||
        status.phase === "refused" ||
        status.phase === "direction_mismatch" ? (
          <Button
            size="xs"
            variant="outline"
            aria-disabled={!canPreview}
            onClick={() => void prepare()}
          >
            {text.feedbackPrepare}
          </Button>
        ) : null}
      </div>
      {status.phase === "preparing" ? (
        <LoadingText className="text-sm">{text.loading}</LoadingText>
      ) : null}
      {status.phase === "direction_mismatch" ? (
        <p role="alert" className="text-reading text-foreground">
          {text.feedbackDirectionChanged}
        </p>
      ) : null}
      {status.phase === "refused" ? <ResearchFailureNotice failure={status.failure} /> : null}
      {shown !== null ? (
        <div className="flex flex-col gap-1.5">
          <p className="text-reading text-muted-foreground">
            {text.feedbackVerbatim}
            {shown.direction !== null ? ` ${text.feedbackWithDirection}` : ""}
          </p>
          <pre
            data-testid="feedback-verbatim"
            className="max-h-72 overflow-auto whitespace-pre-wrap break-words border-t border-border/70 pt-4 font-mono text-2xs leading-relaxed"
          >
            {shown.sendText}
          </pre>
          <section className="text-2xs text-muted-foreground">
            <h3 className="select-none font-medium">
              R{shown.preview.round} · {text.versionLabel(shown.preview.version)}
            </h3>
            <div className="mt-1 space-y-0.5 break-all font-mono">
              {shown.direction !== null ? (
                <p>
                  {text.directionTitle}:{" "}
                  {text.payloadMeta(
                    shown.direction.payload.byteLength,
                    shown.direction.payload.sha256,
                  )}
                </p>
              ) : null}
              <p>{text.payloadMeta(shown.preview.byteLength, shown.preview.sha256)}</p>
            </div>
          </section>
          <div className="flex justify-end gap-1.5">
            <Button size="xs" variant="ghost" onClick={() => setStatus({ phase: "idle" })}>
              {text.cancel}
            </Button>
            <Button
              size="xs"
              data-testid="feedback-send"
              aria-disabled={!canDispatch || status.phase === "dispatching"}
              onClick={() => void send()}
            >
              <SendIcon />
              {text.feedbackSend}
            </Button>
          </div>
        </div>
      ) : null}
      {status.phase === "dispatched" ? (
        <p role="status" className="text-reading text-foreground">
          {text.feedbackDispatched}
        </p>
      ) : null}
      {status.phase === "unknown" ? (
        <div role="status" className="flex flex-col gap-1.5" data-request-id={status.requestId}>
          <p className="text-reading text-foreground">{text.feedbackUnknown}</p>
          <div>
            <Button size="xs" variant="outline" onClick={() => void reconcile()}>
              {text.feedbackCheck}
            </Button>
          </div>
        </div>
      ) : null}
      {status.phase === "not_submitted" ? (
        <div role="status" className="flex flex-col gap-1.5">
          <p className="text-reading text-foreground">{text.feedbackNotSubmitted}</p>
          <div>
            <Button size="xs" variant="outline" onClick={() => setStatus({ phase: "idle" })}>
              {text.feedbackRetry}
            </Button>
          </div>
        </div>
      ) : null}
      <FeedbackHistory target={props.target} />
    </section>
  );
}
