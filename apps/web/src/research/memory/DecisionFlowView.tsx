import { ServerIcon } from "~/components/solar";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import {
  buildExperimentLogTimeline,
  type ExperimentLogNode,
  experimentDateText,
  experimentLogSummaryText,
  experimentLogTimelineLabel,
  experimentVerdictLabel,
  describeExperimentOutcome,
  summarizeExperimentLog,
} from "./experimentLogTimeline";
import {
  type ExperimentMemoryEntry,
  formatExperimentMemoryPromptBlock,
} from "./experimentMemoryModel";

const TONES = {
  success: {
    dot: "bg-info",
    pill: "bg-info/12 text-info-foreground",
    outcome: "text-info-foreground",
  },
  failure: {
    dot: "bg-destructive",
    pill: "bg-destructive/12 text-destructive-foreground",
    outcome: "text-destructive-foreground",
  },
  hold: { dot: "bg-muted-foreground", pill: "bg-muted text-muted-foreground", outcome: "" },
} as const;

function DecisionStep({
  node,
  ko,
  onUse,
}: {
  readonly node: ExperimentLogNode;
  readonly ko: boolean;
  readonly onUse?: (() => void) | undefined;
}) {
  const tone = TONES[node.verdict];
  const date = experimentDateText(node.createdAt, ko);
  const useLabel = ko ? "채팅에 넣기" : "Use in chat";
  const segments = [
    { label: ko ? "결정" : "Decision", text: node.decision, tone: "" },
    { label: ko ? "실행" : "Action", text: node.action, tone: "" },
    { label: ko ? "결과" : "Outcome", text: node.outcome, tone: tone.outcome },
  ].filter((segment) => segment.text !== null);

  return (
    <li className="group/step flex min-w-0 gap-3">
      <div aria-hidden className="flex w-2 shrink-0 flex-col items-center gap-1 pt-2">
        <span className={cn("size-2 shrink-0 rounded-full", tone.dot)} />
        <span className="flex-1 border-s border-border/70 group-last/step:hidden" />
      </div>
      <div className="min-w-0 flex-1 space-y-1.5 pb-5 group-last/step:pb-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-meta text-muted-foreground tabular-nums">#{node.step}</span>
          <h5 className="min-w-0 text-base font-medium wrap-anywhere">{node.title}</h5>
          <span className={cn("rounded-sm px-1.5 text-xs font-medium", tone.pill)}>
            {experimentVerdictLabel(node.verdict, ko)}
          </span>
          {node.doNotRetry ? (
            <span className="text-meta font-medium text-destructive-foreground">
              {ko ? "재시도 금지" : "Do not retry"}
            </span>
          ) : null}
          {node.serverLabel ? (
            <Badge variant="outline">
              <ServerIcon aria-hidden />
              {node.serverLabel}
            </Badge>
          ) : null}
          {date ? (
            <time dateTime={node.createdAt} className="text-meta text-muted-foreground">
              {date}
            </time>
          ) : null}
        </div>
        <dl className="flex flex-wrap gap-x-2 gap-y-1 text-sm">
          {segments.map((segment, index) => (
            <div key={segment.label} className="flex min-w-0 gap-2">
              <dt className="shrink-0 text-muted-foreground">
                {index > 0 ? <span aria-hidden>→ </span> : null}
                {segment.label}
              </dt>
              <dd className={cn("min-w-0 wrap-anywhere", segment.tone)}>{segment.text}</dd>
            </div>
          ))}
        </dl>
        {/* With both recorded, the row above already reads as action → outcome. */}
        {node.action && !node.outcome ? (
          <p className="text-sm wrap-anywhere text-muted-foreground">
            {describeExperimentOutcome(node, ko)}
          </p>
        ) : null}
        {node.note ? (
          <p className="text-sm wrap-anywhere">
            <span className="me-2 text-muted-foreground">{ko ? "메모" : "Note"}</span>
            <span>{node.note}</span>
          </p>
        ) : null}
        {onUse ? (
          <div className="flex justify-end">
            <Button
              type="button"
              variant="ghost-muted"
              size="xs"
              aria-label={`${useLabel}: ${node.title}`}
              onClick={onUse}
            >
              {useLabel}
            </Button>
          </div>
        ) : null}
      </div>
    </li>
  );
}

export function DecisionFlowView({
  entries,
  allEntries,
  ko,
  onUseInChat,
}: {
  readonly entries: ReadonlyArray<ExperimentMemoryEntry>;
  readonly allEntries: ReadonlyArray<ExperimentMemoryEntry>;
  readonly ko: boolean;
  readonly onUseInChat?: ((prompt: string) => void) | undefined;
}) {
  const timeline = buildExperimentLogTimeline(entries, allEntries);
  return (
    <div className="min-w-0 space-y-3">
      <p className="text-meta text-muted-foreground tabular-nums">
        {experimentLogSummaryText(summarizeExperimentLog(timeline), ko)}
      </p>
      <ol aria-label={experimentLogTimelineLabel(ko)}>
        {timeline.map((node) => (
          <DecisionStep
            key={node.id}
            node={node}
            ko={ko}
            onUse={
              onUseInChat &&
              (() =>
                onUseInChat(
                  formatExperimentMemoryPromptBlock(
                    entries.filter((entry) => entry.id === node.id),
                    ko,
                  ),
                ))
            }
          />
        ))}
      </ol>
    </div>
  );
}
