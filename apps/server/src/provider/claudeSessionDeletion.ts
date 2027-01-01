import * as Effect from "effect/Effect";

import { runClaudeWorker } from "../orchestration-v2/Adapters/ClaudeAgentSdkQueryRunner.ts";

/** Permanently removes one session's transcript and its subagents' from that Claude home. */
export const deleteClaudeSession = Effect.fn("deleteClaudeSession")(
  (input: { readonly sessionId: string; readonly environment: NodeJS.ProcessEnv }) =>
    runClaudeWorker({ ...input, method: "deleteSession" }).pipe(Effect.asVoid),
);
