import type {
  EnvironmentId,
  ProjectId,
  ResearchApprovalChoice,
  ResearchGateCheck,
  RuntimeRequestId,
  ThreadId,
} from "@ntpo/contracts";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { ShieldAlertIcon, ShieldCheckIcon, ShieldQuestionIcon } from "~/components/solar";
import { Button } from "~/components/ui/button";
import { Kbd } from "~/components/ui/kbd";
import { Textarea } from "~/components/ui/textarea";
import { cn } from "~/lib/utils";

import { compassKey } from "../compass/ResearchCompass";
import { useResearch, useResearchAction, useResearchCan, useResearchResource } from "../context";
import type { ResearchFailure } from "../client";
import { useResearchText } from "../i18n";
import { ResearchFailureNotice } from "../ui";
import { holdAllowBlock } from "./allowBlocks";
import {
  allowBlocked,
  approvalChoiceForKey,
  gateVerdictHint,
  gateVerdictKind,
  gateVerdictLabel,
  type GateVerdictKind,
  OVERRIDE_REASON_MAX,
  overrideStep,
  validateOverrideReason,
} from "./approvalGate";

export function gateKey(approval: {
  readonly projectId: ProjectId;
  readonly threadId: ThreadId;
  readonly requestId: RuntimeRequestId;
}) {
  return `gate:${approval.projectId}:${approval.threadId}:${approval.requestId}`;
}

function GateHeader(props: { readonly kind: GateVerdictKind; readonly label: string }) {
  const text = useResearchText();
  const Icon =
    props.kind === "aligned"
      ? ShieldCheckIcon
      : props.kind === "conflict"
        ? ShieldAlertIcon
        : ShieldQuestionIcon;
  return (
    <div className="flex items-center gap-2">
      <Icon className="size-4 shrink-0" aria-hidden />
      <span className="text-sm font-semibold text-foreground">{text.gateTitle}</span>
      <span
        role="status"
        data-testid="gate-verdict"
        className={cn(
          "inline-flex h-5 items-center rounded-sm border px-1.5 text-2xs font-semibold",
          props.kind === "conflict"
            ? "border-foreground bg-foreground text-background"
            : "border-border",
        )}
      >
        {props.label}
      </span>
    </div>
  );
}

export function ApprovalGatePending(props: {
  readonly failure: ResearchFailure | null;
  readonly onRetry: () => void;
}) {
  const text = useResearchText();
  return (
    <section
      aria-label={text.gateTitle}
      data-verdict="pending"
      className="flex flex-col gap-2 border-t border-border/70 pt-4"
    >
      <GateHeader
        kind="unchecked"
        label={props.failure === null ? text.loading : gateVerdictLabel(text, "unchecked")}
      />
      <p className="text-2xs text-muted-foreground">{text.nativeKeysHint}</p>
      <ResearchFailureNotice failure={props.failure} onRetry={props.onRetry} />
    </section>
  );
}

