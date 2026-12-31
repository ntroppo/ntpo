import type { EnvironmentServerConfig } from "@ntpo/client-runtime/connection";
import { scopeThreadRef, scopedThreadKey } from "@ntpo/client-runtime/environment";
import type { EnvironmentThreadShell } from "@ntpo/client-runtime/state/models";
import { createInboxReturnTracker } from "@ntpo/client-runtime/state/thread-inbox";
import { effectiveSnoozed, threadWokeAt } from "@ntpo/client-runtime/state/thread-settled";
import { sortSettledThreads } from "@ntpo/client-runtime/state/thread-sort";
import type { EnvironmentId } from "@ntpo/contracts";

import { excludeGlobalAgentThreads } from "../../globalAgentRoute";
import type { useGlobalAgentStore } from "../../globalAgentStore";
import {
  belongsInSidebarWorkingShelf,
  filterSidebarV2VisibleThreads,
  firstValidTimestampMs,
  resolveSidebarPriorityRank,
  resolveSidebarThreadSection,
  resolveSidebarWokeAtForRow,
  sortInboxThreadsByReturn,
  sortPinnedThreadsForSidebar,
  sortPriorityThreadsForSidebar,
  sortThreadsForSidebar,
  sortWorkingThreadsBySend,
  type SidebarChildAttention,
  type SidebarPriorityHolds,
} from "../Sidebar.logic";
import { foldedPriorityMember, wakesBeforeFold } from "./foldedPriority";
import { withoutBotThreads } from "./botVisibility";
import {
  foldLaunchedThreads,
  foldedSections,
  liftedPriorityRank,
} from "@ntpo/client-runtime/state/launch-fold";

export const inboxReturns = createInboxReturnTracker();

export interface SidebarThreadPartitionInput {
  readonly threads: readonly EnvironmentThreadShell[];
  readonly scopedProjectKeys: ReadonlySet<string> | null;
  readonly serverConfigs: ReadonlyMap<EnvironmentId, EnvironmentServerConfig>;
  readonly workingShelfEnabled: boolean;
  // Clock and inbox expiry revisions repartition second-precise wake and work states.
  readonly clockKey: string;
  readonly globalAgentRef: ReturnType<typeof useGlobalAgentStore.getState>["ref"];
  readonly ntpoBotRef: ReturnType<typeof useGlobalAgentStore.getState>["botRef"];
  readonly attentionByOwnerKey: ReadonlyMap<string, SidebarChildAttention>;
  readonly openSubagentOwnerKey: string | undefined;
  readonly localLastVisitedAtByKey: Readonly<Record<string, string | undefined>>;
  /** Settled state of the rows that last asked for attention, so settling one ends its wake. */
  readonly attentionHolds: SidebarPriorityHolds;
  readonly acknowledgedWakes: ReadonlySet<string>;
  /** ntpo bot's observation threads the list leaves out. */
  readonly hiddenBotThreadKeys: ReadonlySet<string>;
}

