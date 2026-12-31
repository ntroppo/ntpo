import type { EnvironmentServerConfig } from "@ntpo/client-runtime/connection";
import { foldedKeysIn } from "@ntpo/client-runtime/state/launch-fold";
import type { EnvironmentProject, EnvironmentThreadShell } from "@ntpo/client-runtime/state/models";
import { unloadedOlderSettledCount } from "@ntpo/client-runtime/state/threads";
import type { EnvironmentId } from "@ntpo/contracts";
import { useEffect, useState, useSyncExternalStore } from "react";

import { useGlobalAgentStore } from "../../globalAgentStore";
import { useNowMinute } from "../../hooks/useNowMinute";
import { homeProjectKey } from "../../research/home/homeProject";
import { useOlderSettledShelf } from "../../state/olderSettledShelf";
import { useUiStateStore } from "../../uiStateStore";
import { sameHolds, sameKeys } from "../Sidebar.equality";
import {
  isSidebarThreadWoke,
  publishSidebarPriorityCount,
  resolveThreadLastVisitedAt,
  useSnoozeWakeClock,
  type SidebarChildAttention,
  type SidebarPriorityHolds,
  type SidebarSection,
} from "../Sidebar.logic";
import {
  conversationState,
  conversationsOpenKey,
  EMPTY_CONVERSATIONS,
  groupProjectConversations,
  listsProject,
  SETTLED_INITIAL_COUNT,
  SETTLED_PAGE_COUNT,
} from "./projectConversations";
import { threadShellKey } from "./sidebarKeys";
import { inboxReturns, partitionSidebarThreads } from "./sidebarPartition";
import { useBotThreadKeys } from "./useBotThreadKeys";
import { useLaunchGroups } from "./useLaunchGroups";

const NO_LIMITS: ReadonlyMap<string, number> = new Map();

