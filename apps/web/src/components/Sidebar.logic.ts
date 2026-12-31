import {
  hasUnseenCompletion,
  hasUnseenRunFailure,
  resolveThreadListRowStatus as resolveSidebarRowStatus,
  isThreadWoke as isSidebarThreadWoke,
  resolveThreadLastVisitedAt,
  resolveThreadListSection as resolveSidebarThreadSection,
  resolveThreadListStatus as resolveSidebarThreadStatus,
  resolveThreadPriorityRank as resolveSidebarPriorityRank,
  selectPriorityMarkReadTargets as selectSidebarMarkReadTargets,
  type ThreadListSection,
  type ThreadListStatus,
  type ThreadPriorityHolds,
} from "@ntpo/client-runtime/state/thread-list-priority";
export {
  hasUnseenCompletion,
  isSidebarThreadWoke,
  resolveThreadLastVisitedAt,
  resolveSidebarThreadSection,
  resolveSidebarThreadStatus,
  resolveSidebarRowStatus,
  resolveSidebarPriorityRank,
  selectSidebarMarkReadTargets,
};
export type SidebarSection = ThreadListSection;
export type SidebarThreadStatus = ThreadListStatus;
/** Settled state each Priority row had when Activity last showed it, by scoped thread key. */
export type SidebarPriorityHolds = ThreadPriorityHolds;
import { scopeThreadRef, scopedThreadKey } from "@ntpo/client-runtime/environment";
import { backgroundWorkHoldsCompletion } from "@ntpo/shared/orchestrationV2PendingBackgroundWork";
import { threadPullRequestSearchTerms } from "@ntpo/shared/threadPullRequests";
import * as React from "react";
import {
  isAtomCommandInterrupted,
  type AtomCommandResult,
} from "@ntpo/client-runtime/state/runtime";
import type { ContextMenuItem, EnvironmentId, ThreadId } from "@ntpo/contracts";
import { isSideChatThread } from "@ntpo/contracts";
import { DEFAULT_CLIENT_SETTINGS, type SidebarProjectSortOrder } from "@ntpo/contracts/settings";
import type { AsyncResult } from "effect/reactivity";
import { sortByRankThenPrompt } from "@ntpo/client-runtime/state/thread-sort";
import { isInSidebarProjectScope, type SidebarProjectScopeInput } from "./sidebar/projectScope";
import {
  effectiveSnoozed,
  threadWokeAt,
  type ThreadSnoozeShell,
} from "@ntpo/client-runtime/state/thread-settled";
import {
  getThreadSortTimestamp,
  toSortableTimestamp,
  type ThreadSortInput,
} from "../lib/threadSort";
import type { SidebarThreadSummary, Thread } from "../types";
import { normalizeSearchText } from "../lib/utils";
import { isLatestRunSettled } from "../session-logic";
import { observeIntersection } from "../lib/observeIntersection";
import { deadlineStore } from "@ntpo/client-runtime/clock";
import { useDeadlinePassed } from "../hooks/useDeadline";

export function sidebarFolderName(path: string | null | undefined): string | null {
  if (!path?.trim()) return null;
  const segments = path.split(/[\\/]+/).filter(Boolean);
  const last = segments.at(-1);
  return last === undefined || (segments.length === 1 && /^[a-z]:$/i.test(last)) ? null : last;
}

export function shouldNavigateAfterThreadPark(input: {
  readonly threadKey: string;
  readonly currentThreadKey: string | null;
  readonly action: "settle" | "snooze";
  readonly now: string;
  readonly thread: (ThreadSnoozeShell & Pick<SidebarThreadSummary, "settledOverride">) | null;
}): boolean {
  return (
    input.threadKey === input.currentThreadKey &&
    input.thread !== null &&
    (input.action === "settle"
      ? input.thread.settledOverride === "settled"
      : effectiveSnoozed(input.thread, { now: input.now }))
  );
}

const THREAD_SELECTION_SAFE_SELECTOR = "[data-thread-item], [data-thread-selection-safe]";

export function resolveSidebarRowAccessibility(input: {
  readonly title: string;
  readonly statusLabel: string | null;
  readonly projectDisplayName: string | null;
  readonly isActive: boolean;
}): { readonly label: string; readonly current: "page" | undefined } {
  return {
    label: [input.title, input.statusLabel, input.projectDisplayName].filter(Boolean).join(", "),
    current: input.isActive ? "page" : undefined,
  };
}

// Each prewarm retains growing thread detail and a live subscription, multiplying heap and server load.
const SIDEBAR_THREAD_PREWARM_LIMIT = 3;
const SIDEBAR_ROW_SUBSCRIPTION_OVERSCAN_PX = 160;

export function useSidebarRowSubscriptionLease(isActive: boolean): {
  readonly leaseLiveStatus: boolean;
  readonly rowRef: (row: HTMLElement | null) => (() => void) | undefined;
} {
  const [isNearViewport, setIsNearViewport] = React.useState(isActive);
  if (isActive && !isNearViewport) setIsNearViewport(true);
  const canObserve = typeof IntersectionObserver !== "undefined";

  return {
    leaseLiveStatus: isActive || isNearViewport || !canObserve,
    rowRef: (row) => {
      if (row === null || isActive || !canObserve) return undefined;
      // The overscan has to apply to the sidebar's own scroller; a viewport-rooted
      // margin is still clipped by it.
      return observeIntersection(row, (entry) => setIsNearViewport(entry.isIntersecting), {
        root: row.closest('[data-slot="scroll-area-viewport"]'),
        rootMargin: `${SIDEBAR_ROW_SUBSCRIPTION_OVERSCAN_PX}px 0px`,
      });
    },
  };
}