export function partitionSidebarThreads(input: SidebarThreadPartitionInput) {
  const {
    threads,
    scopedProjectKeys,
    serverConfigs,
    globalAgentRef,
    ntpoBotRef,
    attentionByOwnerKey,
    openSubagentOwnerKey,
    localLastVisitedAtByKey,
    attentionHolds,
    acknowledgedWakes,
    workingShelfEnabled,
    hiddenBotThreadKeys,
  } = input;
  const preciseNow = new Date().toISOString();
  const retainedArchivedKeys = new Set(attentionByOwnerKey.keys());
  if (openSubagentOwnerKey !== undefined) retainedArchivedKeys.add(openSubagentOwnerKey);
  const visible = withoutBotThreads(
    excludeGlobalAgentThreads(
      filterSidebarV2VisibleThreads(threads, scopedProjectKeys, retainedArchivedKeys),
      globalAgentRef,
      ntpoBotRef,
    ),
    hiddenBotThreadKeys,
  );
  const acknowledged = new Set(acknowledgedWakes);
  const wakes = wakesBeforeFold({
    threads: visible,
    now: preciseNow,
    holds: attentionHolds,
    acknowledged,
  });
  const capabilitiesOf = (id: EnvironmentId) => serverConfigs.get(id)?.environment.capabilities;
  const launchFold = foldLaunchedThreads({
    visible,
    all: threads,
    now: preciseNow,
    delegatedAttentionByKey: attentionByOwnerKey,
    unseen: foldedPriorityMember({
      now: preciseNow,
      localLastVisitedAtByKey,
      capabilitiesOf,
      wakes,
    }),
  });
  const foldedSectionByKey = foldedSections(launchFold.folded, capabilitiesOf, preciseNow);
  const inboxObservation = inboxReturns.observe(workingShelfEnabled ? threads : null);
  const wokeAtByThreadKey = new Map<string, string | null>();
  const attention: EnvironmentThreadShell[] = [];
  const attentionRanks = new Map<string, number>();
  const pinned: EnvironmentThreadShell[] = [];
  const active: EnvironmentThreadShell[] = [];
  const working: EnvironmentThreadShell[] = [];
  const inbox = (thread: EnvironmentThreadShell) =>
    belongsInSidebarWorkingShelf(thread, {
      enabled: workingShelfEnabled,
      isWorking: inboxObservation.isWorking,
    })
      ? working
      : active;
  const snoozed: EnvironmentThreadShell[] = [];
  const settled: EnvironmentThreadShell[] = [];
  for (const thread of launchFold.roots) {
    const capabilities = serverConfigs.get(thread.environmentId)?.environment.capabilities;
    const threadKey = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    const wokeAt = resolveSidebarWokeAtForRow({
      key: threadKey,
      rawWokeAt: threadWokeAt(thread, { now: preciseNow }),
      settledOverride: thread.settledOverride,
      heldSettledOverride: attentionHolds.has(threadKey)
        ? attentionHolds.get(threadKey)
        : undefined,
      acknowledged,
    });
    wokeAtByThreadKey.set(threadKey, wokeAt);
    const rank = liftedPriorityRank(
      resolveSidebarPriorityRank({
        thread,
        localLastVisitedAt: localLastVisitedAtByKey[threadKey],
        wokeAt,
        hasChildAttention: attentionByOwnerKey.has(threadKey),
      }),
      launchFold.liftByKey.get(threadKey),
    );
    if (rank !== null) {
      attentionRanks.set(threadKey, rank);
      attention.push(thread);
    }
    // Attention shows on the row and its project, so it never moves the row to another section.
    const section = resolveSidebarThreadSection({
      snoozed: capabilities?.threadSnooze === true && effectiveSnoozed(thread, { now: preciseNow }),
      settled: capabilities?.threadSettlement === true && thread.settledOverride === "settled",
      pinned: thread.pinnedAt != null,
      priority: false,
    });
    (section === "snoozed"
      ? snoozed
      : section === "settled"
        ? settled
        : section === "pinned"
          ? pinned
          : inbox(thread)
    ).push(thread);
  }
  return {
    pinnedThreads: sortPinnedThreadsForSidebar(pinned),
    activeThreads: workingShelfEnabled
      ? sortInboxThreadsByReturn(active, inboxObservation.returnedAt)
      : sortThreadsForSidebar(active),
    attentionThreads: sortPriorityThreadsForSidebar(attention, attentionRanks),
    workingThreads: sortWorkingThreadsBySend(working),
    // Soonest wake first: "what comes back next" is the shelf's question.
    snoozedThreads: snoozed.toSorted(
      (left, right) =>
        firstValidTimestampMs(left.snoozedUntil ?? null) -
        firstValidTimestampMs(right.snoozedUntil ?? null),
    ),
    settledThreads: sortSettledThreads(settled),
    visibleThreads: visible,
    launchFold,
    foldedSectionByKey,
    snoozeNow: preciseNow,
    wokeAtByThreadKey,
    acknowledgedWakes: acknowledged,
  };
}
