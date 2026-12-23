import type { AgentSurfacePath } from "./registry.ts";

export const ntpoCallText = (path: AgentSurfacePath, args?: string): string =>
  args === undefined ? `ntpo_call {path:"${path}"}` : `ntpo_call {path:"${path}", args:${args}}`;
