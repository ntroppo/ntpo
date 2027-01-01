import type { OrchestrationV2AppThread } from "@ntpo/contracts";

export const terminalScreen = (thread: Pick<OrchestrationV2AppThread, "terminalChat">) =>
  thread.terminalChat === undefined
    ? {}
    : { terminalScreen: { needsWorktree: thread.terminalChat.needsWorktree } };