const fileDragClears = new Set<(active: false) => void>();
function clearFileDrags() {
  const clears = [...fileDragClears];
  fileDragClears.clear();
  for (const clear of clears) clear(false);
}

/**
 * A file drag that ends outside every drop target (Escape, or a drop elsewhere)
 * sends no dragleave to the row it last entered, so the window's dragend clears it.
 */
export function setFileDragActive(setActive: (active: boolean) => void, active: boolean) {
  setActive(active);
  if (typeof window === "undefined") return;
  if (!active) {
    if (fileDragClears.delete(setActive) && fileDragClears.size === 0) {
      window.removeEventListener("dragend", clearFileDrags);
    }
    return;
  }
  if (fileDragClears.size === 0) window.addEventListener("dragend", clearFileDrags, { once: true });
  fileDragClears.add(setActive);
}

/**
 * A clock that advances exactly when a snooze wake time passes, so a woken
 * thread leaves the shelf on time without a per-second clock.
 */
export function useSnoozeWakeClock(
  threads: ReadonlyArray<{ readonly snoozedUntil?: string | null | undefined }>,
): number {
  const [clockMs, setClockMs] = React.useState(() => Date.now());
  const wakeTimes: number[] = [];
  let nextWakeAt: number | null = null;
  for (const thread of threads) {
    const wakeAt = thread.snoozedUntil == null ? Number.NaN : Date.parse(thread.snoozedUntil);
    if (!(wakeAt > clockMs)) continue;
    wakeTimes.push(wakeAt);
    if (nextWakeAt === null || wakeAt < nextWakeAt) nextWakeAt = wakeAt;
  }
  const woke = useDeadlinePassed(nextWakeAt);
  // Advancing to the latest wake that has passed skips every wake that elapsed
  // meanwhile, e.g. across a laptop sleep. Stepping one wake at a time would
  // re-render once per elapsed wake and hit React's limit.
  if (woke && nextWakeAt !== null) {
    let nextClockMs = nextWakeAt;
    for (const wakeAt of wakeTimes) {
      if (wakeAt > nextClockMs && deadlineStore(wakeAt).getSnapshot()) nextClockMs = wakeAt;
    }
    setClockMs(nextClockMs);
    return nextClockMs;
  }
  return clockMs;
}

export function useRetainedValue<T>(key: string | null, value: T | null): T | null {
  const [retained, setRetained] = React.useState<{
    readonly key: string;
    readonly value: T;
  } | null>(null);
  if (key !== null && value !== null && (retained?.key !== key || retained.value !== value)) {
    setRetained({ key, value });
  }
  if (value !== null) return value;
  return key !== null && retained?.key === key ? retained.value : null;
}

// Snoozed rows cannot accept drops without a wake time. Working rows only drag out as chat context.

export function belongsInSidebarWorkingShelf<T>(
  thread: T,
  input: { readonly enabled: boolean; readonly isWorking: (thread: T) => boolean },
): boolean {
  return input.enabled && input.isWorking(thread);
}

export function resolveSidebarSweepKeys(
  orderedKeys: readonly string[],
  originKey: string,
  targetKey: string,
  canApply: (key: string) => boolean,
): string[] {
  const origin = orderedKeys.indexOf(originKey);
  const target = orderedKeys.indexOf(targetKey);
  if (origin === -1 || target === -1) return [];
  return orderedKeys.slice(Math.min(origin, target), Math.max(origin, target) + 1).filter(canApply);
}

export function sidebarThreadKeyAtY(list: HTMLElement, y: number): string | null {
  const viewport = list.closest('[data-slot="scroll-area-viewport"]')?.getBoundingClientRect();
  const visibleY = viewport ? Math.min(Math.max(y, viewport.top), viewport.bottom - 1) : y;
  let key: string | null = null;
  for (const row of list.querySelectorAll<HTMLElement>("li[data-thread-item]")) {
    if (key !== null && row.getBoundingClientRect().top > visibleY) break;
    key = row.dataset.threadItem ?? null;
  }
  return key;
}

type SidebarProject = {
  id: string;
  title: string;
  createdAt?: string | undefined;
  updatedAt?: string | undefined;
};

type ScopedSidebarProject = SidebarProject & {
  environmentId: string;
};

type ScopedSidebarThread = ThreadSortInput & {
  environmentId: string;
  projectId: string;
  archivedAt: string | null;
};

type LogicalSidebarProject = SidebarProject & {
  projectKey: string;
  memberProjectRefs: readonly {
    environmentId: string;
    projectId: string;
  }[];
};

export type ThreadTraversalDirection = "previous" | "next";

/** Exclude only successful deletions from shared-worktree checks. */
export async function deleteSelectedThreadEntries<
  TEntry extends { readonly threadKey: string },
>(input: {
  entries: readonly TEntry[];
  delete: (
    entry: TEntry,
    deletedThreadKeys: ReadonlySet<string>,
  ) => Promise<AtomCommandResult<unknown, unknown> | null>;
}) {
  const deletedThreadKeys = new Set<string>();
  let firstFailure: AsyncResult.Failure<unknown, unknown> | null = null;

  for (const entry of input.entries) {
    const result = await input.delete(entry, deletedThreadKeys);
    if (result === null) continue;
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) break;
      firstFailure ??= result;
      continue;
    }
    deletedThreadKeys.add(entry.threadKey);
  }

  return { deletedThreadKeys, firstFailure };
}

export async function archiveSelectedThreadEntries<
  TEntry extends { readonly threadKey: string },
  TResult extends { readonly _tag: "Success" | "Failure" },