export function ApprovalGatePanel(props: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly threadId: ThreadId;
  readonly requestId: RuntimeRequestId;
  readonly onRespond?: (choice: ResearchApprovalChoice) => void;
  readonly responding?: boolean;
  readonly controls?: "full" | "status";
}) {
  const text = useResearchText();
  const { calls } = useResearch();
  const canRequest = useResearchCan("gateOverrideRequest");
  const canConfirm = useResearchCan("gateOverrideConfirm");
  const approval = {
    projectId: props.projectId,
    threadId: props.threadId,
    requestId: props.requestId,
  };
  const gate = useResearchResource(gateKey(approval), async (research) => {
    const result = await research.approvalGateGet(approval);
    return result.ok ? { ok: true as const, value: { check: result.value } } : result;
  });
  const compass = useResearchResource(compassKey(props.projectId), (research) =>
    research.compassGet({ projectId: props.projectId }),
  );
  const action = useResearchAction();
  const [reason, setReason] = useState("");
  const [reasonTouched, setReasonTouched] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const check: ResearchGateCheck | null = gate.value?.check ?? null;
  const loaded = gate.value !== null || gate.failure !== null;
  const verdictReady = gate.value !== null && gate.failure === null;
  const kind = gateVerdictKind(check);
  const blocked = allowBlocked(check);
  const step = overrideStep(check);
  const reasonCheck = validateOverrideReason(reason);
  const allowLocked = blocked || !verdictReady;
  const { environmentId, threadId, requestId } = props;
  useEffect(
    () => holdAllowBlock({ environmentId, threadId, requestId }, allowLocked),
    [environmentId, threadId, requestId, allowLocked],
  );
  const decisionLabel = (decisionId: string) =>
    compass.value?.lockedDecisions.find((decision) => decision.id === decisionId)?.choice.label ??
    decisionId;

  const applyCheck = (next: ResearchGateCheck) => {
    flushSync(() => gate.set({ check: next }));
    if (document.activeElement === document.body || document.activeElement === null)
      panelRef.current?.focus();
  };

  const requestOverride = async () => {
    if (check === null || !canRequest || action.pending) return;
    const result = await action.run(() =>
      calls.gateOverrideRequest({ checkId: check.id, approval }),
    );
    if (result?.ok) applyCheck(result.value);
    else if (result !== null) void gate.refresh();
  };

  const confirmOverride = async () => {
    setReasonTouched(true);
    if (check === null || check.confirmationId === null || !canConfirm || action.pending) return;
    if (!reasonCheck.ok) return;
    const confirmationId = check.confirmationId;
    const result = await action.run(() =>
      calls.gateOverrideConfirm({
        checkId: check.id,
        approval,
        confirmationId,
        reason: reasonCheck.reason,
      }),
    );
    if (result?.ok) applyCheck(result.value);
    else if (result !== null) void gate.refresh();
  };

  const respond = (choice: ResearchApprovalChoice) => {
    if (props.responding) return;
    if (choice === "allow" && allowLocked) return;
    props.onRespond?.(choice);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement)
      return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const choice = approvalChoiceForKey(event.key);
    if (choice === null) return;
    event.preventDefault();
    respond(choice);
  };

  return (
    <section
      ref={panelRef}
      tabIndex={-1}
      aria-label={text.gateTitle}
      data-verdict={verdictReady ? kind : "pending"}
      data-override={step}
      onKeyDown={onKeyDown}
      className={cn(
        "flex flex-col gap-2 border-t border-border/70 pt-4 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        kind === "conflict" && step !== "done" ? "border-foreground" : "border-border",
      )}
    >
      <GateHeader kind={kind} label={loaded ? gateVerdictLabel(text, kind) : text.loading} />
      {verdictReady ? (
        <p className="text-reading text-muted-foreground">{gateVerdictHint(text, kind)}</p>
      ) : null}
      <ResearchFailureNotice failure={gate.failure} onRetry={() => void gate.refresh()} />
      {check !== null && check.findings.length > 0 ? (
        <ul className="flex flex-col gap-1" aria-label={text.relatedDecision}>
          {check.findings.map((finding) => (
            <li
              key={`${finding.decisionId}:${finding.ruleIndex ?? "s"}:${finding.basis}:${finding.result}`}
              data-finding-result={finding.result}
              className="border-t border-border/70 pt-4 text-sm"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold">{gateVerdictLabel(text, finding.result)}</span>
                <span className="text-muted-foreground">{text.basis[finding.basis]}</span>
              </div>
              <p className="text-foreground">
                {text.relatedDecision}: {decisionLabel(finding.decisionId)}
              </p>
              {finding.detail ? (
                <p className="break-words text-muted-foreground">{finding.detail}</p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {step === "request" ? (
        <div className="flex flex-col gap-1.5">
          <p className="text-reading text-foreground">{text.allowLocked}</p>
          <div>
            <Button
              size="xs"
              variant="outline"
              aria-disabled={!canRequest || action.pending}
              onClick={() => void requestOverride()}
            >
              {text.overrideStart}
            </Button>
          </div>
        </div>
      ) : null}
      {step === "reason" ? (
        <div className="flex flex-col gap-1.5">
          <p className="text-reading text-foreground">{text.overrideReasonPrompt}</p>
          <Textarea
            size="sm"
            autoFocus
            aria-label={text.overrideReason}
            aria-invalid={reasonTouched && !reasonCheck.ok}
            maxLength={OVERRIDE_REASON_MAX + 200}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          {reasonTouched && !reasonCheck.ok ? (
            <p role="alert" className="text-reading text-foreground">
              {reasonCheck.problem === "empty"
                ? text.reasonEmpty
                : text.reasonTooLong(OVERRIDE_REASON_MAX)}
            </p>
          ) : null}
          <div>
            <Button
              type="button"
              size="xs"
              aria-disabled={!canConfirm || action.pending}
              onClick={() => void confirmOverride()}
            >
              {text.overrideConfirm}
            </Button>
          </div>
        </div>
      ) : null}
      {step === "done" ? (
        <p role="status" className="text-reading text-foreground">
          {text.overridden}
          {check?.override ? ` ${check.override.reason}` : ""}
        </p>
      ) : null}
      <ResearchFailureNotice failure={action.failure} />
      {props.controls === "status" && !allowLocked && (
        <p className="text-meta text-muted-ink">{text.nativeKeysHint}</p>
      )}
      <div hidden={props.controls === "status"} className="flex items-center justify-end gap-1.5">
        <Button
          size="xs"
          variant="outline"
          data-testid="gate-deny"
          aria-disabled={props.responding === true}
          onClick={() => respond("deny")}
        >
          <Kbd>2</Kbd>
          {text.deny}
        </Button>
        <Button
          size="xs"
          data-testid="gate-allow"
          aria-disabled={allowLocked || props.responding === true}
          onClick={() => respond("allow")}
        >
          <Kbd>1</Kbd>
          {text.allow}
        </Button>
      </div>
    </section>
  );
}
