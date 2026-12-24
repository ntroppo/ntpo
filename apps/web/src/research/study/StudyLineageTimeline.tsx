import type { ResearchStudyEntry, ResearchStudyRun, ResearchStudyState } from "@ntpo/contracts";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { useResearchText } from "../i18n";
import { changeLabel, formatNum, trendOf } from "./studyStats";

type TimelineNode =
  | {
      readonly kind: "run";
      readonly id: string;
      readonly timestamp: number;
      readonly run: ResearchStudyRun;
    }
  | {
      readonly kind: "entry";
      readonly id: string;
      readonly timestamp: number;
      readonly entry: ResearchStudyEntry;
    };

const entryLabel = (kind: ResearchStudyEntry["kind"], ko: boolean): string => {
  const map: Partial<Record<ResearchStudyEntry["kind"], readonly [string, string]>> = {
    question: ["질문", "Question"],
    branch: ["분기", "Branch"],
    observation: ["관찰", "Observation"],
    keep: ["채택", "Keep"],
    revise: ["수정", "Revise"],
    defer: ["보류", "Defer"],
    finish: ["마무리", "Finish"],
    note: ["메모", "Note"],
    checkpoint: ["체크포인트", "Checkpoint"],
  };
  return map[kind]?.[ko ? 0 : 1] ?? kind;
};

export function StudyLineageTimeline({
  state,
  ko,
  onSelectRun,
}: {
  readonly state: ResearchStudyState;
  readonly ko: boolean;
  readonly onSelectRun?: ((run: ResearchStudyRun) => void) | undefined;
}) {
  const text = useResearchText();
  const lowerIsBetter =
    state.study?.metricDirection === "lower_is_better"
      ? true
      : state.study?.metricDirection === "higher_is_better"
        ? false
        : undefined;
  const unit = state.study?.metricUnit ?? "";

  const entries = (state.journal ?? []).filter((e) =>
    ["branch", "keep", "revise", "defer", "finish", "checkpoint"].includes(e.kind),
  );
  const related = state.relatedStudyIds ?? [];
  const runsById = new Map(state.runs.map((run) => [run.runId, run]));
  const nodes: TimelineNode[] = [
    ...state.runs.map((run) => ({
      kind: "run" as const,
      id: `run-${run.runId}`,
      timestamp: run.startedAt,
      run,
    })),
    ...entries.map((entry) => ({
      kind: "entry" as const,
      id: `entry-${entry.entryId}`,
      timestamp: entry.createdAt,
      entry,
    })),
  ].toSorted((a, b) => a.timestamp - b.timestamp);

  if (nodes.length === 0 && related.length === 0) return null;

  return (
    <section
      aria-label={ko ? "가설 계보 타임라인" : "Hypothesis lineage timeline"}
      data-lineage-timeline
      className="my-4 min-w-0 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-section font-semibold">
          {ko ? "가설 계보 · 진행 흐름" : "Hypothesis lineage"}
        </h4>
        {related.length > 0 && (
          <Badge variant="secondary">
            {ko
              ? `연결된 연구 ${related.length}개`
              : `${related.length} linked ${related.length === 1 ? "study" : "studies"}`}
          </Badge>
        )}
      </div>

      <ol className="relative ml-2.5 space-y-3 border-l-2 border-border pl-5 tabular-nums">
        {nodes.map((node) => {
          if (node.kind === "run") {
            const { run } = node;
            const { baselineValue, conditionValue } = run;
            // Failed or missing checks make the pair incomparable, as in the report.
            const hasPair =
              run.status === "completed" &&
              baselineValue != null &&
              conditionValue != null &&
              (run.checks ?? []).every((check) => check.status === "passed");
            const trend = hasPair
              ? trendOf(baselineValue, conditionValue, lowerIsBetter)
              : "neutral";
            const delta = hasPair
              ? changeLabel(baselineValue, conditionValue, run.unit ?? unit, ko)
              : null;
            const dotClass =
              run.status === "failed" || trend === "worse"
                ? "bg-destructive"
                : trend === "better"
                  ? "bg-success"
                  : run.status === "completed"
                    ? "bg-info"
                    : "bg-warning";
            return (
              <li key={node.id} data-lineage-node="run" className="relative min-w-0">
                <span
                  aria-hidden
                  className={`absolute -left-[25px] top-1.5 size-2.5 rounded-full ring-2 ring-background ${dotClass}`}
                />
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/70 bg-muted/20 px-3 py-2 text-sm">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold">{run.conditionLabel}</span>
                      <Badge variant="outline">{text.studyRunStatus[run.status]}</Badge>
                    </div>
                    <p className="text-meta text-muted-foreground">
                      {run.baselineValue != null ? formatNum(run.baselineValue) : "-"}
                      {" → "}
                      <span className="font-medium text-foreground">
                        {run.conditionValue != null ? formatNum(run.conditionValue) : "-"}
                      </span>
                      {unit ? ` ${run.unit ?? unit}` : ""}
                      {delta ? ` · Δ ${delta}` : ""}
                    </p>
                  </div>
                  {onSelectRun && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => onSelectRun(run)}
                    >
                      {ko ? "보기" : "Inspect"}
                    </Button>
                  )}
                </div>
              </li>
            );
          }

          const { entry } = node;
          const isBranch = entry.kind === "branch";
          const linkedRun = entry.runId ? runsById.get(entry.runId) : undefined;
          return (
            <li key={node.id} data-lineage-node={entry.kind} className="relative min-w-0">
              <span
                aria-hidden
                className={`absolute -left-[25px] top-2 size-2.5 rotate-45 ring-2 ring-background ${isBranch ? "bg-primary" : "bg-muted-foreground"}`}
              />
              <div className="min-w-0 space-y-0.5 py-0.5 text-sm">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant={isBranch ? "info" : "secondary"}>
                    {entryLabel(entry.kind, ko)}
                  </Badge>
                  {linkedRun && <Badge variant="outline">{linkedRun.conditionLabel}</Badge>}
                  <span className="wrap-anywhere text-foreground">{entry.text}</span>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