>(input: {
  entries: readonly TEntry[];
  archive: (entry: TEntry, onArchived: () => void) => Promise<TResult>;
}): Promise<{
  archivedThreadKeys: readonly string[];
  mutationFailure: Extract<TResult, { readonly _tag: "Failure" }> | null;
  followupFailures: readonly Extract<TResult, { readonly _tag: "Failure" }>[];
}> {
  const archivedThreadKeys: string[] = [];
  const followupFailures: Extract<TResult, { readonly _tag: "Failure" }>[] = [];

  for (const entry of input.entries) {
    let didArchive = false;
    const result = await input.archive(entry, () => {
      didArchive = true;
    });
    if (didArchive || result._tag === "Success") archivedThreadKeys.push(entry.threadKey);
    if (result._tag === "Success") continue;
    const failure = result as Extract<TResult, { readonly _tag: "Failure" }>;
    if (didArchive) {
      followupFailures.push(failure);
      continue;
    }
    return { archivedThreadKeys, mutationFailure: failure, followupFailures };
  }

  return { archivedThreadKeys, mutationFailure: null, followupFailures };
}

export function buildMultiSelectThreadContextMenuItems(input: {
  count: number;
  hasRunningThread: boolean;
}): readonly ContextMenuItem<"mark-unread" | "archive" | "delete">[] {
  return [
    { id: "mark-unread", label: `Mark unread (${input.count})` },
    {
      id: "archive",
      label: `Archive (${input.count})`,
      disabled: input.hasRunningThread,
    },
    { id: "delete", label: `Delete (${input.count})`, destructive: true },
  ];
}

export function isSidebarSubagentThread(thread: Pick<SidebarThreadSummary, "lineage">): boolean {
  return thread.lineage.relationshipToParent === "subagent";
}

type SidebarChildInput = Pick<
  SidebarThreadSummary,
  | "environmentId"
  | "id"
  | "lineage"
  | "archivedAt"
  | "deletedAt"
  | "source"
  | "latestRun"
  | "runtime"
  | "updatedAt"
  | "createdAt"
  | "hasPendingApprovals"
  | "hasPendingUserInput"
  | "pendingBackgroundTasks"
>;

/**
 * Live subagent threads with a parent: delegate_task children (and their backing
 * threads) and provider-native subagents, on any environment.
 */
export function isSidebarSubagentChildThread(
  thread: Pick<SidebarThreadSummary, "lineage" | "archivedAt" | "deletedAt">,
): boolean {
  return (
    isSidebarSubagentThread(thread) &&
    thread.lineage.parentThreadId !== null &&
    thread.archivedAt === null &&
    thread.deletedAt === null
  );
}

/** ntpo-owned delegate_task children; provider-native subagents belong to their provider. */
export function isSidebarDelegatedChildThread(thread: SidebarChildInput): boolean {
  return isSidebarSubagentChildThread(thread) && thread.source.creationSource === "mcp";
}

export type SidebarDelegatedChildState = "attention" | "working" | "queued" | "finished";

/**
 * A delegated task's child thread can become a top-level thread when its server
 * understands thread.promote. Provider-native subagents belong to their provider.
 */
export function canPromoteThread(
  thread: Pick<SidebarThreadSummary, "lineage" | "source" | "deletedAt" | "forkedFrom">,
  capabilities: { readonly threadPromotion?: boolean } | undefined,
): boolean {
  return (
    capabilities?.threadPromotion === true &&
    thread.deletedAt === null &&
    thread.lineage.relationshipToParent === "subagent" &&
    thread.lineage.parentThreadId !== null &&
    thread.source.creationSource === "mcp" &&
    thread.forkedFrom?.type === "node"
  );
}

export function sidebarDelegatedChildState(
  thread: Pick<
    SidebarChildInput,
    "hasPendingApprovals" | "hasPendingUserInput" | "runtime" | "pendingBackgroundTasks"
  >,
): SidebarDelegatedChildState {
  if (thread.hasPendingApprovals || thread.hasPendingUserInput) return "attention";
  const status = thread.runtime?.status;
  if (
    status === "preparing" ||
    status === "starting" ||
    status === "running" ||
    status === "waiting" ||
    (status === "idle" && thread.pendingBackgroundTasks.length > 0)
  )
    return "working";
  return status === "queued" ? "queued" : "finished";
}

/** Stop interrupts active work; queued-only and background children have no active turn. */
export function canStopSidebarDelegatedChild(thread: SidebarChildInput): boolean {
  const state = sidebarDelegatedChildState(thread);
  return (
    isSidebarDelegatedChildThread(thread) &&
    thread.runtime?.activeRunId != null &&
    (state === "attention" || (state === "working" && thread.runtime.status !== "idle"))
  );
}

export type SidebarChildAttention = "approval" | "input";

/**
 * Subagents never get a sidebar row of their own. Each one belongs to its nearest
 * non-subagent ancestor (the owner row): the owner shows the subagent while it is the
 * open thread, and carries a delegated task's pending approval or question as the
 * owner's status. Provider-native subagents already ask through their parent.
 */
export interface SidebarSubagentIndex {
  readonly ownerKeyByChildKey: ReadonlyMap<string, string>;
  readonly attentionByOwnerKey: ReadonlyMap<string, SidebarChildAttention>;
}

const sameMap = <V>(left: ReadonlyMap<string, V>, right: ReadonlyMap<string, V>) =>
  left.size === right.size &&
  [...left].every(([key, value]) => right.has(key) && right.get(key) === value);

