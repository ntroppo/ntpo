import { scopedThreadKey, scopeThreadRef } from "@ntpo/client-runtime/environment";
import { setWorkspaceView } from "../research/shell/workspaceView";
import { type AnyRouter, useRouter } from "@tanstack/react-router";
import { useGlobalAgentStore } from "../globalAgentStore";
import type { NewThreadHandler } from "./useHandleNewThread";

// An empty draft may be reused while its last visible surface was a report.
export function startInChat(create: NewThreadHandler): NewThreadHandler {
  return async (...args) => {
    const draft = await create(...args);
    if (draft)
      setWorkspaceView(
        scopedThreadKey(scopeThreadRef(args[0].environmentId, draft.threadId)),
        "chat",
      );
    return draft;
  };
}

/**
 * New chat opens the start page, where the person picks the project and the kind of work.
 * A project-scoped sidebar or Shift+click still opens a draft directly.
 */
export function useStartChatNew(): () => Promise<void> {
  return createStartChatNew(useRouter());
}

export function createStartChatNew(router: AnyRouter): () => Promise<void> {
  return async () => {
    const agent = useGlobalAgentStore.getState();
    if (agent.mode === "bot") agent.setMode("thread");
    await router.navigate({ to: "/" });
  };
}
