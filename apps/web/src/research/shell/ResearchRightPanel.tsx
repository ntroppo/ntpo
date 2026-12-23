import type { ProjectId, ScopedThreadRef } from "@ntpo/contracts";
import { ResearchEnvironmentProvider } from "../context";
import { ResearchLiveBoard } from "../board/ResearchLiveBoard";

export function ResearchRightPanel(props: {
  readonly threadRef: ScopedThreadRef;
  readonly projectId: ProjectId | null;
}) {
  return (
    <ResearchEnvironmentProvider environmentId={props.threadRef.environmentId}>
      <div className="flex h-full min-h-0 flex-col bg-background" data-research-panel>
        <ResearchLiveBoard {...props} />
      </div>
    </ResearchEnvironmentProvider>
  );
}