/** Index once per shell collection; unchanged maps keep their identity for memoized rows. */
export function buildSidebarSubagentIndex(
  threads: ReadonlyArray<
    Pick<
      SidebarThreadSummary,
      | "environmentId"
      | "id"
      | "lineage"
      | "archivedAt"
      | "deletedAt"
      | "source"
      | "hasPendingApprovals"
      | "hasPendingUserInput"
    >
  >,
  previous?: SidebarSubagentIndex,
): SidebarSubagentIndex {
  // Archived or deleted subagents never own anything, but they still link their own
  // subagents to an ancestor.
  const parentKeyByChildKey = new Map<string, string>();
  const rowKeys = new Set<string>();
  for (const thread of threads) {
    const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    if (!isSidebarSubagentThread(thread)) rowKeys.add(key);
    else if (thread.lineage.parentThreadId !== null)
      parentKeyByChildKey.set(
        key,
        scopedThreadKey(scopeThreadRef(thread.environmentId, thread.lineage.parentThreadId)),
      );
  }
  const ownerKeyByChildKey = new Map<string, string>();
  const attentionByOwnerKey = new Map<string, SidebarChildAttention>();
  for (const thread of threads) {
    if (!isSidebarSubagentChildThread(thread)) continue;
    const childKey = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    let ownerKey = parentKeyByChildKey.get(childKey);
    if (ownerKey === undefined) continue;
    // A subagent of a subagent belongs to the first ancestor that has a row.
    const seen = new Set([childKey]);
    while (!seen.has(ownerKey)) {
      const next = parentKeyByChildKey.get(ownerKey);
      if (next === undefined) break;
      seen.add(ownerKey);
      ownerKey = next;
    }
    // A link missing from the shells (an archived subagent the client never loaded, or a
    // cycle) falls back to the lineage root when that thread has a row.
    if (!rowKeys.has(ownerKey)) {
      ownerKey = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.lineage.rootThreadId));
      if (!rowKeys.has(ownerKey)) continue;
    }
    ownerKeyByChildKey.set(childKey, ownerKey);
    if (thread.source.creationSource !== "mcp") continue;
    if (thread.hasPendingApprovals) attentionByOwnerKey.set(ownerKey, "approval");
    else if (thread.hasPendingUserInput && !attentionByOwnerKey.has(ownerKey))
      attentionByOwnerKey.set(ownerKey, "input");
  }
  const sameOwners =
    previous !== undefined && sameMap(previous.ownerKeyByChildKey, ownerKeyByChildKey);
  const sameAttention =
    previous !== undefined && sameMap(previous.attentionByOwnerKey, attentionByOwnerKey);
  if (previous !== undefined && sameOwners && sameAttention) return previous;
  return {
    ownerKeyByChildKey: sameOwners ? previous.ownerKeyByChildKey : ownerKeyByChildKey,
    attentionByOwnerKey: sameAttention ? previous.attentionByOwnerKey : attentionByOwnerKey,
  };
}

/**
 * Folds a subagent's pending request into its owner row, so status pills, Priority and
 * project indicators treat it like the owner's own approval or question.
 */
export function withSidebarChildRequest<
  T extends Pick<SidebarThreadSummary, "hasPendingApprovals" | "hasPendingUserInput">,
>(thread: T, childAttention: SidebarChildAttention | undefined): T {
  if (childAttention === undefined) return thread;
  return {
    ...thread,
    hasPendingApprovals: thread.hasPendingApprovals || childAttention === "approval",
    hasPendingUserInput: thread.hasPendingUserInput || childAttention === "input",
  };
}

export type SidebarSettingsHydration = "pending" | "ready" | "failed" | "retrying";

/**
 * Which sidebar to mount. `null` holds the tree unmounted until settings resolve,
 * so Projects does not mount and then swap. A synchronous last view paints immediately.
 * Failed hydration with no saved view uses Projects.
 */
export function resolveSidebarViewIsProjects(input: {
  readonly status: SidebarSettingsHydration;
  readonly value: boolean;
  readonly synchronousValue: boolean | null;
}): boolean | null {
  if (input.status === "ready") return input.value;
  if (input.synchronousValue !== null) return input.synchronousValue;
  if (input.status === "failed") return DEFAULT_CLIENT_SETTINGS.projectsSidebarEnabled;
  return null;
}

// Subagent threads have no sidebar row, so an open subagent is represented by
// its nearest non-subagent ancestor. A broken chain (missing parent, cycle,
// other environment) resolves to the thread itself, which then matches no row.
export function resolveSidebarRowThreadId(
  threadId: ThreadId,
  environmentId: EnvironmentId,
  threads: readonly Pick<SidebarThreadSummary, "id" | "environmentId" | "lineage">[],
): ThreadId {
  const findThread = (id: ThreadId) =>
    threads.find((thread) => thread.id === id && thread.environmentId === environmentId);
  const visited = new Set<ThreadId>();
  let thread = findThread(threadId);
  while (thread !== undefined && isSidebarSubagentThread(thread)) {
    if (thread.lineage.parentThreadId === null || visited.has(thread.id)) return threadId;
    visited.add(thread.id);
    thread = findThread(thread.lineage.parentThreadId);
  }
  return thread?.id ?? threadId;
}

export function filterSidebarV2VisibleThreads<
  T extends Pick<SidebarThreadSummary, "archivedAt" | "lineage" | "sideChatOf"> &
    SidebarProjectScopeInput & {
      id?: SidebarThreadSummary["id"];
      deletedAt?: SidebarThreadSummary["deletedAt"];
    },
>(
  threads: readonly T[],
  scopedProjectKeys: ReadonlySet<string> | null,
  /** Archived owners kept so a child's request or the open subagent still has a row. */
  retainedArchivedKeys?: ReadonlySet<string>,
): T[] {
  return threads.filter((thread) => {
    if (thread.deletedAt != null || isSidebarSubagentThread(thread) || isSideChatThread(thread))
      return false;
    if (thread.archivedAt !== null) {
      if (retainedArchivedKeys === undefined || thread.id === undefined) return false;
      const key = scopedThreadKey(
        scopeThreadRef(thread.environmentId as SidebarThreadSummary["environmentId"], thread.id),
      );
      if (!retainedArchivedKeys.has(key)) return false;
    }
    return isInSidebarProjectScope(thread, scopedProjectKeys);
  });
}

