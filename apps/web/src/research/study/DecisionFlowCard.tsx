import type { ResearchStudyState } from "@ntpo/contracts";
import type { ReactNode } from "react";
import { CheckIcon, MinusIcon, XIcon } from "~/components/solar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { cn } from "~/lib/utils";
import { runMachine } from "../home/studyActivity";
import type { DecisionFlowNode, DecisionFlowTone } from "./decisionFlowModel";

const CARD_TONE: Record<DecisionFlowTone, string> = {
  neutral: "border-border bg-card",
  info: "border-info bg-card",
  success: "border-success/45 bg-[color-mix(in_srgb,var(--success)_8%,var(--card))]",
  warning: "border-warning/55 bg-[color-mix(in_srgb,var(--warning)_9%,var(--card))]",
  destructive: "border-destructive/50 bg-[color-mix(in_srgb,var(--destructive)_8%,var(--card))]",
};
const DOT_TONE: Record<DecisionFlowTone, string> = {
  neutral: "bg-muted-foreground",
  info: "bg-info",
  success: "bg-success",
  warning: "bg-warning",
  destructive: "bg-destructive",
};
const TEXT_TONE: Record<DecisionFlowTone, string> = {
  neutral: "text-muted-foreground",
  info: "text-info-foreground",
  success: "text-success-foreground",
  warning: "text-warning-foreground",
  destructive: "text-destructive-foreground",
};

export function FlowStatus({
  tone,
  children,
}: {
  readonly tone: DecisionFlowTone;
  readonly children: ReactNode;
}) {
  return (
    <p className={`flex items-baseline gap-1.5 text-detail ${TEXT_TONE[tone]}`}>
      <span
        aria-hidden
        className={cn("size-1.5 shrink-0 -translate-y-px rounded-full", DOT_TONE[tone])}
      />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </p>
  );
}

export type FlowMark = "passed" | "failed" | "unsure";
const MARK: Record<FlowMark, { readonly tone: string; readonly icon: typeof CheckIcon }> = {
  passed: { tone: "border-success text-success-foreground", icon: CheckIcon },
  failed: { tone: "border-destructive text-destructive-foreground", icon: XIcon },
  unsure: { tone: "border-warning text-warning-foreground", icon: MinusIcon },
};

