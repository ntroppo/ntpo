import { ORCHESTRATION_PROTOCOL_HEADER } from "@ntpo/contracts";

export const browserApiCorsAllowedMethods = ["GET", "POST", "OPTIONS"] as const;
export const MCP_HTTP_PATH = "/mcp";
export const browserApiCorsAllowedHeaders = [
  "authorization",
  "b3",
  "traceparent",
  "content-type",
  "dpop",
  ORCHESTRATION_PROTOCOL_HEADER,
] as const;

export const DESKTOP_RENDERER_ORIGINS = ["ntpo://app", "ntpo-dev://app"] as const;