export function buildBulkTitleRegenerationContextMenuItem(input: {
  supportedCount: number;
  actionableCount: number;
}): ContextMenuItem<"regenerate-title"> | null {
  if (input.supportedCount === 0) return null;
  if (input.actionableCount === 0) {
    return {
      id: "regenerate-title",
      label: `Regenerating… (${input.supportedCount})`,
      disabled: true,
    };
  }
  return {
    id: "regenerate-title",
    label: `Regenerate titles (${input.actionableCount})`,
  };
}

export function buildBulkUnpinContextMenuItem(input: {
  pinnedCount: number;
}): ContextMenuItem<"unpin"> | null {
  if (input.pinnedCount === 0) return null;
  return { id: "unpin", label: `Unpin (${input.pinnedCount})` };
}

export interface ThreadStatusPill {
  label:
    | "Working"
    | "Connecting"
    | "Completed"
    | "Failed"
    | "Pending Approval"
    | "Awaiting Input"
    | "Waiting"
    | "Plan Ready";
  colorClass: string;
  dotClass: string;
  pulse: boolean;
}

const THREAD_STATUS_PRIORITY: Record<ThreadStatusPill["label"], number> = {
  "Pending Approval": 5,
  "Awaiting Input": 4,
  Failed: 3.5,
  Working: 3,
  Connecting: 3,
  Waiting: 2.5,
  "Plan Ready": 2,
  Completed: 1,
};

type ThreadStatusInput = Pick<
  SidebarThreadSummary,
  | "hasActionableProposedPlan"
  | "hasPendingApprovals"
  | "hasPendingUserInput"
  | "pendingSubagentRequest"
  | "interactionMode"
  | "latestRun"
  | "notificationCompletedAt"
  | "markedUnreadCompletionAt"
  | "runtime"
> & {
  lastVisitedAt?: string | null | undefined;
  pendingBackgroundTasks?: SidebarThreadSummary["pendingBackgroundTasks"] | undefined;
  blockedOnThreadWait?: boolean | undefined;
  latestRunStartHeld?: boolean | undefined;
};

/**
 * Settling acknowledges a wake. The acknowledgement sticks until the shell stops
 * reporting one, so a later hold cannot put the Woke pill back. Un-settling restores it.
 */
export function resolveSidebarWokeAtForRow(input: {
  readonly key: string;
  readonly rawWokeAt: string | null;
  readonly settledOverride: SidebarThreadSummary["settledOverride"];
  readonly heldSettledOverride: SidebarThreadSummary["settledOverride"] | undefined;
  readonly acknowledged: Set<string>;
}): string | null {
  const settling =
    input.heldSettledOverride !== undefined &&
    input.heldSettledOverride !== input.settledOverride &&
    input.settledOverride === "settled";
  if (settling) input.acknowledged.add(input.key);
  if (input.settledOverride !== "settled" || input.rawWokeAt === null) {
    input.acknowledged.delete(input.key);
  }
  return input.acknowledged.has(input.key) ? null : input.rawWokeAt;
}

type SidebarPriorityMember = ThreadStatusInput &
  ThreadSnoozeShell &
  Pick<SidebarThreadSummary, "settledOverride" | "pinnedAt" | "deletedAt"> & {
    readonly lineage?: SidebarThreadSummary["lineage"] | undefined;
    readonly source: Pick<SidebarThreadSummary["source"], "launchedBy">;
  };

/** Priority membership shared by the section and the activity bell. Holds are not included. */
export function isSidebarPriorityMember(input: {
  readonly thread: SidebarPriorityMember;
  readonly now: string;
  readonly localLastVisitedAt: string | undefined;
  readonly hasChildAttention: boolean;
  /** A folded launched thread is working (rank 1, like the row's own work). */
  readonly hasChildWork?: boolean;
  readonly hasChildUnseen?: boolean;
  readonly wokeAt?: string | null;
  readonly supportsSnooze: boolean;
  readonly supportsSettlement: boolean;
}): boolean {
  if (input.thread.deletedAt != null) return false;
  const ownRank = resolveSidebarPriorityRank({
    thread: input.thread,
    localLastVisitedAt: input.localLastVisitedAt,
    wokeAt:
      input.wokeAt === undefined ? threadWokeAt(input.thread, { now: input.now }) : input.wokeAt,
    hasChildAttention: input.hasChildAttention,
  });
  const lifted = ownRank ?? (input.hasChildUnseen === true ? 2 : null);
  const rank = input.hasChildWork === true && (lifted === null || lifted === 2) ? 1 : lifted;
  return (
    resolveSidebarThreadSection({
      snoozed: input.supportsSnooze && effectiveSnoozed(input.thread, { now: input.now }),
      settled: input.supportsSettlement && input.thread.settledOverride === "settled",
      pinned: input.thread.pinnedAt != null,
      priority: rank !== null,
    }) === "priority"
  );
}

export function countVisibleSidebarPriorityThreads<
  T extends SidebarPriorityMember & Pick<SidebarThreadSummary, "environmentId" | "id">,
