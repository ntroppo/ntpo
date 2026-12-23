import type { ComponentProps } from "react";
import type { AddProjectCloneFlow } from "./CommandPalette.logic";
import { NewProjectSummary, RemoteRepositorySummary } from "./CommandPaletteAddProject";

export function CommandPaletteProjectSummaries(props: {
  pathPreview: string | null;
  name: string;
  projectsRoot: string | null;
  location: ComponentProps<typeof NewProjectSummary>["location"] | null;
  cloneFlow: AddProjectCloneFlow | null;
}) {
  const flow = props.cloneFlow;
  return (
    <>
      {props.pathPreview !== null && props.location ? (
        <NewProjectSummary
          name={props.name}
          pathPreview={props.pathPreview}
          projectsRoot={props.projectsRoot}
          location={props.location}
        />
      ) : null}
      {flow?.step === "confirm" ? (
        <RemoteRepositorySummary
          source={flow.source}
          title={flow.repository?.nameWithOwner ?? flow.repositoryInput}
          description={flow.repository?.url ?? flow.remoteUrl}
        />
      ) : null}
    </>
  );
}
