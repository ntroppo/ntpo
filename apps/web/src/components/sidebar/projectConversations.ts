import { scopeThreadRef, scopedThreadKey } from "@ntpo/client-runtime/environment";
import type { LaunchLift } from "@ntpo/client-runtime/state/launch-fold";
import { liftedChildAttention } from "@ntpo/client-runtime/state/launch-fold";
import type { EnvironmentId, ProjectId, ThreadId } from "@ntpo/contracts";

import {
  hasUnseenCompletion,
  resolveSidebarRowStatus,
  withSidebarChildRequest,
  type SidebarChildAttention,
  type SidebarSection,
} from "../Sidebar.logic";

export const SETTLED_INITIAL_COUNT = 3;
export const SETTLED_PAGE_COUNT = 10;

/** What a conversation asks of the reader; a folded project shows it on its own row. */
export type ConversationState = "yours" | "working" | "unread" | null;

export interface ConversationRow<T> {
  readonly thread: T;
  readonly section: SidebarSection;
}

export interface ProjectConversations<T> {
  /** Rows in the order the project lists them: yours first, finished last. */
  readonly rows: readonly ConversationRow<T>[];
  /** Every finished conversation held here, listed or not. */
  readonly settled: readonly T[];
  readonly shownSettled: number;
  readonly yours: number;
  readonly working: boolean;
  readonly unread: boolean;
}

export const EMPTY_CONVERSATIONS: ProjectConversations<never> = {
  rows: [],
  settled: [],
  shownSettled: 0,
  yours: 0,
  working: false,
  unread: false,
};

/** An archived project stays only for unfinished conversations; "no project" only for any. */
export function listsProject(
  project: { readonly archivedAt?: unknown; readonly isScratch?: boolean | undefined },
  held: Pick<ProjectConversations<unknown>, "rows" | "shownSettled"> | undefined,
): boolean {
  if (project.archivedAt != null) return held !== undefined && held.rows.length > held.shownSettled;
  return !project.isScratch || held !== undefined;
}

type StateInput = Parameters<typeof resolveSidebarRowStatus>[0] &
  Parameters<typeof withSidebarChildRequest>[0] &
  Parameters<typeof hasUnseenCompletion>[0];

export function conversationState<T extends StateInput>(
  thread: T,
  context: {
    readonly childAttention: SidebarChildAttention | undefined;
    readonly lift: LaunchLift | undefined;
    readonly lastVisitedAt: string | null | undefined;
    readonly woke: boolean;
  },
): ConversationState {
  const { childAttention, lift, lastVisitedAt } = context;
  const status = resolveSidebarRowStatus({
    ...withSidebarChildRequest(thread, childAttention ?? liftedChildAttention(lift)),
    lastVisitedAt,
  });
  if (status === "approval" || status === "input" || status === "request") return "yours";
  if (status === "working" || status === "waiting" || lift === "working") return "working";
  return context.woke || lift === "unseen" || hasUnseenCompletion({ ...thread, lastVisitedAt })
    ? "unread"
    : null;
}

interface GroupThread {
  readonly environmentId: EnvironmentId;
  readonly id: ThreadId;
  readonly projectId: ProjectId;
}

/** Lists each conversation under its own project, keyed by `environmentId:projectId`. */
export function groupProjectConversations<T extends GroupThread>(input: {
  readonly sections: readonly (readonly [SidebarSection, readonly T[]])[];
  readonly stateOf: (key: string, thread: T) => ConversationState;
  readonly settledLimit: (projectKey: string) => number;
  /** The open conversation stays listed however old it is. */
  readonly routeKey: string | null;
}): ReadonlyMap<string, ProjectConversations<T>> {
  const groups = new Map<
    string,
    {
      first: ConversationRow<T>[];
      rest: ConversationRow<T>[];
      settled: { row: ConversationRow<T>; keep: boolean }[];
      working: boolean;
      unread: boolean;
    }
  >();
  for (const [section, threads] of input.sections) {
    for (const thread of threads) {
      const projectKey = `${thread.environmentId}:${thread.projectId}`;
      let group = groups.get(projectKey);
      if (group === undefined) {
        group = { first: [], rest: [], settled: [], working: false, unread: false };
        groups.set(projectKey, group);
      }
      const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
      const state = input.stateOf(key, thread);
      const row = { thread, section };
      if (state === "working") group.working = true;
      if (state === "unread") group.unread = true;
      if (state === "yours") group.first.push(row);
      else if (section === "settled")
        group.settled.push({ row, keep: state !== null || key === input.routeKey });
      else group.rest.push(row);
    }
  }
  return new Map(
    Array.from(groups, ([projectKey, group]) => {
      const limit = input.settledLimit(projectKey);
      const shown = group.settled.filter(({ keep }, index) => keep || index < limit);
      return [
        projectKey,
        {
          rows: [...group.first, ...group.rest, ...shown.map(({ row }) => row)],
          settled: group.settled.map(({ row }) => row.thread),
          shownSettled: shown.length,
          yours: group.first.length,
          working: group.working,
          unread: group.unread,
        },
      ] as const;
    }),
  );
}

/** Apart from the project tree's own keys, which start open rather than folded. */
export const conversationsOpenKey = (projectKey: string) => `conversations:${projectKey}`;