>(input: {
  readonly threads: readonly T[];
  readonly now: string;
  readonly localLastVisitedAtByKey: Readonly<Record<string, string | undefined>>;
  readonly attentionByOwnerKey: ReadonlyMap<string, SidebarChildAttention>;
  readonly childWorkKeys?: ReadonlySet<string>;
  readonly childUnseenKeys?: ReadonlySet<string>;
  readonly supportsSnooze: (environmentId: SidebarThreadSummary["environmentId"]) => boolean;
  readonly supportsSettlement: (environmentId: SidebarThreadSummary["environmentId"]) => boolean;
}): number {
  let count = 0;
  for (const thread of input.threads) {
    const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    if (
      isSidebarPriorityMember({
        thread,
        now: input.now,
        localLastVisitedAt: input.localLastVisitedAtByKey[key],
        hasChildAttention: input.attentionByOwnerKey.has(key),
        hasChildWork: input.childWorkKeys?.has(key) === true,
        hasChildUnseen: input.childUnseenKeys?.has(key) === true,
        supportsSnooze: input.supportsSnooze(thread.environmentId),
        supportsSettlement: input.supportsSettlement(thread.environmentId),
      })
    ) {
      count += 1;
    }
  }
  return count;
}

let publishedSidebarPriorityCount: number | null = null;
const sidebarPriorityCountListeners = new Set<() => void>();

/** Activity publishes the Priority row count so the bell shows the same number. */
export function publishSidebarPriorityCount(count: number | null): void {
  if (publishedSidebarPriorityCount === count) return;
  publishedSidebarPriorityCount = count;
  for (const listener of sidebarPriorityCountListeners) listener();
}

export function subscribeSidebarPriorityCount(listener: () => void): () => void {
  sidebarPriorityCountListeners.add(listener);
  return () => {
    sidebarPriorityCountListeners.delete(listener);
  };
}

export function getPublishedSidebarPriorityCount(): number | null {
  return publishedSidebarPriorityCount;
}

export function sortPriorityThreadsForSidebar<
  T extends Parameters<typeof sortByRankThenPrompt>[0][number] &
    Pick<SidebarThreadSummary, "environmentId" | "id">,
>(threads: readonly T[], ranks: ReadonlyMap<string, number>): T[] {
  const key = (thread: T) => scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
  return sortByRankThenPrompt(threads, (thread) => ranks.get(key(thread)) ?? 2, key);
}

/** Row controls follow lifecycle even inside Priority. */
export function resolveSidebarThreadPresentation(input: {
  readonly snoozed: boolean;
  readonly settled: boolean;
}) {
  return {
    action: input.snoozed
      ? ("unsnooze" as const)
      : input.settled
        ? ("unsettle" as const)
        : ("settle" as const),
  };
}

export function shouldClearThreadSelectionOnMouseDown(target: HTMLElement | null): boolean {
  if (target === null) return true;
  return !target.closest(THREAD_SELECTION_SAFE_SELECTOR);
}

// Suppress trailing double-click navigation; keyboard and synthetic clicks use detail 0.
export function isTrailingDoubleClick(detail: number): boolean {
  return detail > 1;
}

function nodeClosest(node: object | null, selector: string): unknown {
  if (node === null || !("closest" in node) || typeof node.closest !== "function") return null;
  return node.closest(selector);
}

export function isSidebarNestedLinkClick(target: EventTarget | null): boolean {
  if (target == null || typeof target !== "object") return false;
  if (nodeClosest(target, "a[href]") !== null) return true;
  const parent =
    "parentElement" in target &&
    target.parentElement !== null &&
    typeof target.parentElement === "object"
      ? target.parentElement
      : null;
  return nodeClosest(parent, "a[href]") !== null;
}

export function orderItemsByPreferredIds<TItem, TId>(input: {
  items: readonly TItem[];
  preferredIds: readonly TId[];
  getId: (item: TItem) => TId;
  getPreferenceIds?: (item: TItem) => readonly TId[];
}): TItem[] {
  const { getId, getPreferenceIds, items, preferredIds } = input;
  if (preferredIds.length === 0) {
    return [...items];
  }

  const indexesByPreferenceId = new Map<TId, number[]>();
  for (const [index, item] of items.entries()) {
    const preferenceIds = getPreferenceIds?.(item) ?? [getId(item)];
    for (const preferenceId of new Set(preferenceIds)) {
      const indexes = indexesByPreferenceId.get(preferenceId);
      if (indexes) {
        indexes.push(index);
      } else {
        indexesByPreferenceId.set(preferenceId, [index]);
      }
    }
  }

  const emittedIndexes = new Set<number>();
  const ordered = preferredIds.flatMap((id) => {
    const index = indexesByPreferenceId
      .get(id)
      ?.find((candidate) => !emittedIndexes.has(candidate));
    if (index === undefined) {
      return [];
    }
    emittedIndexes.add(index);
    return [items[index]!];
  });
  const remaining = items.filter((_, index) => !emittedIndexes.has(index));
  return [...ordered, ...remaining];
}

export function getSidebarThreadIdsToPrewarm<TThreadId>(
  visibleThreadIds: readonly TThreadId[],
  limit = SIDEBAR_THREAD_PREWARM_LIMIT,
): TThreadId[] {
  return visibleThreadIds.slice(0, Math.max(0, limit));
}

export function resolveAdjacentThreadId<T>(input: {
  threadIds: readonly T[];
  currentThreadId: T | null;
  direction: ThreadTraversalDirection;
}): T | null {
  const { currentThreadId, direction, threadIds } = input;

  if (threadIds.length === 0) {
    return null;
  }

  if (currentThreadId === null) {
    return direction === "previous" ? (threadIds.at(-1) ?? null) : (threadIds[0] ?? null);
  }

  const currentIndex = threadIds.indexOf(currentThreadId);
  if (currentIndex === -1) {
    return null;
  }

  if (direction === "previous") {
    return currentIndex > 0 ? (threadIds[currentIndex - 1] ?? null) : null;
  }

  return currentIndex < threadIds.length - 1 ? (threadIds[currentIndex + 1] ?? null) : null;
}

