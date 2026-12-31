import type { ResearchStudyRun, ResearchStudyState } from "@ntpo/contracts";
import { useRef, useState, type CSSProperties } from "react";
import { Switch } from "~/components/ui/switch";
import { useNowMinute } from "~/hooks/useNowMinute";
import { cn } from "~/lib/utils";
import { useResearch, useResearchAction, useResearchCan } from "../context";
import { ResearchFailureNotice } from "../ui";
import { DecisionFlowCard } from "./DecisionFlowCard";
import { DecisionFlowEdges, type FlowLine } from "./DecisionFlowEdges";
import { DecisionFlowInspector } from "./DecisionFlowInspector";
import { placeDecisionFlow } from "./decisionFlowLayout";
import { buildDecisionFlow, causalChainIds } from "./decisionFlowModel";
import { DecisionRecorder } from "./DecisionRecorder";
import { useReviewSettings } from "./reviewSettings";
import { RunReviewCard } from "./RunReviewCard";

// Left to right only where every column keeps a readable width; otherwise top to bottom.
const ACROSS = [
  { columns: 3, grid: "@2xl/flow:grid-cols-3", cell: "@2xl/flow:[grid-area:var(--flow-cell)]" },
  { columns: 4, grid: "@4xl/flow:grid-cols-4", cell: "@4xl/flow:[grid-area:var(--flow-cell)]" },
  { columns: 5, grid: "@6xl/flow:grid-cols-5", cell: "@6xl/flow:[grid-area:var(--flow-cell)]" },
  { columns: 6, grid: "@7xl/flow:grid-cols-6", cell: "@7xl/flow:[grid-area:var(--flow-cell)]" },
];

function AutoReviewSwitch({
  state,
  ko,
  onChanged,
}: {
  readonly state: ResearchStudyState;
  readonly ko: boolean;
  readonly onChanged: (next: ResearchStudyState) => void;
}) {
  const { calls } = useResearch();
  const allowed = useResearchCan("studyAutoReviewSet");
  const { start } = useReviewSettings();
  const action = useResearchAction();
  const study = state.study;
  if (start !== "per_study" || !allowed || !study || state.reviews === undefined) return null;
  return (
    <>
      <label className="flex items-center gap-2 text-detail text-foreground">
        {ko ? "자동 검수" : "Automatic review"}
        <Switch
          size="sm"
          checked={study.autoReview ?? false}
          disabled={action.pending}
          onCheckedChange={(enabled) =>
            void action
              .run(() =>
                calls.studyAutoReviewSet({
                  projectId: study.projectId,
                  studyId: study.studyId,
                  enabled,
                }),
              )
              .then((result) => {
                if (result?.ok) onChanged(result.value);
              })
          }
        />
      </label>
      <ResearchFailureNotice failure={action.failure} />
    </>
  );
}

