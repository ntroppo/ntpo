import { ResourceTelemetryHistoryInput, ServerProcessResourceHistoryInput } from "@ntpo/contracts";
import * as Processes from "../../../diagnostics/ProcessResourceMonitor.ts";
import * as Telemetry from "../../../resourceTelemetry/ResourceTelemetry.ts";
import * as ReadSchemas from "../../scopedReadSchemas.ts";
import { agentSurfaceRegistry } from "@ntpo/contracts/agentSurface";
import { agentSurfaceAnnotations } from "../../agentSurface.ts";
import { NtpoHostStatusInput, NtpoHostStatusResult, OrchestratorMcpFailure } from "@ntpo/contracts";
import { Tool, Toolkit } from "effect/ai";

import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as HostStatusMcpService from "../../HostStatusMcpService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const HostStatusTool = Tool.make(agentSurfaceRegistry["host.status"].name, {
  description: agentSurfaceRegistry["host.status"].description,
  parameters: NtpoHostStatusInput,
  success: NtpoHostStatusResult,
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    HostStatusMcpService.HostStatusMcpService,
  ],
}).annotateMerge(agentSurfaceAnnotations(agentSurfaceRegistry["host.status"]));

const ProcessHistoryTool = Tool.make(agentSurfaceRegistry["host.process_history"].name, {
  description: agentSurfaceRegistry["host.process_history"].description,
  parameters: ServerProcessResourceHistoryInput,
  success: ReadSchemas.ProcessHistoryResult,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [McpInvocationContext.McpInvocationContext, Processes.ProcessResourceMonitor],
}).annotateMerge(agentSurfaceAnnotations(agentSurfaceRegistry["host.process_history"]));
const ResourceHistoryTool = Tool.make(agentSurfaceRegistry["host.resource_history"].name, {
  description: agentSurfaceRegistry["host.resource_history"].description,
  parameters: ResourceTelemetryHistoryInput,
  success: ReadSchemas.ResourceHistoryResult,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [McpInvocationContext.McpInvocationContext, Telemetry.ResourceTelemetry],
}).annotateMerge(agentSurfaceAnnotations(agentSurfaceRegistry["host.resource_history"]));

export const HostStatusToolkit = Toolkit.make(
  ProcessHistoryTool,
  ResourceHistoryTool,
  HostStatusTool,
);