export function isContextMenuPointerDown(input: {
  button: number;
  ctrlKey: boolean;
  isMac: boolean;
}): boolean {
  if (input.button === 2) return true;
  return input.isMac && input.button === 0 && input.ctrlKey;
}

/** First VALID timestamp wins: `a ?? b` falls through on null, but a present-
    yet-malformed string must also fall through to the next candidate rather
    than sink the row to the epoch. */
export function firstValidTimestampMs(
  ...candidates: ReadonlyArray<string | null | undefined>
): number {
  for (const candidate of candidates) {
    if (candidate == null) continue;
    const parsed = Date.parse(candidate);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return 0;
}

export { sortActiveThreadsByOrderKey as sortThreadsForSidebar } from "@ntpo/client-runtime/state/thread-sort";
export {
  isThreadWorking as isSidebarThreadWorking,
  sortInboxThreadsByReturn,
  sortWorkingThreadsBySend,
} from "@ntpo/client-runtime/state/thread-inbox";
// Pinned-reorder key math and the keyed sort live in client-runtime
// (state/thread-sort) so web and mobile compute identical pinned orders.
export { pinOrderKeyBetween } from "@ntpo/client-runtime/state/thread-sort";
export { sortPinnedThreadsByOrderKey as sortPinnedThreadsForSidebar } from "@ntpo/client-runtime/state/thread-sort";

export function pullRequestMatchesSearchQuery(
  pullRequest: Parameters<typeof threadPullRequestSearchTerms>[0],
  query: string,
): boolean {
  const normalizedQuery = normalizeSearchText(query);
  if (normalizedQuery.length === 0) return false;
  const haystack = normalizeSearchText(threadPullRequestSearchTerms(pullRequest).join(" "));
  return normalizedQuery.split(" ").every((token) => haystack.includes(token));
}

export {
  ADD_PROJECT_SCOPE_ITEM_VALUE,
  filterSidebarProjectScopeItems,
} from "./SidebarProjectScopeFilter";

export interface SidebarProjectScopeMenuState {
  readonly open: boolean;
  readonly query: string;
}

export type SidebarProjectScopeMenuAction =
  | { readonly type: "query-changed"; readonly query: string }
  | { readonly type: "open-changed"; readonly open: boolean }
  | { readonly type: "project-settings-opened" };

export function reduceSidebarProjectScopeMenuState(
  state: SidebarProjectScopeMenuState,
  action: SidebarProjectScopeMenuAction,
): SidebarProjectScopeMenuState {
  switch (action.type) {
    case "query-changed":
      return { ...state, query: action.query };
    case "open-changed":
      return { open: action.open, query: "" };
    case "project-settings-opened":
      return { open: false, query: "" };
  }
}

export function resolveThreadStatusPill(input: {
  thread: ThreadStatusInput;
}): ThreadStatusPill | null {
  const { thread } = input;
  if (thread.hasPendingApprovals || thread.pendingSubagentRequest === "approval") {
    return {
      label: "Pending Approval",
      colorClass: "text-warning-foreground",
      dotClass: "bg-warning",
      pulse: false,
    };
  }
  if (thread.hasPendingUserInput || thread.pendingSubagentRequest === "user_input") {
    return {
      label: "Awaiting Input",
      colorClass: "text-info-foreground",
      dotClass: "bg-info",
      pulse: false,
    };
  }

  if (
    (thread.runtime?.status === "running" && thread.blockedOnThreadWait !== true) ||
    thread.runtime?.status === "waiting"
  ) {
    return {
      label: "Working",
      colorClass: "text-info-foreground",
      dotClass: "bg-info",
      pulse: true,
    };
  }

  if (
    thread.runtime?.status === "preparing" ||
    (thread.runtime?.status === "starting" && !thread.latestRunStartHeld) ||
    thread.runtime?.status === "queued"
  ) {
    return {
      label: "Connecting",
      colorClass: "text-info-foreground",
      dotClass: "bg-info",
      pulse: true,
    };
  }

  const waiting: ThreadStatusPill = {
    label: "Waiting",
    colorClass: "text-sidebar-muted-foreground",
    dotClass: "bg-sidebar-muted-foreground",
    pulse: false,
  };
  if (
    (thread.runtime?.status === "running" && thread.blockedOnThreadWait === true) ||
    (thread.runtime?.status === "starting" && thread.latestRunStartHeld === true)
  )
    return waiting;

  // A failed run goes to the inbox even while background work holds the thread.
  if (hasUnseenRunFailure(thread)) {
    return {
      label: "Failed",
      colorClass: "text-destructive-foreground",
      dotClass: "bg-destructive",
      pulse: false,
    };
  }

  if (backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks ?? [])) return waiting;

  const hasPlanReadyPrompt =
    !thread.hasPendingUserInput &&
    thread.interactionMode === "plan" &&
    isLatestRunSettled(thread.latestRun, thread.runtime) &&
    thread.hasActionableProposedPlan;
  if (hasPlanReadyPrompt) {
    return {
      label: "Plan Ready",
      colorClass: "text-violet-600 dark:text-violet-300/90",
      dotClass: "bg-violet-500 dark:bg-violet-300/90",
      pulse: false,
    };
  }

  if (hasUnseenCompletion(thread)) {
    return {
      label: "Completed",
      colorClass: "text-success-foreground",
      dotClass: "bg-success",
      pulse: false,
    };
  }

  return null;
}

export function resolveProjectStatusIndicator(
  statuses: ReadonlyArray<ThreadStatusPill | null>,
): ThreadStatusPill | null {
  let highestPriorityStatus: ThreadStatusPill | null = null;

  for (const status of statuses) {
    if (status === null) continue;
    if (
      highestPriorityStatus === null ||
      THREAD_STATUS_PRIORITY[status.label] > THREAD_STATUS_PRIORITY[highestPriorityStatus.label]
    ) {
      highestPriorityStatus = status;
    }
  }

  return highestPriorityStatus;
}

