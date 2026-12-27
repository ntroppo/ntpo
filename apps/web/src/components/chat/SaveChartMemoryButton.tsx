import type { ScopedThreadRef } from "@ntpo/contracts";

import { chartMemoryText } from "~/research/memory/chartMemoryText";
import { SaveExperimentMemoryButton } from "~/research/memory/SaveExperimentMemoryButton";
import { useQuietThreadShell } from "~/state/entities";
import type { InlineChartSpec } from "./markdownChartModel";

/** Shown on finished comparisons and jobs; other charts rarely record an experiment's outcome. */
export function SaveChartMemoryButton({
  spec,
  threadRef,
  ko,
}: {
  readonly spec: InlineChartSpec;
  readonly threadRef: ScopedThreadRef;
  readonly ko: boolean;
}) {
  const projectKey = useQuietThreadShell(threadRef)?.projectId;
  const text = chartMemoryText(spec, ko);
  return projectKey && text ? (
    <SaveExperimentMemoryButton
      messageText={text}
      environmentId={threadRef.environmentId}
      projectKey={projectKey}
      threadId={threadRef.threadId}
    />
  ) : null;
}
