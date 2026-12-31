import { scopeThreadRef, scopedThreadKey } from "@ntpo/client-runtime/environment";
import { threadWokeAt } from "@ntpo/client-runtime/state/thread-settled";
import type { EnvironmentThreadShell } from "@ntpo/client-runtime/state/models";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@ntpo/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope } from "@ntpo/contracts";

import { readEnvironmentSupportsVisitedTracking } from "../../state/entities";
import { readEnvironmentScope, useEnvironmentsWithScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { useUiStateStore } from "../../uiStateStore";
import { selectSidebarMarkReadTargets } from "../Sidebar.logic";
import { stackedThreadToast, toastManager } from "../ui/toast";

const threadKey = (thread: EnvironmentThreadShell) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

const canOperate = (thread: EnvironmentThreadShell) =>
  readEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);

/** Marks every conversation that asks for attention as read. */
export function useSidebarPriorityRead(input: {
  readonly attentionThreads: readonly EnvironmentThreadShell[];
  readonly snoozeNow: string;
  /** Unread threads folded under an attention row; they are read with it. */
  readonly unseenUnder: (key: string) => readonly EnvironmentThreadShell[];
}) {
  const { attentionThreads, unseenUnder } = input;
  const localLastVisitedAtByKey = useUiStateStore((state) => state.threadLastVisitedAtById);
  const markThreadVisited = useUiStateStore((state) => state.markThreadVisited);
  const foldedUnseen = attentionThreads.flatMap((row) => unseenUnder(threadKey(row)));
  const operableEnvironments = useEnvironmentsWithScope(
    [...attentionThreads, ...foldedUnseen],
    AuthOrchestrationOperateScope,
  );
  const visitThread = useOrchestrationCommand(threadEnvironment.visit, { reportFailure: false });
  const rawWokeAtByKey = new Map(
    attentionThreads.map((thread) => [
      threadKey(thread),
      threadWokeAt(thread, { now: input.snoozeNow }),
    ]),
  );
  const targets = (operable: (thread: EnvironmentThreadShell) => boolean) => [
    ...new Set([
      ...selectSidebarMarkReadTargets({
        threads: attentionThreads,
        localLastVisitedAtByKey,
        wokeAtByKey: rawWokeAtByKey,
        canOperate: operable,
      }),
      ...foldedUnseen.filter(operable),
    ]),
  ];
  const isOperable = (thread: EnvironmentThreadShell) =>
    operableEnvironments.has(thread.environmentId);

  const visit = async (thread: EnvironmentThreadShell, visitedAt: string) => {
    if (!canOperate(thread)) return;
    if (!readEnvironmentSupportsVisitedTracking(thread.environmentId)) {
      markThreadVisited(threadKey(thread), visitedAt);
      return;
    }
    const result = await visitThread({
      environmentId: thread.environmentId,
      input: { threadId: thread.id, visitedAt },
    });
    if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
    const error = squashAtomCommandFailure(result);
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: "Failed to mark thread as read",
        description: error instanceof Error ? error.message : "An error occurred.",
      }),
    );
  };

  return {
    canMarkAllRead: targets(isOperable).length > 0,
    markAllRead: () => {
      const visitedAt = new Date().toISOString();
      void (async () => {
        for (const thread of targets(canOperate)) await visit(thread, visitedAt);
      })();
    },
  };
}
