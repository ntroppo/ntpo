import { ResearchLoopBar } from "../loop/ResearchLoopBar";
import { confirmedRunning } from "../home/studyActivity";
import type { ResearchStudyState } from "@ntpo/contracts";
import { ArrowRightIcon, CheckIcon } from "~/components/solar";
import { cn } from "~/lib/utils";
import { useResearchLocale } from "../i18n";
import type { initialSetup } from "../study/setupDraft";
import {
  deriveDefaultStages,
  resolveStageNodes,
  shortStageLabel,
  type StageVisualStatus,
  type ResolvedStageNode,
} from "./studyStages";

const tones: Record<StageVisualStatus, string> = {
  done: "border-border bg-card text-muted-foreground",
  active: "border-border bg-accent text-foreground",
  attention: "border-border bg-accent text-foreground",
  pending: "border-dashed border-border text-muted-foreground",
};

function StatusMark({ node, ko }: { node: ResolvedStageNode; ko: boolean }) {
  if (node.status === "done")
    return (
      <>
        <CheckIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="sr-only">{ko ? "완료" : "Done"}</span>
      </>
    );
  return (
    <span
      aria-hidden
      className={cn(
        "size-1.5 shrink-0 rounded-full",
        node.status === "pending" ? "border border-muted-foreground/60" : "bg-foreground",
      )}
    />
  );
}

export function StudyStageMiniFlow({ state }: { state: ResearchStudyState }) {
  const ko = useResearchLocale() === "ko";
  const nodes = resolveStageNodes(deriveDefaultStages(state, ko), state, false, ko);
  return (
    <span aria-hidden className="mt-2 flex min-w-0 flex-wrap items-center gap-y-1.5">
      {nodes.map((node, index) => (
        <span key={node.id} className="inline-flex min-w-0 items-center">
          {index > 0 && (
            <ArrowRightIcon className="mx-1 size-3 shrink-0 text-muted-foreground/60" />
          )}
          <span
            className={cn(
              "inline-flex min-w-0 items-center gap-1 rounded-full border px-2 py-0.5 text-2xs",
              tones[node.status],
            )}
          >
            {node.status === "done" && <CheckIcon className="size-3" />}
            <span className="max-w-28 truncate">{shortStageLabel(node, ko)}</span>
          </span>
        </span>
      ))}
    </span>
  );
}

export function StudyStageFlow({
  state,
  draft,
  onJump,
}: {
  state: ResearchStudyState;
  onJump?: () => void;
  draft?: typeof initialSetup | undefined;
}) {
  const ko = useResearchLocale() === "ko";
  const stages = deriveDefaultStages(state, ko, draft);
  const nodes = resolveStageNodes(stages, state, !!draft, ko);
  const active = nodes.find((n) => n.current);
  const title = ko ? "연구 진행 단계" : "Study stages";
  return (
    <ResearchLoopBar
      title={title}
      orbit={{
        orbitState:
          active?.status === "attention"
            ? "needs_intervention"
            : state.runs.some(confirmedRunning)
              ? "running"
              : "resting",
        nodes,
        activeNodeId: active?.id ?? null,
        roundLabel:
          "R" + Math.max(1, state.runs.length + Number(state.study?.status === "awaiting_plan")),
      }}
      onJump={!draft && state.study ? onJump : undefined}
      jumpLabel={(active?.label ?? title) + (active?.sublabel ? " · " + active.sublabel : "")}
      stages={
        <ol
          className={cn(
            "grid min-w-0 grid-cols-2 gap-x-5 gap-y-2.5 px-0.5",
            nodes.length === 4 ? "@xl/flow:grid-cols-4" : "@xl/flow:grid-cols-5",
          )}
        >
          {nodes.map((node, index) => (
            <li
              key={node.id}
              data-stage-status={node.status}
              aria-current={node === active ? "step" : undefined}
              className="relative flex min-w-0 items-stretch"
            >
              {index > 0 && (
                <ArrowRightIcon
                  aria-hidden
                  className={cn(
                    "absolute -left-4 size-3 shrink-0 self-center text-muted-foreground/60",
                    index % 2 === 0 && "@max-xl/flow:hidden",
                    index % nodes.length === 0 && "@xl/flow:hidden",
                  )}
                />
              )}
              <span
                className={cn(
                  "inline-flex min-h-9 min-w-0 flex-1 items-center justify-center gap-1.5 border-t border-border/70 pt-4 text-center",
                  tones[node.status],
                )}
              >
                <StatusMark node={node} ko={ko} />
                <span className="grid min-w-0 gap-0.5">
                  <span className="text-sm leading-4 font-medium break-keep wrap-anywhere">
                    {node.label}
                  </span>
                  {node.sublabel && (
                    <span className="text-2xs leading-4 tabular-nums">{node.sublabel}</span>
                  )}
                </span>
              </span>
            </li>
          ))}
        </ol>
      }
    />
  );
}
