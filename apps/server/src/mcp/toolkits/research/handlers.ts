import { searchPersonalResearch } from "../../../research/ResearchMcpTools.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { ResearchMemoryToolkit } from "./tools.ts";
export const layer = McpToolAccess.toLayer(ResearchMemoryToolkit, {
  ntpo_research_memory_search: McpToolAccess.readsAsCaller(searchPersonalResearch),
});
