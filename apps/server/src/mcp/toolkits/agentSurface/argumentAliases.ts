import { OrchestratorMcpFailure } from "@ntpo/contracts";
import { surfaceArguments } from "@ntpo/contracts/agentSurface/callArguments";

export const surfaceArgumentAliases = (
  tool: string,
  payload: unknown,
):
  | { readonly ok: true; readonly payload: unknown }
  | { readonly ok: false; readonly failure: OrchestratorMcpFailure } => {
  const folded = surfaceArguments(tool, payload);
  if (folded.ok) return folded;
  const [a, b] = folded.conflict;
  return {
    ok: false,
    failure: new OrchestratorMcpFailure({
      code: "invalid_request",
      message: `${tool} got both ${a} and ${b}, which name different things, so nothing ran. Pass one.`,
    }),
  };
};
