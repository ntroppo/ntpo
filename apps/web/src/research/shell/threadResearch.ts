import type { ThreadId } from "@ntpo/contracts";

import type { ResearchResult } from "../client";
import { useResearchResource } from "../context";

export function threadContextKey(threadId: ThreadId | null): string {
  return `thread:${threadId ?? "none"}`;
}

export function useThreadResearch(threadId: ThreadId | null) {
  const context = useResearchResource(threadContextKey(threadId), async (calls) => {
    if (threadId === null) return { ok: true, value: null } as ResearchResult<null>;
    return calls.threadContext({ threadId });
  });
  return { projectId: context.value?.projectId ?? null, context };
}
