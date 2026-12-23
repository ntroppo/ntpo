import { withClientRequestId } from "../keyedParameters.ts";
import {
  DecisionAnswerMcpInput,
  DecisionEscalateInput,
  DecisionGetMcpInput,
  DecisionItem,
  DecisionListMcpInput,
  DecisionListResult,
  DecisionRequestInput,
  OrchestratorMcpFailure,
} from "@ntpo/contracts";
import { agentSurfaceRegistry } from "@ntpo/contracts/agentSurface";
import { Tool, Toolkit } from "effect/ai";
import * as DecisionService from "../../../ntpoclaw/DecisionService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as ThreadManagement from "../../../orchestration-v2/ThreadManagementService.ts";
import { agentSurfaceAnnotations } from "../../agentSurface.ts";
const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagement.ThreadManagementService,
    DecisionService.DecisionService,
  ],
};
const list = Tool.make("ntpo_decision_list", {
  ...shared,
  description: agentSurfaceRegistry["decision.list"].description,
  parameters: DecisionListMcpInput,
  success: DecisionListResult,
}).annotateMerge(agentSurfaceAnnotations(agentSurfaceRegistry["decision.list"]));
const get = Tool.make("ntpo_decision_read", {
  ...shared,
  description: agentSurfaceRegistry["decision.read"].description,
  parameters: DecisionGetMcpInput,
  success: DecisionItem,
}).annotateMerge(agentSurfaceAnnotations(agentSurfaceRegistry["decision.read"]));
const request = Tool.make("ntpo_decision_request", {
  ...shared,
  description: agentSurfaceRegistry["decision.request"].description,
  parameters: withClientRequestId(DecisionRequestInput),
  success: DecisionItem,
}).annotateMerge(agentSurfaceAnnotations(agentSurfaceRegistry["decision.request"]));
const answer = Tool.make("ntpo_decision_answer", {
  ...shared,
  description: agentSurfaceRegistry["decision.answer"].description,
  parameters: DecisionAnswerMcpInput,
  success: DecisionItem,
}).annotateMerge(agentSurfaceAnnotations(agentSurfaceRegistry["decision.answer"]));
const escalate = Tool.make("ntpo_decision_escalate", {
  ...shared,
  description: agentSurfaceRegistry["decision.escalate"].description,
  parameters: DecisionEscalateInput,
  success: DecisionItem,
}).annotateMerge(agentSurfaceAnnotations(agentSurfaceRegistry["decision.escalate"]));
export const DecisionToolkit = Toolkit.make(list, get, request, answer, escalate);
