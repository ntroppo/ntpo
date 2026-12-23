import { isNtpoBotSessionThreadId, type RunId, type ThreadId } from "@ntpo/contracts";

/**
 * Whether a child's completion may join a running turn. A ntpo bot session serves one task per
 * run, so there it joins only the run that started the child; elsewhere it joins the live turn.
 */
export const canSteerDelegatedCompletionIntoRun = (
  threadId: ThreadId,
  parentRunId: RunId,
  activeRunId: RunId,
) => !isNtpoBotSessionThreadId(threadId) || activeRunId === parentRunId;
