import { useEffect } from "react";
import { scopeThreadRef } from "@ntpo/client-runtime/environment";
import {
  botRoster,
  botRosterGroups,
  ntpoBotNewestTaskChips,
  ntpoBotTurnsWaiting,
} from "@ntpo/client-runtime/ntpoBot";
import type { BotId, BotRemoteWork, EnvironmentId, ThreadId } from "@ntpo/contracts";
import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";
import { useGlobalAgentStore } from "~/globalAgentStore";
import { useTimelineVisibleTurnItems } from "~/state/entities";
import { useEnvironment } from "~/state/environments";
import { channelEnvironment } from "~/state/channels";
import { useEnvironmentQuery } from "~/state/query";
import { syncNtpoBotMemberThreads, useNtpoBotEnabled } from "./useNtpoBotSession";

const NO_REMOTE_WORK: ReadonlyArray<BotRemoteWork> = [];

/**
 * One bot's task threads, main when botId is null. The list is read again when channel records
 * in that bot's conversation change, so a member's work follows its own chat.
 */
export function useBotThreads(
  environmentId: EnvironmentId | null,
  bot: { readonly botId: BotId; readonly threadId: ThreadId } | null,
) {
  const presentation = useEnvironment(environmentId);
  const capabilities = presentation?.serverConfig?.environment.capabilities;
  const connected = presentation?.connection.phase === "connected";
  const supported =
    connected &&
    environmentId !== null &&
    capabilities?.ntpoBotTaskThreads === true &&
    (bot === null || capabilities.ntpoBotMembers === true);
  const threads = useEnvironmentQuery(
    supported
      ? channelEnvironment.listBotThreads({
          environmentId,
          input: bot === null ? {} : { botId: bot.botId },
        })
      : null,
  );
  const botRef = useGlobalAgentStore((state) => state.botRef);
  const watchedThreadId =
    bot?.threadId ?? (botRef?.environmentId === environmentId ? botRef?.threadId : undefined);
  // The conversation is read whether or not the server lists task threads: a question the bot
  // asked in its own turn shows only there. These items hold while only a reply's text streams,
  // so a token re-renders no reader of this list and rescans nothing below.
  const items = useTimelineVisibleTurnItems(
    watchedThreadId && environmentId !== null
      ? scopeThreadRef(environmentId, watchedThreadId)
      : null,
  );
  const revision = items
    .filter(
      ({ item }) =>
        (item.type === "notification" && item.ledgerTask !== undefined) ||
        ((item.type === "user_message" || item.type === "assistant_message") &&
          item.channel !== undefined),
    )
    .map(({ sourceItemId, item }) => `${sourceItemId}:${item.updatedAt}`)
    .join("|");
  const refreshThreads = threads.refresh;
  // oxlint-disable-next-line ntpo/react-effect-budget -- Refresh the bot's task list when its channel timeline records change.
  useEffect(() => {
    if (supported && watchedThreadId && revision !== undefined) refreshThreads();
  }, [supported, watchedThreadId, revision, refreshThreads]);
  return {
    rows: threads.data?.rows ?? [],
    followedThreads:
      connected && capabilities?.ntpoBotThreadFollows === true
        ? threads.data?.followedThreads
        : undefined,
    workRevision: threads.data,
    supportsSnooze: connected && capabilities?.ntpoBotTaskSnooze === true,
    mainMessageCount: threads.data?.mainMessageCount ?? 0,
    /** Threads the bot launched on other machines; none from servers before this list. */
    remoteWork: threads.data?.remoteWork ?? NO_REMOTE_WORK,
    supported,
    loaded: threads.isSuccess,
    /** A read has succeeded; rows stay the last successful list while a refresh runs or fails. */
    established: threads.data !== null,
    pending: threads.isPending,
    failed: threads.error !== null,
    failure: threads.failure,
    /** The bot's own turns asking a question in its chat, which the rows never list. */
    turnsWaiting: ntpoBotTurnsWaiting(items),
    /** Each task's newest chip in the conversation: what its worker asks, which rows leave out. */
    chips: ntpoBotNewestTaskChips(items),
    refresh: threads.refresh,
  };
}

export function useBotRoster() {
  const { environment } = useNtpoBotEnabled();
  const environmentId = environment?.environmentId ?? null;
  const presentation = useEnvironment(environmentId);
  const capabilities = presentation?.serverConfig?.environment.capabilities;
  const connected = presentation?.connection.phase === "connected";
  const supportsMembers = connected && capabilities?.ntpoBotMembers === true;
  const profiles = useEnvironmentQuery(
    connected && environmentId !== null && capabilities?.ntpoBotProfiles === true
      ? channelEnvironment.listBots({
          environmentId,
          input: supportsMembers ? { includeDeleted: true } : {},
        })
      : null,
  );
  const threads = useBotThreads(environmentId, null);
  const slack = useEnvironmentQuery(
    isNtpoFeatureEnabled("botChannels") &&
      connected &&
      environmentId !== null &&
      capabilities?.slackChannel === true
      ? channelEnvironment.slackSettings({ environmentId, input: {} })
      : null,
  );
  const bots = profiles.data?.bots;
  // oxlint-disable-next-line ntpo/react-effect-budget -- Keep the environment's send queue to the members the roster lists as active.
  useEffect(() => {
    if (environmentId !== null && supportsMembers && bots !== undefined)
      syncNtpoBotMemberThreads(environmentId, bots);
  }, [environmentId, supportsMembers, bots]);
  return {
    environmentId,
    supportsMembers,
    bots,
    botsLoaded: profiles.isSuccess,
    botsPending: profiles.isPending,
    /** Why the last list read failed; `bots` keeps the read before it. */
    botsError: profiles.error,
    retryBots: profiles.refresh,
    roster: botRoster({ supportsProfiles: capabilities?.ntpoBotProfiles === true, bots }),
    groups: botRosterGroups(bots ?? []),
    rows: threads.rows,
    rowsLoaded: threads.loaded,
    refresh: threads.refresh,
    slackEnabled: slack.data?.some((connection) => connection.enabled) === true,
  };
}