export function minutesLabel(ms: number, ko: boolean): string {
  const seconds = Math.max(1, Math.round(ms / 1000));
  if (seconds < 60) return ko ? `${seconds}초` : `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return ko ? `${minutes}분` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (rest === 0) return ko ? `${hours}시간` : `${hours}h`;
  return ko ? `${hours}시간 ${rest}분` : `${hours}h ${rest}m`;
}

/** "12분 걸림" once finished, "6분째" while running, nothing during the first minute. */
export function elapsedLabel(
  startedAt: number,
  finishedAt: number | null | undefined,
  now: number,
  ko: boolean,
): string | null {
  if (finishedAt != null) {
    const spent = minutesLabel(finishedAt - startedAt, ko);
    return ko ? `${spent} 걸림` : `took ${spent}`;
  }
  if (now - startedAt < 60_000) return null;
  const spent = minutesLabel(now - startedAt, ko);
  return ko ? `${spent}째` : `for ${spent}`;
}

/** The card surface. Its title is the button, so a card can also hold controls of its own. */
export function FlowCard({
  node,
  title,
  mark,
  markLabel,
  machine,
  selected,
  inChain,
  onSelect,
  children,
}: {
  readonly node: DecisionFlowNode;
  readonly title: ReactNode;
  readonly mark?: FlowMark | null | undefined;
  readonly markLabel?: string | undefined;
  readonly machine?: string | undefined;
  readonly selected: boolean;
  readonly inChain: boolean;
  readonly onSelect: () => void;
  readonly children?: ReactNode;
}) {
  const Mark = mark ? MARK[mark] : null;
  return (
    <div
      data-flow-key={node.id}
      data-flow-tone={node.tone}
      className={cn(
        "relative flex w-full min-w-0 flex-col gap-1 rounded-lg border px-3 py-2.5 has-[>button:hover]:border-muted-foreground/60",
        CARD_TONE[node.tone],
        selected && "border-info ring-1 ring-info ring-inset",
        !inChain && "opacity-50",
      )}
    >
      {machine && (
        <span className="absolute right-3 bottom-full max-w-[70%] truncate rounded-t-sm bg-muted px-1.5 text-meta text-foreground">
          {machine}
        </span>
      )}
      <button
        type="button"
        data-flow-node={node.kind}
        {...(node.kind === "run" && node.run ? { "data-flow-run-id": node.run.runId } : {})}
        aria-pressed={selected}
        onClick={onSelect}
        className="cursor-pointer text-left outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
      >
        {title}
      </button>
      {children}
      {Mark && (
        <Tooltip>
          <TooltipTrigger
            render={
              <span
                role="img"
                aria-label={markLabel}
                className={cn(
                  "absolute top-1/2 -right-2.5 grid size-5 -translate-y-1/2 place-items-center rounded-full border bg-card",
                  Mark.tone,
                )}
              />
            }
          >
            <Mark.icon aria-hidden className="size-3" />
          </TooltipTrigger>
          <TooltipPopup>{markLabel}</TooltipPopup>
        </Tooltip>
      )}
    </div>
  );
}

const heading = "line-clamp-2 text-sm leading-5 font-semibold text-foreground wrap-anywhere";
const caption = "text-meta text-muted-foreground";

function SampleBar({
  done,
  total,
  ko,
}: {
  readonly done: number;
  readonly total: number;
  readonly ko: boolean;
}) {
  const label = ko ? `표본 ${done}/${total}` : `Sample ${done}/${total}`;
  return (
    <div className="space-y-1 pt-0.5">
      <div
        role="progressbar"
        aria-label={ko ? "표본 진행" : "Sample progress"}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        aria-valuetext={label}
        className="flex gap-0.5"
      >
        {Array.from({ length: total }, (_, index) => (
          <span
            key={index}
            className={cn("h-1 flex-1 rounded-xs", index < done ? "bg-info" : "bg-input")}
          />
        ))}
      </div>
      <p className="text-detail text-foreground">{label}</p>
    </div>
  );
}

function checkMark(node: DecisionFlowNode, ko: boolean) {
  const checks = node.run?.checks ?? [];
  if (node.run?.status !== "completed" || checks.length === 0) return null;
  const passed = checks.filter((check) => check.status === "passed").length;
  return {
    mark: checks.some((check) => check.status === "failed")
      ? ("failed" as const)
      : passed === checks.length
        ? ("passed" as const)
        : ("unsure" as const),
    label: ko
      ? `자동 검사 ${passed}/${checks.length} 통과`
      : `Checks ${passed}/${checks.length} passed`,
  };
}

export function DecisionFlowCard({
  node,
  state,
  now,
  ko,
  selected,
  inChain,
  onSelect,
}: {
  readonly node: DecisionFlowNode;
  readonly state: ResearchStudyState;
  readonly now: number;
  readonly ko: boolean;
  readonly selected: boolean;
  readonly inChain: boolean;
  readonly onSelect: () => void;
}) {
  const shared = { node, selected, inChain, onSelect };
  if (node.kind === "run" && node.run) {
    const { run } = node;
    const check = checkMark(node, ko);
    const running = run.status === "running";
    const progress = running ? run.liveProgress : undefined;
    const elapsed =
      running || run.finishedAt != null
        ? elapsedLabel(run.startedAt, run.finishedAt, now, ko)
        : null;
    return (
      <FlowCard
        {...shared}
        title={<span className={heading}>{`${node.badge} · ${node.title}`}</span>}
        mark={check?.mark}
        markLabel={check?.label}
        machine={runMachine(state, run)}
      >
        {elapsed && <p className={caption}>{elapsed}</p>}
        {progress && progress.totalSamples > 1 && (
          <SampleBar done={progress.completedSamples} total={progress.totalSamples} ko={ko} />
        )}
        {node.measured && (
          <p className="text-detail text-foreground tabular-nums">{node.measured}</p>
        )}
        <FlowStatus tone={node.tone}>{node.subtitle}</FlowStatus>
      </FlowCard>
    );
  }
  const undecided = node.kind === "question" && node.tone === "warning";
  return (
    <FlowCard
      {...shared}
      title={
        <>
          <span className={`block ${caption}`}>{node.badge}</span>
          <span className={heading}>{node.title}</span>
        </>
      }
    >
      {undecided ? (
        <FlowStatus tone="warning">
          {ko ? `내 차례 · ${node.subtitle}` : `Your turn · ${node.subtitle}`}
        </FlowStatus>
      ) : (
        node.subtitle && <p className={`line-clamp-2 wrap-anywhere ${caption}`}>{node.subtitle}</p>
      )}
    </FlowCard>
  );
}
