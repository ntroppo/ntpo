import type {
  EnvironmentId,
  ResearchApprovalChoice,
  RuntimeRequestId,
  ThreadId,
} from "@ntpo/contracts";

import { ResearchEnvironmentProvider } from "../context";
import { useThreadResearch } from "../shell/threadResearch";
import { ApprovalGatePanel, ApprovalGatePending } from "./ApprovalGatePanel";

function ThreadApprovalGate(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly requestId: RuntimeRequestId;
  readonly onRespond?: (choice: ResearchApprovalChoice) => void;
}) {
  const { projectId, context } = useThreadResearch(props.threadId);
  if (projectId === null)
    return <ApprovalGatePending failure={context.failure} onRetry={() => void context.refresh()} />;
  return (
    <ApprovalGatePanel
      environmentId={props.environmentId}
      projectId={projectId}
      threadId={props.threadId}
      requestId={props.requestId}
      controls="status"
      {...(props.onRespond === undefined ? {} : { onRespond: props.onRespond })}
    />
  );
}

export function NativeApprovalGate(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly requestId: RuntimeRequestId;
  readonly onRespond?: (choice: ResearchApprovalChoice) => void;
}) {
  return (
    <ResearchEnvironmentProvider environmentId={props.environmentId}>
      <ThreadApprovalGate
        environmentId={props.environmentId}
        threadId={props.threadId}
        requestId={props.requestId}
        {...(props.onRespond === undefined ? {} : { onRespond: props.onRespond })}
      />
    </ResearchEnvironmentProvider>
  );
}
