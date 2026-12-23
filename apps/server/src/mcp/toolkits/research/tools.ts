import {
  OrchestratorMcpFailure,
  ResearchMemorySearchInput,
  ResearchMemorySearchResult,
} from "@ntpo/contracts";
import { agentSurfaceRegistry } from "@ntpo/contracts/agentSurface";
import { Tool, Toolkit } from "effect/ai";
import { ResearchService } from "../../../research/ResearchService.ts";
import { ThreadManagementService } from "../../../orchestration-v2/ThreadManagementService.ts";
import { McpInvocationContext } from "../../McpInvocationContext.ts";
import { agentSurfaceAnnotations } from "../../agentSurface.ts";
const entry = agentSurfaceRegistry["research.memory_search"];
export const ResearchMemoryToolkit = Toolkit.make(
  Tool.make(entry.name, {
    description: entry.description,
    parameters: ResearchMemorySearchInput,
    success: ResearchMemorySearchResult,
    failure: OrchestratorMcpFailure,
    failureMode: "return",
    dependencies: [McpInvocationContext, ThreadManagementService, ResearchService],
  }).annotateMerge(agentSurfaceAnnotations(entry)),
);
