import type { ProjectId, ResearchCompass as Compass } from "@ntpo/contracts";
import { useState } from "react";
import { CollapsibleRegion } from "~/components/ui/collapsible";

import { useRefreshResearch, useResearchResource } from "../context";
import { useResearchText } from "../i18n";
import { ResearchFailureNotice } from "../ui";
import { CompassBar, type CompassSection } from "./CompassBar";
import { CompassEditor } from "./CompassEditor";
import { DirectionContextPanel } from "./DirectionContextPanel";
import { LockedDecisionsEditor } from "./LockedDecisionsEditor";

export function compassKey(projectId: ProjectId): string {
  return `compass:${projectId}`;
}

export function ResearchCompass(props: { readonly projectId: ProjectId }) {
  const text = useResearchText();
  const projectId = props.projectId;
  const compass = useResearchResource(compassKey(projectId), (calls) =>
    calls.compassGet({ projectId }),
  );
  const refresh = useRefreshResearch();
  const [open, setOpen] = useState<CompassSection | null>(null);
  const reload = async (): Promise<Compass | null> => {
    const result = await compass.refresh();
    return result.ok ? result.value : null;
  };
  const changed = (next: Compass) => {
    compass.set(next);
    void refresh(`direction:${projectId}`);
  };
  const afterDecisionChange = () =>
    Promise.all([reload(), refresh(`inbox:${projectId}`), refresh(`direction:${projectId}`)]);

  return (
    <section aria-label={text.compassLabel} className="flex min-w-0 flex-col bg-background">
      {compass.value === null ? (
        <div className="border-b border-border px-3 py-2 text-sm text-muted-foreground">
          {compass.failure === null ? text.loading : null}
          <ResearchFailureNotice failure={compass.failure} onRetry={() => void compass.refresh()} />
        </div>
      ) : (
        <CompassBar compass={compass.value} open={open} onOpen={setOpen} />
      )}
      <CollapsibleRegion open={compass.value !== null && open !== null}>
        {compass.value !== null && open !== null ? (
          <div className="border-b border-border bg-muted/20 px-3 py-3" data-compass-section={open}>
            {open === "goal" ? (
              <CompassEditor compass={compass.value} onChanged={changed} onStale={reload} />
            ) : null}
            {open === "decisions" ? (
              <LockedDecisionsEditor
                projectId={projectId}
                decisions={compass.value.lockedDecisions}
                onChanged={afterDecisionChange}
              />
            ) : null}
            {open === "direction" ? (
              <DirectionContextPanel compass={compass.value} onChanged={changed} />
            ) : null}
          </div>
        ) : null}
      </CollapsibleRegion>
    </section>
  );
}