export function DecisionFlowGraph({
  state,
  ko,
  onChanged,
  onSelectRun,
  onDraft,
}: {
  readonly state: ResearchStudyState;
  readonly ko: boolean;
  readonly onChanged?: ((next: ResearchStudyState) => void) | undefined;
  readonly onSelectRun?: ((run: ResearchStudyRun) => void) | undefined;
  /** Puts text in the chat input without sending it. */
  readonly onDraft?: ((prompt: string) => void) | undefined;
}) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const now = Date.parse(`${useNowMinute()}Z`);
  if (!state.study) return null;

  const graph = buildDecisionFlow(state, ko);
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const selected = selectedId === null ? undefined : byId.get(selectedId);
  const chain = causalChainIds(graph, selected?.id ?? null);
  const placements = placeDecisionFlow(graph.nodes);
  const lineOf = new Map(placements.map(({ node, line }) => [node.id, line]));
  const columns = Math.max(...placements.map((placement) => placement.column));
  const across = ACROSS.find((step) => step.columns >= columns);
  const looped = new Set(graph.proposals.flatMap((edge) => [edge.from, edge.to]));
  const newestAttention = placements
    .filter(({ node }) => node.review?.stage === "attention")
    .reduce<string | null>((_, { node }) => node.id, null);

  const lines: FlowLine[] = [
    ...graph.edges.map((edge) => ({
      ...edge,
      kind: "forward" as const,
      adjacent: (lineOf.get(edge.to) ?? 0) - (lineOf.get(edge.from) ?? 0) <= 1,
      active: selected
        ? chain.has(edge.from) && chain.has(edge.to)
        : byId.get(edge.to)?.tone === "info",
    })),
    ...graph.proposals.map((edge) => ({
      ...edge,
      kind: "proposal" as const,
      adjacent: true,
      active: false,
    })),
  ];
  const { runs, reviews, myTurn } = graph.stats;

  return (
    <section
      data-decision-flow
      aria-label={ko ? "결정 흐름도" : "Decision flow"}
      className="min-w-0 space-y-3 rounded-xl border border-border bg-background p-4 tabular-nums"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
        <h4 className="text-section font-semibold text-foreground">
          {ko ? "결정 흐름도" : "Decision flow"}
        </h4>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <p className="text-detail text-muted-foreground">
            {ko ? `실험 ${runs}` : `${runs} runs`}
            {state.reviews !== undefined && (ko ? ` · 검수 ${reviews}` : ` · ${reviews} reviews`)}
            {myTurn > 0 && (
              <>
                {" · "}
                <span className="text-warning-foreground">
                  {ko ? `내 차례 ${myTurn}` : `${myTurn} for you`}
                </span>
              </>
            )}
          </p>
          {onChanged && <AutoReviewSwitch state={state} ko={ko} onChanged={onChanged} />}
        </div>
      </div>

      <div className="@container/flow min-w-0">
        <div
          ref={canvasRef}
          className={cn(
            "relative isolate grid grid-cols-1 gap-x-8 gap-y-7 px-6 py-5 @lg/flow:grid-cols-2",
            across?.grid,
          )}
        >
          <DecisionFlowEdges
            canvasRef={canvasRef}
            cardKeys={JSON.stringify(placements.map(({ node }) => node.id))}
            lines={lines}
            proposalLabel={ko ? "재실험 제안" : "Rerun proposed"}
          />
          {placements.map(({ node, column, row, rowSpan }) => {
            const card = {
              node,
              state,
              now,
              ko,
              selected: selected?.id === node.id,
              inChain: !selected || chain.has(node.id),
              onSelect: () => setSelectedId((previous) => (previous === node.id ? null : node.id)),
            };
            const cell = {
              "--flow-cell": `${row} / ${column} / span ${rowSpan} / span 1`,
            } as CSSProperties;
            return (
              <div
                key={node.id}
                style={cell}
                className={cn(
                  "relative flex min-w-0 items-stretch",
                  node.kind === "review" ? "@lg/flow:col-start-2" : "@lg/flow:col-start-1",
                  looped.has(node.id) && "@lg/flow:mb-10",
                  across && ["@2xl/flow:items-center", across.cell],
                )}
              >
                {node.review ? (
                  <RunReviewCard
                    {...card}
                    view={node.review}
                    primary={node.id === newestAttention}
                    onChanged={onChanged}
                    onDraft={onDraft}
                  />
                ) : (
                  <DecisionFlowCard {...card} />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {selected && (
        <DecisionFlowInspector
          node={selected}
          nodes={byId}
          state={state}
          ko={ko}
          onSelect={setSelectedId}
          onClose={() => setSelectedId(null)}
          onSelectRun={onSelectRun}
          onChanged={onChanged}
        />
      )}

      {onChanged && (
        <DecisionRecorder
          state={state}
          selectedRunId={selected?.run?.runId}
          ko={ko}
          onRecorded={(next, entryId) => {
            onChanged(next);
            setSelectedId(`e:${entryId}`);
          }}
        />
      )}
    </section>
  );
}
