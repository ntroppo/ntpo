import { useGT } from "gt-react";
import {
  FULL_ACCESS_OVERRIDE_QUESTION,
  fullAccessOverrideExplanation,
} from "@ntpo/client-runtime/state/thread-requests";
import type { ScopedThreadRef } from "@ntpo/contracts";
import { memo } from "react";
import { NativeApprovalGate } from "../../research/gate/NativeApprovalGate";
import { type PendingApproval } from "../../session-logic";
import { InlineButton } from "../ui/button";
import { Badge } from "../ui/badge";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { composerFloatingLayerProps } from "./composerEventScope";
import { cn } from "~/lib/utils";

interface ComposerPendingApprovalPanelProps {
  approval: PendingApproval;
  pendingCount: number;
  className?: string;
  threadRef: ScopedThreadRef;
}

export const ComposerPendingApprovalPanel = memo(function ComposerPendingApprovalPanel({
  approval,
  pendingCount,
  className,
  threadRef,
}: ComposerPendingApprovalPanelProps) {
  const gt = useGT();
  // ACP also sends ntpo’s generic file-change summary as the approval prompt.
  const detail =
    approval.requestKind === "file-change" && approval.detail === "Changed files"
      ? gt("Changed files")
      : approval.detail;
  const Detail = approval.requestKind === "mcp-elicitation" ? "span" : "code";
  const fallbackLabel =
    approval.requestKind === "mcp-elicitation"
      ? gt("App access approval")
      : approval.requestKind === "command"
        ? gt("Command approval")
        : approval.requestKind === "file-read"
          ? gt("File read approval")
          : approval.requestKind === "permission"
            ? gt("App permission approval")
            : gt("File change approval");
  const detailAriaLabel =
    approval.requestKind === "mcp-elicitation"
      ? gt("App access request")
      : approval.requestKind === "command"
        ? gt("Command")
        : approval.requestKind === "file-read"
          ? gt("File to read")
          : approval.requestKind === "permission"
            ? gt("Permission request")
            : gt("File change");

  return (
    <span
      aria-label={fallbackLabel}
      className={cn("flex min-w-0 flex-1 flex-col items-start gap-2", className)}
      role="group"
    >
      <span className="flex w-full min-w-0 items-center gap-2">
        <span className="min-w-0 truncate text-sm font-medium text-foreground">
          {fallbackLabel}
        </span>
        {pendingCount > 1 ? (
          <span className="ml-auto shrink-0 text-2xs text-muted-foreground tabular-nums">
            1/{pendingCount}
          </span>
        ) : null}
      </span>
      <span className="flex w-full min-w-0 flex-wrap items-center gap-2 text-2xs text-muted-foreground">
        <Badge variant="warning">
          <span aria-hidden className="size-1.5 rounded-full bg-current" />
          {gt("Waiting on you")}
        </Badge>
        {approval.appName ? <span className="min-w-0 truncate">{approval.appName}</span> : null}
        {approval.fullAccessOverride ? (
          <Popover>
            <PopoverTrigger openOnHover render={<InlineButton tone="muted" />}>
              {gt(FULL_ACCESS_OVERRIDE_QUESTION)}
            </PopoverTrigger>
            <PopoverPopup
              {...composerFloatingLayerProps}
              aria-label={gt(FULL_ACCESS_OVERRIDE_QUESTION)}
              tooltipStyle
              side="top"
              className="max-w-[min(22rem,calc(100vw-2rem))] whitespace-normal"
            >
              {gt(fullAccessOverrideExplanation(approval.fullAccessOverride))}
            </PopoverPopup>
          </Popover>
        ) : null}
      </span>
      <Detail
        aria-label={detailAriaLabel}
        className={cn(
          "block w-full min-w-0 overflow-auto rounded-lg border border-border/60 bg-background/40 px-2.5 py-2 text-xs text-foreground [scrollbar-width:thin] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70 [&::-webkit-scrollbar]:h-1.5",
          approval.requestKind === "mcp-elicitation"
            ? "max-h-20 whitespace-pre-wrap font-sans wrap-break-word"
            : "max-h-40 whitespace-pre-wrap font-mono wrap-anywhere",
        )}
        data-approval-detail="complete"
        tabIndex={0}
      >
        {approval.responseCapability === "not_resumable"
          ? gt("Provider process is gone. Interrupt or restart the run to respond.")
          : detail || fallbackLabel}
      </Detail>
      {approval.reason ? (
        <span className="w-full min-w-0 text-2xs text-muted-foreground wrap-break-word">
          {approval.reason}
        </span>
      ) : null}
      <span className="block w-full min-w-0">
        <NativeApprovalGate
          environmentId={threadRef.environmentId}
          threadId={threadRef.threadId}
          requestId={approval.requestId}
        />
      </span>
    </span>
  );
});
