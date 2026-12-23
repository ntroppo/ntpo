import { ResearchToolkit, researchHandlers } from "../research/ResearchMcpTools.ts";
import type { toolkitRegistration } from "./McpHttpServer.ts";

export function layerResearchToolkit(register: typeof toolkitRegistration) {
  return register(ResearchToolkit, researchHandlers);
}
