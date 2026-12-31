import {
  NonNegativeInt,
  OrchestrationGetFullThreadDiffInput,
  OrchestratorMcpFailure,
  PositiveInt,
} from "@ntpo/contracts";
import { agentSurfaceRegistry } from "@ntpo/contracts/agentSurface";
import * as Schema from "effect/Schema";
import { Tool, Toolkit } from "effect/ai";

import { agentSurfaceAnnotations } from "../../agentSurface.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as ThreadDiffMcpService from "../../ThreadDiffMcpService.ts";

const diffParameters = {
  ...OrchestrationGetFullThreadDiffInput.fields,
  summaryOnly: Schema.optionalKey(Schema.Boolean),
  path: Schema.optionalKey(Schema.NonEmptyString),
  offset: Schema.optionalKey(
    NonNegativeInt.annotate({ description: "UTF-8 byte offset after path filtering." }),
  ),
  maxBytes: Schema.optionalKey(PositiveInt),
};

const ThreadDiffResult = Schema.Struct({
  threadId: Schema.String,
  fromTurnCount: Schema.Int,
  toTurnCount: Schema.Int,
  diff: Schema.String,
  files: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        path: Schema.String,
        additions: NonNegativeInt,
        deletions: NonNegativeInt,
        bytes: NonNegativeInt,
      }),
    ),
  ),
  totalBytes: Schema.optionalKey(NonNegativeInt),
  nextOffset: Schema.optionalKey(NonNegativeInt),
  truncated: Schema.Boolean.annotate({
    description: "More beyond the byte budget. Use offset=nextOffset, summaryOnly or path.",
  }),
});
const threadDiffDependencies = [
  McpInvocationContext.McpInvocationContext,
  ThreadDiffMcpService.ThreadDiffMcpService,
];

const ThreadTurnDiffTool = Tool.make(agentSurfaceRegistry["thread.turn_diff"].name, {
  description: agentSurfaceRegistry["thread.turn_diff"].description,
  // The contract's range check names its schema, which MCP inputs cannot take as their root;
  // ThreadDiffMcpService checks the range instead.
  parameters: Schema.Struct({
    ...diffParameters,
    fromTurnCount: NonNegativeInt,
  }),
  success: ThreadDiffResult,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: threadDiffDependencies,
}).annotateMerge(agentSurfaceAnnotations(agentSurfaceRegistry["thread.turn_diff"]));

const ThreadFullDiffTool = Tool.make(agentSurfaceRegistry["thread.diff"].name, {
  description: agentSurfaceRegistry["thread.diff"].description,
  parameters: Schema.Struct(diffParameters),
  success: ThreadDiffResult,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: threadDiffDependencies,
}).annotateMerge(agentSurfaceAnnotations(agentSurfaceRegistry["thread.diff"]));

export const ThreadDiffToolkit = Toolkit.make(ThreadTurnDiffTool, ThreadFullDiffTool);
