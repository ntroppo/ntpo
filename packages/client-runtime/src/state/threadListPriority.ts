import { isRemoteDelegatedChild } from "@ntpo/shared/threadLaunchState";

import { scopeThreadRef, scopedThreadKey } from "../environment/scoped.ts";
import type { EnvironmentThreadShell } from "./models.ts";
import { THREAD_STATUS_TEXT } from "./threadActivityAnnouncement.ts";

/** A thread row's status, shared by the web sidebar and the mobile thread list. */
export type ThreadListStatus =
  | "approval"
  | "input"
  | "request"
  | "working"
  | "waiting"
  | "failed"
  | "limited"
  | "ready";

type ThreadListStatusInput = Pick<
  EnvironmentThreadShell,
  "hasPendingApprovals" | "hasPendingUserInput" | "runtime"
> & {
  readonly pendingSubagentRequest?: EnvironmentThreadShell["pendingSubagentRequest"] | undefined;
  readonly blockedOnThreadWait?: boolean | undefined;
  readonly latestRunStartHeld?: boolean | undefined;
};

/** A run Codex start admission holds behind another Codex turn on its thread: it waits, not works. */
export function isRunStartHeld(
  thread: Pick<ThreadListStatusInput, "runtime" | "latestRunStartHeld">,
): boolean {
  return thread.runtime?.status === "starting" && thread.latestRunStartHeld === true;
}

export function resolveThreadListStatus(thread: ThreadListStatusInput): ThreadListStatus {
  if (thread.hasPendingApprovals || thread.pendingSubagentRequest === "approval") {
    return "approval";
  }
  if (thread.hasPendingUserInput || thread.pendingSubagentRequest === "user_input") {
    return "input";
  }
  if (thread.runtime?.status === "running" && thread.blockedOnThreadWait === true) {
    return "waiting";
  }
  if (isRunStartHeld(thread)) return "waiting";
  if (
    thread.runtime !== null &&
    ["preparing", "queued", "starting", "running", "waiting"].includes(thread.runtime.status)
  ) {
    return "working";
  }
  if (thread.runtime?.status === "idle") {
    return "waiting";
  }
  if (thread.runtime?.status === "failed") {
    return thread.runtime.lastErrorClass === "usage_limit" ? "limited" : "failed";
  }
  return "ready";
}

export function hasUnseenRunFailure(thread: {
  readonly latestRun?: {
    readonly status: string;
    readonly completedAt?: string | null;
    readonly startedAt?: string | null;
    readonly requestedAt?: string | null;
  } | null;
  readonly lastVisitedAt?: string | null | undefined;
}): boolean {
  const run = thread.latestRun;
  if (run?.status !== "failed") return false;
  if (!thread.lastVisitedAt) return true;
  const failedAt = Date.parse(run.completedAt ?? run.startedAt ?? run.requestedAt ?? "");
  const visitedAt = Date.parse(thread.lastVisitedAt);
  return Number.isNaN(failedAt) || Number.isNaN(visitedAt) || failedAt > visitedAt;
}

export function resolveThreadListRowStatus(
  thread: ThreadListStatusInput & Parameters<typeof hasUnseenRunFailure>[0],
): ThreadListStatus {
  const status = resolveThreadListStatus(thread);
  return status === "failed" &&
    thread.latestRun?.status === "failed" &&
    !hasUnseenRunFailure(thread)
    ? "ready"
    : status;
}

/** What the window title says the open thread is doing, in the words its announcer uses. */
export function resolveWindowTitleThreadStatus(thread: ThreadListStatusInput): string | null {
  switch (resolveThreadListStatus(thread)) {
    case "approval":
      return THREAD_STATUS_TEXT.approval;
    case "input":
      return THREAD_STATUS_TEXT.input;
    case "working":
      return THREAD_STATUS_TEXT.working;
    case "waiting":
      // Waiting on a child thread is still this turn, so it must not read as finished.
      return thread.runtime?.status === "running" ? THREAD_STATUS_TEXT.working : null;
    default:
      return null;
  }
}

type UnseenCompletionInput = {
  readonly latestRun?:
    | { readonly completedAt: string | null; readonly status?: string }
    | null
    | undefined;
  readonly notificationCompletedAt?: string | null | undefined;
  readonly markedUnreadCompletionAt?: string | null | undefined;
  readonly lastVisitedAt?: string | null | undefined;
};

export function hasUnseenCompletion(thread: UnseenCompletionInput): boolean {
  const automatic =
    thread.notificationCompletedAt === undefined
      ? thread.latestRun?.status === "interrupted" || thread.latestRun?.status === "cancelled"
        ? null
        : thread.latestRun?.completedAt
      : thread.notificationCompletedAt;
  const times = [automatic, thread.markedUnreadCompletionAt]
    .map((at) => Date.parse(at ?? ""))
    .filter(Number.isFinite);
  if (times.length === 0 || !thread.lastVisitedAt) return false;
  const visited = Date.parse(thread.lastVisitedAt);
  return Number.isNaN(visited) || Math.max(...times) > visited;
}

