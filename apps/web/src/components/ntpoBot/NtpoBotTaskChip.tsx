import type {
  NtpoBotCardTarget,
  NtpoBotCardTone,
  NtpoBotTaskCard,
} from "@ntpo/client-runtime/ntpoBot";
import { scopeThreadRef } from "@ntpo/client-runtime/environment";
import { ChannelTaskId, type EnvironmentId } from "@ntpo/contracts";
import { Link } from "@tanstack/react-router";
import { useContext } from "react";
import {
  ArrowUpRightIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDotIcon,
  CircleIcon,
  MessageCircleQuestionIcon,
} from "~/components/solar";

import { usePrimarySettings } from "~/hooks/useSettings";
import { formatShortTimestamp } from "~/timestampFormat";
import { cn } from "~/lib/utils";
import { useEnvironmentShellsBootstrapped, useThreadShell } from "~/state/entities";
import { useConnectedEnvironmentIds } from "~/state/environments";

import { Button } from "../ui/button";
import { NtpoBotLinkedText } from "./NtpoBotLinkedText";
import { NtpoBotTaskRetry } from "./NtpoBotTaskRetry";
import { NtpoBotTaskTargetHidden } from "./ntpoBotTaskTargetContext";

const TONE_ICON = {
  neutral: CircleIcon,
  active: CircleDotIcon,
  attention: MessageCircleQuestionIcon,
  success: CircleCheckIcon,
  danger: CircleAlertIcon,
} satisfies Record<NtpoBotCardTone, unknown>;

const TONE_TEXT = {
  neutral: "text-muted-foreground",
  active: "text-info-foreground",
  attention: "text-warning-foreground",
  success: "text-success-foreground",
  danger: "text-destructive-foreground",
} satisfies Record<NtpoBotCardTone, string>;

/** One piece of work ntpo bot started, as a bordered row. Its details live in the worker's thread. */
export function NtpoBotTaskChip({
  card,
  retryEnvironmentId = null,
}: {
  readonly card: NtpoBotTaskCard;
  /** Where this failed or stopped work can run again; null hides Retry. */
  readonly retryEnvironmentId?: EnvironmentId | null;
}) {
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const Icon = TONE_ICON[card.tone];
  return (
    <div className="w-full max-w-[34rem] min-w-0 rounded-2xl border border-border bg-card text-card-foreground">
      <div className="overflow-hidden rounded-2xl">
        <div className="flex items-center gap-1.5 px-3 pt-2.5 text-xs leading-4 font-medium">
          <Icon className={cn("size-3.5 shrink-0", TONE_TEXT[card.tone])} />
          <span className="truncate">{card.statusLabel}</span>
          {card.attemptLabel ? (
            <span className="shrink-0 text-muted-foreground">· {card.attemptLabel}</span>
          ) : null}
          {card.attentionLabel ? (
            <span className="ml-auto shrink-0 text-warning-foreground">{card.attentionLabel}</span>
          ) : null}
        </div>
        <div className="space-y-1.5 px-3 pt-1.5 pb-2">
          <div className="ntpo-task-title font-semibold break-words">{card.title}</div>
          {card.summary ? (
            <NtpoBotTaskSummary
              key={card.summary}
              summary={card.summary}
              environmentId={card.target.kind === "thread" ? card.target.environmentId : null}
            />
          ) : null}
          {card.sourceLabel ? (
            <div className="truncate text-xs text-muted-foreground">{card.sourceLabel}</div>
          ) : null}
          {card.continuationLabel ? (
            <div className="truncate text-xs text-muted-foreground">{card.continuationLabel}</div>
          ) : null}
          {card.pullRequests.length > 0 ? (
            <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-xs">
              {card.pullRequests.map((pullRequest) => (
                <a
                  key={pullRequest.key}
                  href={pullRequest.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-info-foreground hover:underline"
                >
                  {pullRequest.label}
                </a>
              ))}
            </div>
          ) : null}
          {card.evidenceLabels && card.evidenceLabels.length > 0 ? (
            <ul aria-label="Verification" className="space-y-0.5 text-xs break-words">
              {card.evidenceLabels.map((label) => (
                <li key={label} className="text-muted-foreground">
                  {label}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-1 border-t border-border px-3 py-1 text-xs text-muted-foreground">
          <time dateTime={card.updatedAt} className="shrink-0">
            Updated {formatShortTimestamp(card.updatedAt, timestampFormat)}
          </time>
          <div className="flex items-start gap-1">
            {card.retryable && retryEnvironmentId !== null ? (
              <NtpoBotTaskRetry
                environmentId={retryEnvironmentId}
                taskId={ChannelTaskId.make(card.key)}
              />
            ) : null}
            <NtpoBotTaskTarget target={card.target} />
          </div>
        </div>
      </div>
    </div>
  );
}

function NtpoBotTaskSummary({
  summary,
  environmentId,
}: {
  readonly summary: string;
  readonly environmentId: EnvironmentId | null;
}) {
  return (
    <div className="ntpo-task-summary break-words whitespace-pre-wrap text-muted-foreground">
      <NtpoBotLinkedText text={summary} environmentId={environmentId} />
    </div>
  );
}
function NtpoBotTaskTarget({ target }: { readonly target: NtpoBotCardTarget }) {
  if (useContext(NtpoBotTaskTargetHidden)) return null;
  if (target.kind === "none") return <DisabledTarget label={target.label} />;
  return <NtpoBotThreadTarget target={target} />;
}

function NtpoBotThreadTarget({
  target,
}: {
  readonly target: Extract<NtpoBotCardTarget, { kind: "thread" }>;
}) {
  const threadRef = scopeThreadRef(target.environmentId, target.threadId);
  const shell = useThreadShell(threadRef);
  const bootstrapped = useEnvironmentShellsBootstrapped(target.environmentId);
  const connected = useConnectedEnvironmentIds().includes(target.environmentId);
  if (!connected) {
    // Remote work names its machine, so point at where that machine is connected.
    if (target.host === undefined) return <DisabledTarget label="Can't reach the work computer" />;
    return (
      <Button size="xs" variant="ghost" render={<Link to="/settings/connections" />}>
        Connect {target.host} in Settings
        <ArrowUpRightIcon />
      </Button>
    );
  }
  if (bootstrapped && (shell === null || shell.deletedAt != null)) {
    return <DisabledTarget label="Work history not found" />;
  }
  if (!bootstrapped) return <DisabledTarget label="Loading work history…" />;
  return (
    <Button
      size="xs"
      variant="ghost"
      render={
        <Link
          to="/$environmentId/$threadId"
          params={{ environmentId: target.environmentId, threadId: target.threadId }}
        />
      }
    >
      Open thread
      <ChevronRightIcon />
    </Button>
  );
}

function DisabledTarget({ label }: { readonly label: string }) {
  return (
    <Button size="xs" variant="ghost" disabled>
      {label}
    </Button>
  );
}