export { getFallbackThreadIdAfterDelete } from "./sidebar/threadDeletionFallback";
function getProjectSortTimestamp(
  project: SidebarProject,
  projectThreads: readonly ThreadSortInput[],
  sortOrder: Exclude<SidebarProjectSortOrder, "manual">,
): number {
  if (projectThreads.length > 0) {
    return projectThreads.reduce(
      (latest, thread) => Math.max(latest, getThreadSortTimestamp(thread, sortOrder)),
      Number.NEGATIVE_INFINITY,
    );
  }

  if (sortOrder === "created_at") {
    return toSortableTimestamp(project.createdAt) ?? Number.NEGATIVE_INFINITY;
  }
  return toSortableTimestamp(project.updatedAt ?? project.createdAt) ?? Number.NEGATIVE_INFINITY;
}

function sortProjectsByActivity<TProject extends SidebarProject>(
  projects: readonly TProject[],
  sortOrder: SidebarProjectSortOrder,
  getProjectThreads: (project: TProject) => readonly ThreadSortInput[],
  compareTies: (left: TProject, right: TProject) => number,
): TProject[] {
  if (sortOrder === "manual") {
    return [...projects];
  }

  // Project timestamps scan all threads; compute once per project instead of per comparison.
  return projects
    .map((project) => ({
      project,
      timestamp: getProjectSortTimestamp(project, getProjectThreads(project), sortOrder),
    }))
    .sort((left, right) => {
      const byTimestamp =
        right.timestamp === left.timestamp ? 0 : right.timestamp > left.timestamp ? 1 : -1;
      return byTimestamp || compareTies(left.project, right.project);
    })
    .map(({ project }) => project);
}

export function sortProjectsForSidebar<
  TProject extends SidebarProject,
  TThread extends Pick<Thread, "projectId" | "createdAt" | "updatedAt"> & ThreadSortInput,
>(
  projects: readonly TProject[],
  threads: readonly TThread[],
  sortOrder: SidebarProjectSortOrder,
): TProject[] {
  const threadsByProjectId = new Map<string, TThread[]>();
  for (const thread of threads) {
    const existing = threadsByProjectId.get(thread.projectId) ?? [];
    existing.push(thread);
    threadsByProjectId.set(thread.projectId, existing);
  }

  return sortProjectsByActivity(
    projects,
    sortOrder,
    (project) => threadsByProjectId.get(project.id) ?? [],
    (left, right) => left.title.localeCompare(right.title) || left.id.localeCompare(right.id),
  );
}

export function sortLogicalProjectsForSidebar<
  TProject extends LogicalSidebarProject,
  TThread extends ScopedSidebarThread,
>(
  projects: readonly TProject[],
  threads: readonly TThread[],
  sortOrder: SidebarProjectSortOrder,
): TProject[] {
  const groupKeyByProjectRef = new Map(
    projects.flatMap((project) =>
      project.memberProjectRefs.map(
        (projectRef) =>
          [`${projectRef.environmentId}\0${projectRef.projectId}`, project.projectKey] as const,
      ),
    ),
  );
  const threadsByProjectKey = new Map<string, TThread[]>();
  for (const thread of threads) {
    if (thread.archivedAt !== null) continue;
    const projectKey = groupKeyByProjectRef.get(`${thread.environmentId}\0${thread.projectId}`);
    if (!projectKey) continue;
    const existing = threadsByProjectKey.get(projectKey);
    if (existing) {
      existing.push(thread);
    } else {
      threadsByProjectKey.set(projectKey, [thread]);
    }
  }

  return sortProjectsByActivity(
    projects,
    sortOrder,
    (project) => threadsByProjectKey.get(project.projectKey) ?? [],
    (left, right) =>
      left.title.localeCompare(right.title) || left.projectKey.localeCompare(right.projectKey),
  );
}

export function sortSidebarV2ProjectGroups<
  TProject extends LogicalSidebarProject,
  TThread extends ScopedSidebarThread &
    Pick<SidebarThreadSummary, "lineage" | "sideChatOf"> &
    SidebarProjectScopeInput,
>(
  projects: readonly TProject[],
  threads: readonly TThread[],
  sortOrder: SidebarProjectSortOrder,
): TProject[] {
  return sortLogicalProjectsForSidebar(
    projects,
    filterSidebarV2VisibleThreads(threads, null),
    sortOrder,
  );
}

export function sortScopedProjectsForSidebar<
  TProject extends ScopedSidebarProject,
  TThread extends ScopedSidebarThread,
>(
  projects: readonly TProject[],
  threads: readonly TThread[],
  sortOrder: SidebarProjectSortOrder,
): TProject[] {
  const scopedKey = (environmentId: string, projectId: string) =>
    `${environmentId}\u0000${projectId}`;
  const threadsByProject = new Map<string, TThread[]>();
  for (const thread of threads) {
    if (thread.archivedAt !== null) {
      continue;
    }
    const key = scopedKey(thread.environmentId, thread.projectId);
    const existing = threadsByProject.get(key) ?? [];
    existing.push(thread);
    threadsByProject.set(key, existing);
  }

  return sortProjectsByActivity(
    projects,
    sortOrder,
    (project) => threadsByProject.get(scopedKey(project.environmentId, project.id)) ?? [],
    (left, right) =>
      left.title.localeCompare(right.title) ||
      left.environmentId.localeCompare(right.environmentId) ||
      left.id.localeCompare(right.id),
  );
}