export function resolveThreadLastVisitedAt(
  serverLastVisitedAt: string | null | undefined,
  localLastVisitedAt: string | undefined,
): string | undefined {
  // Server visits override local watermarks, including mark-unread rewinds; use local values only on older
  // servers.
  if (serverLastVisitedAt === undefined) return localLastVisitedAt;
  return serverLastVisitedAt ?? undefined;
}

/** A visit acknowledges a wake without changing the thread's lifecycle. */
export function isThreadWoke(wokeAt: string | null, lastVisitedAt: string | undefined): boolean {
  if (wokeAt === null || !Number.isFinite(Date.parse(wokeAt))) return false;
  const visited = lastVisitedAt === undefined ? NaN : Date.parse(lastVisitedAt);
  return !Number.isFinite(visited) || visited < Date.parse(wokeAt);
}

export type ThreadPriorityInput = ThreadListStatusInput &
  Omit<UnseenCompletionInput, "lastVisitedAt"> & {
    readonly lastVisitedAt?: string | null | undefined;
    readonly lineage?: Pick<EnvironmentThreadShell["lineage"], "relationshipToParent"> | undefined;
    readonly source?: Pick<EnvironmentThreadShell["source"], "launchedBy"> | undefined;
  };

/** 0: a request waits on the user; 1: work runs; 2: unread. Priority never changes lifecycle. */
export type ThreadPriorityRank = 0 | 1 | 2;

export function resolveThreadPriorityRank(input: {
  readonly thread: ThreadPriorityInput;
  readonly localLastVisitedAt?: string | undefined;
  readonly wokeAt: string | null;
  readonly hasChildAttention: boolean;
}): ThreadPriorityRank | null {
  const status = resolveThreadListStatus(input.thread);
  if (status === "approval" || status === "input" || input.hasChildAttention) return 0;
  // A task.create child on another machine is its parent's work; it takes a place only to ask.
  const { lineage, source } = input.thread;
  if (lineage !== undefined && isRemoteDelegatedChild({ lineage, launchedBy: source?.launchedBy }))
    return null;
  if (status === "working" || status === "waiting") return 1;
  const lastVisitedAt = resolveThreadLastVisitedAt(
    input.thread.lastVisitedAt,
    input.localLastVisitedAt,
  );
  return hasUnseenCompletion({ ...input.thread, lastVisitedAt }) ||
    isThreadWoke(input.wokeAt, lastVisitedAt)
    ? 2
    : null;
}

/** Settled state each row that asks for attention had when the list last showed it. */
export type ThreadPriorityHolds = ReadonlyMap<string, EnvironmentThreadShell["settledOverride"]>;

export type ThreadListSection =
  | "priority"
  | "pinned"
  | "active"
  | "working"
  | "snoozed"
  | "settled";

/** Snooze wins until its wake boundary. Priority overlays lifecycle; otherwise settlement wins over a stale pin. */
export function resolveThreadListSection(input: {
  readonly snoozed: boolean;
  readonly settled: boolean;
  readonly pinned: boolean;
  readonly priority?: boolean;
}): Exclude<ThreadListSection, "working"> {
  if (input.snoozed) return "snoozed";
  if (input.priority) return "priority";
  if (input.settled) return "settled";
  if (input.pinned) return "pinned";
  return "active";
}

type PriorityRow = ThreadPriorityInput & Pick<EnvironmentThreadShell, "environmentId" | "id">;

const keyOf = (thread: Pick<EnvironmentThreadShell, "environmentId" | "id">) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

/** Writable unread completions and woke-only rows are targets of Priority's Mark all as read. */
export function selectPriorityMarkReadTargets<T extends PriorityRow>(input: {
  readonly threads: readonly T[];
  readonly localLastVisitedAtByKey: Readonly<Record<string, string | undefined>>;
  readonly wokeAtByKey?: ReadonlyMap<string, string | null>;
  readonly canOperate: (thread: T) => boolean;
}): T[] {
  return input.threads.filter((thread) => {
    if (!input.canOperate(thread)) return false;
    const key = keyOf(thread);
    const lastVisitedAt = resolveThreadLastVisitedAt(
      thread.lastVisitedAt,
      input.localLastVisitedAtByKey[key],
    );
    return (
      hasUnseenCompletion({ ...thread, lastVisitedAt }) ||
      isThreadWoke(input.wokeAtByKey?.get(key) ?? null, lastVisitedAt)
    );
  });
}
