import * as Schema from "effect/Schema";

import { NodeId } from "./baseSchemas.ts";

/** Earlier tasks of the same parent thread whose results a delegated task's brief uses. */
export const OrchestrationV2TaskBuildsOn = Schema.Array(NodeId).check(Schema.isMaxLength(16));

export const OrchestratorMcpBuildsOn = OrchestrationV2TaskBuildsOn.annotate({
  description:
    "taskIds of this thread's earlier tasks whose results this brief uses, including one it retries. The user's task map draws them; it starts and waits for nothing.",
});
