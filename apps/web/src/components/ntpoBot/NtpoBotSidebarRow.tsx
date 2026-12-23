import { useGT } from "gt-react";
import {
  buildNtpoBotTimeline,
  ntpoBotConversationPreview,
  ntpoBotItemReaders,
  type NtpoBotConversationPreview,
  type NtpoBotRef,
} from "@ntpo/client-runtime/ntpoBot";
import { scopeThreadRef, scopedThreadKey } from "@ntpo/client-runtime/environment";
import { BotId, type BotProfile, type EnvironmentId } from "@ntpo/contracts";
import { Link, useLocation, useParams } from "@tanstack/react-router";
import { useContext } from "react";

import { NTPO_BOT_PATH, isNtpoBotRoute } from "~/globalAgentRoute";
import { useGlobalAgentStore } from "~/globalAgentStore";
import { resolveThreadRouteTarget } from "~/threadRoutes";
import { useUiStateStore } from "~/uiStateStore";
import {
  resolveThreadDetailRef,
  useThreadShell,
  useThreadVisibleTurnItems,
} from "~/state/entities";

import { botPreviewTooltip, CompactBotList, NtpoBotSidebarLabel } from "./NtpoBotSidebarLabel";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { Badge } from "../ui/badge";
import {
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "../ui/sidebar";
import { NtpoBotMainAvatar } from "./NtpoBotAvatar";
import { useNtpoBotEnabled } from "./useNtpoBotSession";
import { NtpoBotChannelContext } from "./ntpoBotChannelPort";
import { NtpoBotMainMenu } from "./NtpoBotMemberRows";
import { useNtpoBotComputerReadable } from "./useNtpoBotComputerReadable";
import { useNtpoBotSidebarWaiting } from "./useNtpoBotWaitingCount";
import { NtpoBotRowSignals, NtpoBotWaitingMark } from "./NtpoBotRowSignals";
import { useNtpoBotReadMenu } from "./useNtpoBotReadMenu";
import { useBotThreads } from "./useBotRoster";

type NtpoBotReadMenuProps = ReturnType<typeof useNtpoBotReadMenu>;

export function NtpoBotSidebarRow({
  name = "ntpo bot",
  slackEnabled = false,
  main = null,
}: { name?: string; slackEnabled?: boolean; main?: BotProfile | null } = {}) {
  const port = useContext(NtpoBotChannelContext);
  const { enabled } = useNtpoBotEnabled();
  return enabled ? (
    <NtpoBotSidebarObserver
      key={port ? "port" : "none"}
      name={name}
      slackEnabled={slackEnabled}
      main={main}
    />
  ) : null;
}

function NtpoBotSidebarObserver({
  name,
  slackEnabled,
  main,
}: {
  name: string;
  slackEnabled: boolean;
  main: BotProfile | null;
}) {
  const waiting = useNtpoBotSidebarWaiting();
  const botRef = useGlobalAgentStore((state) => state.botRef);

  const readable = useNtpoBotComputerReadable(botRef?.environmentId ?? null) || botRef === null;
  const count = readable ? waiting.count : undefined;
  const readMenu = useNtpoBotReadMenu(count, name, { holdsNewBotOpen: true });
  const pathname = useLocation({ select: (location) => location.pathname });
  const task = useLocation({
    select: (location) => (location.search as { task?: string } | undefined)?.task,
  });
  const params = useParams({ strict: false });
  const active =
    task === undefined && isNtpoBotRoute(pathname, resolveThreadRouteTarget(params), botRef);
  const { isMobile, setOpenMobile } = useSidebar();
  const threadRef = botRef ? scopeThreadRef(botRef.environmentId, botRef.threadId) : null;
  const shell = useThreadShell(threadRef);
  const handleClick = () => {
    if (isMobile) setOpenMobile(false);
  };
  return (
    <SidebarGroup className="z-1 -mb-2 -mt-1">
      <SidebarMenu>
        <SidebarMenuItem>
          {botRef && readable && shell?.lastVisitedAt !== undefined ? (
            <NtpoBotSidebarPreview
              key={`${botRef.environmentId}:${botRef.threadId}`}
              name={name}
              avatar={main?.avatar ?? null}
              slackEnabled={slackEnabled}
              botRef={botRef}
              active={active}
              count={count}
              waiting={waiting}
              onClick={handleClick}
              readMenu={readMenu}
            />
          ) : (
            <NtpoBotConversationRow
              name={name}
              avatar={main?.avatar ?? null}
              slackEnabled={slackEnabled}
              active={active}
              count={count}
              waiting={waiting}
              onClick={handleClick}
              readMenu={readMenu}
              preview={null}
              at={readable ? (shell?.updatedAt ?? null) : null}
              readable={readable}
            />
          )}
          {main ? <NtpoBotMainMenu environmentId={main.environmentId} main={main} /> : null}
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarGroup>
  );
}

function NtpoBotSidebarPreview({
  name,
  avatar,
  slackEnabled,
  botRef,
  active,
  count,
  waiting,
  onClick,
  readMenu,
}: {
  name: string;
  avatar: string | null;
  slackEnabled: boolean;
  botRef: NtpoBotRef;
  active: boolean;
  count: number | undefined;
  waiting: {
    environmentId: EnvironmentId | null;
    governed: boolean;
    count: number | undefined;
    state: "ready" | "pending" | "unavailable";
  };
  onClick: () => void;
  readMenu: NtpoBotReadMenuProps;
}) {
  const threadRef = scopeThreadRef(botRef.environmentId, botRef.threadId);
  const shell = useThreadShell(threadRef);
  const items = useThreadVisibleTurnItems(
    resolveThreadDetailRef(threadRef, { shellExists: shell !== null, waitForShell: true }),
  );
  const localLastVisitedAt = useUiStateStore(
    (state) => state.threadLastVisitedAtById[scopedThreadKey(threadRef)],
  );

  const work = useBotThreads(botRef.environmentId, null);
  const rows = buildNtpoBotTimeline({
    visibleTurnItems: items,
    pendingInputs: [],
    readers: ntpoBotItemReaders,
    taskId: null,
    knownTaskIds: work.rows.flatMap((row) => (row.kind === "task" ? [row.task.taskId] : [])),
    conversationOnly: work.supported,
    answerReferences: true,
  });
  const preview = ntpoBotConversationPreview({
    rows,
    lastVisitedAt: resolveThreadLastVisitedAt(shell?.lastVisitedAt, localLastVisitedAt),
    active,
  });
  return (
    <NtpoBotConversationRow
      name={name}
      avatar={avatar}
      slackEnabled={slackEnabled}
      active={active}
      count={count}
      waiting={waiting}
      onClick={onClick}
      readMenu={readMenu}
      preview={preview}
      at={preview?.at ?? shell?.updatedAt ?? null}
      readable
    />
  );
}

function NtpoBotConversationRow({
  name,
  avatar,
  slackEnabled,
  active,
  count,
  waiting,
  onClick,
  readMenu,
  preview,
  at,
  readable,
}: {
  name: string;
  avatar: string | null;
  slackEnabled: boolean;
  active: boolean;
  count: number | undefined;
  waiting: {
    environmentId: EnvironmentId | null;
    governed: boolean;
    count: number | undefined;
    state: "ready" | "pending" | "unavailable";
  };
  onClick: () => void;
  readMenu: NtpoBotReadMenuProps;
  preview: NtpoBotConversationPreview | null;
  at: string | null;

  readable: boolean;
}) {
  const compact = useContext(CompactBotList);
  const gt = useGT();
  return (
    <SidebarMenuButton
      size={compact ? "default" : "lg"}
      {...(compact && { tooltip: botPreviewTooltip(name, preview?.text ?? undefined) })}
      className="group/bot-row relative gap-2.5 rounded-md"
      isActive={active}
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      {...readMenu}
      render={<Link to={NTPO_BOT_PATH} />}
    >
      {preview?.unread && (
        <span aria-hidden className="absolute left-1 top-1 size-2 rounded-full bg-info" />
      )}
      <NtpoBotMainAvatar
        size={compact ? "sm" : "md"}
        place="list"
        surface="sidebar"
        emoji={avatar}
        countInLabel
        waitingOverride={waiting.governed ? (count ?? null) : undefined}
      />
      <NtpoBotSidebarLabel
        compact={compact}
        name={name}
        at={at}
        unread={!!preview?.unread}
        signals={
          <>
            {readable && (
              <NtpoBotRowSignals
                environmentId={waiting.environmentId}
                botId={BotId.make("main")}
                governed={waiting.governed}
                waiting={count}
                waitingState={waiting.state}
              />
            )}
            <NtpoBotWaitingMark count={count} />
          </>
        }
        badges={
          <>
            <Badge variant="secondary">{gt("Main")}</Badge>
            {readable && slackEnabled && <Badge variant="secondary">Slack</Badge>}
          </>
        }
        preview={preview?.text ?? null}
      />
    </SidebarMenuButton>
  );
}