/** Every conversation under its project, and the order the open projects show them in. */
export function useSidebarThreads(input: {
  readonly projects: readonly EnvironmentProject[];
  readonly scopedProjectKeys: ReadonlySet<string> | null;
  readonly serverConfigs: ReadonlyMap<EnvironmentId, EnvironmentServerConfig>;
  readonly threads: readonly EnvironmentThreadShell[];
  readonly routeRowThreadKey: string | null;
  readonly departingThreadKey: string | null;
  readonly openSubagentOwnerKey: string | undefined;
  readonly attentionByOwnerKey: ReadonlyMap<string, SidebarChildAttention>;
}) {
  const { projects, scopedProjectKeys, serverConfigs, threads, routeRowThreadKey } = input;
  const globalAgentRef = useGlobalAgentStore((state) => state.ref);
  const ntpoBotRef = useGlobalAgentStore((state) => state.botRef);
  const localLastVisitedAtByKey = useUiStateStore((state) => state.threadLastVisitedAtById);
  const openByKey = useUiStateStore((state) => state.projectExpandedById);
  const botThreads = useBotThreadKeys();
  const [attentionHolds, setAttentionHolds] = useState<SidebarPriorityHolds>(() => new Map());
  const [acknowledgedWakes, setAcknowledgedWakes] = useState<ReadonlySet<string>>(() => new Set());
  const [settledLimits, setSettledLimits] = useState(NO_LIMITS);
  const inboxReturnsVersion = useSyncExternalStore(
    inboxReturns.subscribe,
    inboxReturns.getSnapshot,
  );
  const nowMinute = useNowMinute();
  // Minute-quantized clocks would delay second-precise snooze wakes by up to a minute.
  const snoozeWakeClock = useSnoozeWakeClock(threads);

  const partition = partitionSidebarThreads({
    threads,
    scopedProjectKeys,
    serverConfigs,
    globalAgentRef,
    ntpoBotRef,
    attentionByOwnerKey: input.attentionByOwnerKey,
    openSubagentOwnerKey: input.openSubagentOwnerKey,
    localLastVisitedAtByKey,
    attentionHolds,
    acknowledgedWakes,
    workingShelfEnabled: false,
    clockKey: `${nowMinute}:${snoozeWakeClock}:${inboxReturnsVersion}`,
    hiddenBotThreadKeys: botThreads.hidden,
  });
  if (!sameKeys(partition.acknowledgedWakes, acknowledgedWakes)) {
    setAcknowledgedWakes(partition.acknowledgedWakes);
  }
  const nextAttentionHolds: SidebarPriorityHolds = new Map(
    partition.attentionThreads.map((thread) => [threadShellKey(thread), thread.settledOverride]),
  );
  if (!sameHolds(nextAttentionHolds, attentionHolds)) setAttentionHolds(nextAttentionHolds);

  const { launchFold, foldedSectionByKey, wokeAtByThreadKey, attentionThreads } = partition;
  const launchGroups = useLaunchGroups(launchFold, routeRowThreadKey);
  // A folded open conversation keeps its top-level row listed, since that row holds it.
  const routeRootKey =
    routeRowThreadKey === null || routeRowThreadKey === input.departingThreadKey
      ? null
      : (launchGroups.ancestorKeys(routeRowThreadKey).at(-1) ?? routeRowThreadKey);
  const sections = [
    ["pinned", partition.pinnedThreads],
    ["active", partition.activeThreads],
    ["working", partition.workingThreads],
    ["snoozed", partition.snoozedThreads],
    ["settled", partition.settledThreads],
  ] as const satisfies readonly (readonly [SidebarSection, readonly EnvironmentThreadShell[]])[];
  const settledLimit = (projectKey: string) =>
    settledLimits.get(projectKey) ?? SETTLED_INITIAL_COUNT;
  const grouped = groupProjectConversations({
    sections,
    settledLimit,
    routeKey: routeRootKey,
    stateOf: (key, thread) => {
      const lastVisitedAt = resolveThreadLastVisitedAt(
        thread.lastVisitedAt,
        localLastVisitedAtByKey[key],
      );
      return conversationState(thread, {
        childAttention: input.attentionByOwnerKey.get(key),
        lift: launchFold.liftByKey.get(key),
        lastVisitedAt,
        woke: isSidebarThreadWoke(wokeAtByThreadKey.get(key) ?? null, lastVisitedAt),
      });
    },
  });
  // Reads counts only: a project whose conversations are all older than the client holds
  // must still be listed, so its rows can be loaded by opening it.
  const older = useOlderSettledShelf({
    scopes: [...serverConfigs.keys()].map((environmentId) => ({ environmentId, projectIds: null })),
    expanded: false,
    visibleCount: 0,
  });
  const conversationsByProject = new Map(grouped);
  for (const project of projects) {
    const key = homeProjectKey(project);
    if (!project.isScratch || conversationsByProject.has(key)) continue;
    const unloaded = unloadedOlderSettledCount({
      olderSettled: (environmentId) => older.environments.get(environmentId)?.older ?? null,
      scopes: [{ environmentId: project.environmentId, projectIds: [project.id] }],
      threads: partition.visibleThreads,
    });
    if (unloaded > 0) conversationsByProject.set(key, EMPTY_CONVERSATIONS);
  }

  const shownKeys = projects.flatMap((project) => {
    const key = homeProjectKey(project);
    const held = conversationsByProject.get(key);
    return held !== undefined &&
      openByKey[conversationsOpenKey(key)] === true &&
      listsProject(project, held)
      ? held.rows.map(({ thread }) => threadShellKey(thread))
      : [];
  });
  const sectionByThreadKey = new Map<string, SidebarSection>();
  for (const [section, list] of sections) {
    for (const thread of list) sectionByThreadKey.set(threadShellKey(thread), section);
  }
  // Folded rows keep their own section, so sweeps stop at a change in lifecycle.
  for (const [key, section] of foldedSectionByKey) sectionByThreadKey.set(key, section);
  // oxlint-disable-next-line ntpo/react-effect-budget -- The rail badge outlives this list and reads its count from a module store.
  useEffect(() => {
    publishSidebarPriorityCount(attentionThreads.length);
    return () => publishSidebarPriorityCount(null);
  }, [attentionThreads.length]);

  return {
    attentionThreads,
    conversationsByProject,
    foldedSectionByKey,
    launchFold,
    launchGroups,
    orderedThreadKeys: launchGroups.renderedOrder(shownKeys),
    sectionByThreadKey,
    settledLimit,
    settledThreadKeys: new Set([
      ...partition.settledThreads.map(threadShellKey),
      ...foldedKeysIn(foldedSectionByKey, "settled"),
    ]),
    showMoreSettled: (projectKey: string) =>
      setSettledLimits((current) =>
        new Map(current).set(
          projectKey,
          (current.get(projectKey) ?? SETTLED_INITIAL_COUNT) + SETTLED_PAGE_COUNT,
        ),
      ),
    snoozedThreadKeys: new Set([
      ...partition.snoozedThreads.map(threadShellKey),
      ...foldedKeysIn(foldedSectionByKey, "snoozed"),
    ]),
    snoozeNow: partition.snoozeNow,
    /** Every conversation the list knows, including those in folded projects. */
    threadByKey: new Map(
      [...launchFold.roots, ...launchFold.folded].map(
        (thread) => [threadShellKey(thread), thread] as const,
      ),
    ),
    visibleThreads: partition.visibleThreads,
    wokeAtByThreadKey,
  };
}
