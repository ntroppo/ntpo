import type { EnvironmentProject } from "@ntpo/client-runtime/state/models";
import type { EnvironmentId, ProjectId } from "@ntpo/contracts";
import { useEffect } from "react";

import { useProjects } from "../../state/entities";
import { compassKey } from "../compass/ResearchCompass";
import { ResearchEnvironmentProvider, useRefreshResearch, useResearchResource } from "../context";
import { useResearchText } from "../i18n";
import { DecisionCardView } from "./DecisionCardView";
import { inboxKey, sortInbox } from "./inboxLogic";

function ProjectResearchDecisions({
  projectId,
  projectName,
  onCount,
}: {
  readonly projectId: ProjectId;
  readonly projectName: string;
  readonly onCount?: ((projectKey: string, count: number) => void) | undefined;
}) {
  const text = useResearchText();
  const refresh = useRefreshResearch();
  const compass = useResearchResource(compassKey(projectId), (calls) =>
    calls.compassGet({ projectId }),
  );
  const inbox = useResearchResource(inboxKey(projectId, "active"), (calls) =>
    calls.inboxList({ projectId, states: ["active"] }),
  );
  const cards = inbox.value === null ? [] : sortInbox(inbox.value.cards, "active");
  // oxlint-disable-next-line ntpo/react-effect-budget -- Report active research card count to the enclosing Decisions page so its empty state stays accurate.
  useEffect(() => {
    onCount?.(projectId, cards.length);
    return () => onCount?.(projectId, 0);
  }, [onCount, projectId, cards.length]);
  if (cards.length === 0) return null;
  const decisions = compass.value?.lockedDecisions ?? [];
  const labelFor = (decisionId: string | null) =>
    decisions.find((decision) => decision.id === decisionId)?.choice.label ?? null;
  const changed = () =>
    Promise.all([
      refresh(inboxKey(projectId)),
      refresh(compassKey(projectId)),
      refresh(`direction:${projectId}`),
    ]);
  return (
    <section
      aria-label={projectName}
      data-testid="global-research-decisions"
      data-project-decisions={projectId}
      className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="truncate text-section font-semibold text-foreground">{projectName}</h2>
          <span className="text-sm text-muted-foreground">{text.globalInboxTitle}</span>
        </div>
        <span className="inline-flex h-5 items-center rounded-full border border-border px-2 text-meta font-medium text-foreground">
          {text.globalInboxCount(cards.length)}
        </span>
      </div>
      <div className="flex flex-col gap-2">
        {cards.map((card) => (
          <DecisionCardView
            key={card.id}
            card={card}
            lockedLabel={labelFor(card.lockedDecisionId)}
            onChanged={changed}
          />
        ))}
      </div>
    </section>
  );
}

export function GlobalResearchDecisions({
  onProjectCount,
}: {
  readonly onProjectCount?: (projectKey: string, count: number) => void;
} = {}) {
  const projects = useProjects();
  const byEnvironment = new Map<EnvironmentId, EnvironmentProject[]>();
  for (const project of projects) {
    if (project.isScratch || project.archivedAt != null) continue;
    const list = byEnvironment.get(project.environmentId);
    if (list) list.push(project);
    else byEnvironment.set(project.environmentId, [project]);
  }
  if (byEnvironment.size === 0) return null;
  return (
    <>
      {[...byEnvironment.entries()].map(([environmentId, envProjects]) => (
        <ResearchEnvironmentProvider key={environmentId} environmentId={environmentId}>
          {envProjects.map((project) => (
            <ProjectResearchDecisions
              key={project.id}
              projectId={project.id}
              projectName={project.title}
              onCount={onProjectCount}
            />
          ))}
        </ResearchEnvironmentProvider>
      ))}
    </>
  );
}
