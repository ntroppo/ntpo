import { useState, type ReactNode } from "react";

import { cn } from "~/lib/utils";
import { observeVisibleAnimation } from "~/lib/visibleAnimation";
import type { WorkLogEntry } from "../../session-logic";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleStopIcon,
} from "../solar";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import {
  summarizeWorkSteps,
  type FriendlyWorkStep,
  type FriendlyWorkStepStatus,
  type FriendlyWorkSummary,
} from "./friendlyWorkSummary";

const STATUS_PRESENTATION = {
  done: { Icon: CircleCheckIcon, className: "text-icon-muted", ko: "완료", en: "Done" },
  error: { Icon: CircleAlertIcon, className: "text-destructive", ko: "오류", en: "Error" },
  running: { Icon: CircleDashedIcon, className: "text-icon-muted", ko: "진행 중", en: "Running" },
  stopped: { Icon: CircleStopIcon, className: "text-icon-muted", ko: "중단", en: "Stopped" },
} as const satisfies Record<FriendlyWorkStepStatus, unknown>;

export function FriendlyWorkTimeline({
  entries,
  active,
  ko,
  rawContent,
  defaultExpanded = false,
  className,
  onToggle,
}: {
  entries: ReadonlyArray<WorkLogEntry>;
  active: boolean;
  ko: boolean;
  rawContent?: ReactNode;
  defaultExpanded?: boolean;
  className?: string;
  /** Runs before the height changes, so a virtualized list can hold its scroll position. */
  onToggle?: () => void;
}) {
  if (entries.length === 0 && !active) return null;
  const summary = summarizeWorkSteps(entries, ko);
  return (
    <div className={cn("min-w-0 text-work-log", className)}>
      {active ? (
        <LiveStatus summary={summary} ko={ko} />
      ) : (
        <CompletedSummary
          summary={summary}
          ko={ko}
          rawContent={rawContent}
          defaultExpanded={defaultExpanded}
          onToggle={onToggle}
        />
      )}
    </div>
  );
}

function LiveStatus({ summary, ko }: { summary: FriendlyWorkSummary; ko: boolean }) {
  const count = summary.steps.length;
  return (
    <div className="flex min-h-6 min-w-0 items-center px-0.5 text-secondary-label">
      <span aria-hidden className="flex w-6 shrink-0 justify-center">
        <span
          ref={observeVisibleAnimation}
          data-friendly-work-pulse
          className="size-1.5 rounded-full bg-info motion-safe:visible-animate-status-pulse"
        />
      </span>
      <span role="status" className="min-w-0 truncate">
        {summary.activeHeadline}
      </span>
      {count > 0 ? (
        <>
          <span aria-hidden className="mx-1.5 shrink-0 text-muted-foreground">
            ·
          </span>
          <span className="shrink-0 text-muted-foreground tabular-nums">
            {ko ? `${count}단계` : `Step ${count}`}
          </span>
        </>
      ) : null}
    </div>
  );
}

function CompletedSummary({
  summary,
  ko,
  rawContent,
  defaultExpanded,
  onToggle,
}: {
  summary: FriendlyWorkSummary;
  ko: boolean;
  rawContent: ReactNode;
  defaultExpanded: boolean;
  onToggle: (() => void) | undefined;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [rawShown, setRawShown] = useState(false);
  const { errorCount } = summary;
  const Chevron = expanded ? ChevronDownIcon : ChevronRightIcon;
  const hasRawContent = rawContent !== undefined && rawContent !== null && rawContent !== false;
  return (
    <Collapsible
      open={expanded}
      onOpenChange={(open) => {
        onToggle?.();
        setExpanded(open);
      }}
    >
      <CollapsibleTrigger className="flex min-h-6 max-w-full min-w-0 items-center gap-1.5 rounded-md px-1 text-left text-secondary-label transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70">
        <span className="min-w-0 truncate tabular-nums">{summary.summaryLabel}</span>
        {errorCount > 0 ? (
          <Badge variant="error" size="sm">
            {ko ? `오류 ${errorCount}개` : `${errorCount} ${errorCount === 1 ? "error" : "errors"}`}
          </Badge>
        ) : null}
        <Chevron className="size-3.5 shrink-0" />
      </CollapsibleTrigger>
      <CollapsiblePanel animate={false}>
        <ol aria-label={ko ? "작업 단계" : "Work steps"} className="flex flex-col py-1">
          {summary.steps.map((step) => (
            <StepRow key={step.id} step={step} ko={ko} />
          ))}
        </ol>
        {hasRawContent ? (
          <div className="border-t border-border/60 py-1">
            <Button
              variant="ghost-muted"
              size="micro"
              aria-expanded={rawShown}
              onClick={() => {
                onToggle?.();
                setRawShown(!rawShown);
              }}
            >
              {rawShown ? (ko ? "원문 접기" : "Hide raw logs") : ko ? "원문 보기" : "Show raw logs"}
            </Button>
            {rawShown ? <div className="min-w-0 pt-1">{rawContent}</div> : null}
          </div>
        ) : null}
      </CollapsiblePanel>
    </Collapsible>
  );
}

function StepRow({ step, ko }: { step: FriendlyWorkStep; ko: boolean }) {
  const { Icon, className, ko: koreanStatus, en: englishStatus } = STATUS_PRESENTATION[step.status];
  return (
    <li className="flex min-h-6 min-w-0 items-center gap-2 px-1">
      <Icon className={cn("size-3.5 shrink-0", className)} />
      <span className="sr-only">{ko ? koreanStatus : englishStatus}</span>
      <span className="shrink-0 text-foreground">{step.label}</span>
      {step.target ? (
        <span className="min-w-0 truncate text-muted-foreground">{step.target}</span>
      ) : null}
      {step.durationLabel ? (
        <span className="ms-auto flex shrink-0 tabular-nums">
          <Badge variant="secondary" size="sm">
            {step.durationLabel}
          </Badge>
        </span>
      ) : null}
    </li>
  );
}
