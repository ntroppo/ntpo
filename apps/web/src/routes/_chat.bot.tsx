import { useContext, useEffect } from "react";
import { botRosterGroups, decodeBotAttentionRequest } from "@ntpo/client-runtime/ntpoBot";
import { scopeThreadRef } from "@ntpo/client-runtime/environment";
import type { ChannelTaskId, EnvironmentId } from "@ntpo/contracts";
import { useGlobalAgentStore } from "../globalAgentStore";
import { useClientSettings } from "../hooks/useSettings";
import { NavigationHoldsPaused } from "../lib/navigationHolds";
import {
  resolveThreadDetailRef,
  useThreadShell,
  useThreadVisibleTurnItems,
} from "../state/entities";
import { NtpoBotAlertTask } from "../components/ntpoBot/NtpoBotAlertTask";
import { NtpoBotTaskPane } from "../components/ntpoBot/NtpoBotTaskPane";
import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";

import { validateBotTaskSearch } from "../components/ntpoBot/botTaskSearch";
import { NtpoBotChatView } from "../components/ntpoBot/NtpoBotChatView";
import { NtpoBotStepsProvider } from "../components/ntpoBot/NtpoBotStepsProvider";
import { NtpoBotChannelContext } from "../components/ntpoBot/ntpoBotChannelPort";
import { useLegacyGlobalAgentRoute } from "../components/ntpoBot/ntpoBotHooks";
import {
  NTPO_BOT_HOME_RESERVE_ROW_CLASS,
  NTPO_BOT_HOME_RESERVE_ROW_STYLE,
  NtpoBotChatCanHide,
  NtpoBotChatHidden,
  NtpoBotHomeDockedRegistry,
  useNtpoBotTaskBeside,
} from "../components/ntpoBot/ntpoBotLayout";
import {
  NtpoBotMainProfileContext,
  NtpoBotMemberContext,
  ntpoBotSearch,
  useNtpoBotMember,
} from "../components/ntpoBot/ntpoBotMemberContext";
import { useBotRoster } from "../components/ntpoBot/useBotRoster";
import { useBotManage } from "../components/ntpoBot/useBotManage";
import { useNtpoBotHomeSettings } from "../components/ntpoBot/useNtpoBotHome";
import { useNtpoBotSession } from "../components/ntpoBot/useNtpoBotSession";
import { useNewBotSlot } from "../components/ntpoBot/useNewBotSlot";
import { Button } from "../components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "../components/ui/empty";
import { SidebarInset } from "../components/ui/sidebar";
import { requestTaskFocusReturn, getTaskPaneFocus } from "../components/ntpoBot/taskPaneFocus";

function NtpoBotRouteView() {
  const port = useContext(NtpoBotChannelContext);
  return <NtpoBotRouteSession key={port ? "port" : "none"} />;
}

function NtpoBotRouteSession() {
  const {
    task,
    taskTitle,
    bot: botId,
    attentionEnvironment,
    attentionRequest,
    attentionDetail,
    attentionNative,
    attentionGeneration,
  } = Route.useSearch();
  const roster = useBotRoster();

  const created = useNewBotSlot(roster.environmentId).created;
  const member =
    botId === undefined
      ? null
      : (roster.bots?.find((bot) => bot.role === "member" && bot.botId === botId) ??
        created.find((bot) => bot.botId === botId) ??
        null);
  const main = botRosterGroups(roster.bots ?? []).main;

  const memberUnknown = botId !== undefined && member === null;
  const memberResolving = memberUnknown && (!roster.botsLoaded || roster.botsPending);
  const botRef = useGlobalAgentStore((state) => state.botRef);
  const ref = member
    ? scopeThreadRef(member.environmentId, member.sessionThreadId)
    : botId === undefined && botRef
      ? scopeThreadRef(botRef.environmentId, botRef.threadId)
      : null;
  const shell = useThreadShell(ref);
  const items = useThreadVisibleTurnItems(
    resolveThreadDetailRef(ref, { shellExists: shell !== null, waitForShell: true }),
  );
  const session = useNtpoBotSession(items, null, member);
  const homeSettings = useNtpoBotHomeSettings();
  const moveTarget = homeSettings.moveTarget;
  const legacyAgentRoute = useLegacyGlobalAgentRoute();
  const navigate = useNavigate();
  const bot =
    !memberUnknown && session.availability.kind === "ready" ? session.availability.bot : null;
  useEffect(() => {
    if (bot && (task === undefined || (!attentionEnvironment && !session.supportsTaskThreads)))
      void navigate({
        to: "/$environmentId/$threadId",
        params: { environmentId: bot.environmentId, threadId: bot.threadId },
        replace: true,
      });
  }, [bot, navigate, task, attentionEnvironment, session.supportsTaskThreads]);
  if (
    task &&
    attentionEnvironment &&
    (attentionDetail === "external" ||
      attentionNative !== undefined ||
      bot?.environmentId !== attentionEnvironment ||
      !session.supportsTaskThreads)
  )
    return (
      <NtpoBotAlertTask
        environmentId={attentionEnvironment}
        taskId={task}
        botId={botId}
        requestId={attentionRequest}
        request={decodeBotAttentionRequest(attentionNative)}
        generation={attentionGeneration}
      />
    );
  if (memberUnknown && !memberResolving) return <NtpoBotMemberMissing />;
  if (bot && task && session.supportsTaskThreads)
    return (
      <NtpoBotMainProfileContext value={main}>
        <NtpoBotMemberContext value={member}>
          <NtpoBotTaskRoute
            environmentId={bot.environmentId}
            session={session}
            taskId={task}
            taskTitle={taskTitle}
            attentionRequest={attentionRequest}
          />
        </NtpoBotMemberContext>
      </NtpoBotMainProfileContext>
    );
  return (
    <NtpoBotMainProfileContext value={main}>
      <NtpoBotMemberContext value={member}>
        <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
          <NtpoBotStepsProvider visibleTurnItems={items} environmentId={bot?.environmentId ?? null}>
            <NtpoBotChatView
              {...session}
              {...(memberResolving && roster.environmentId !== null
                ? {
                    availability: {
                      kind: "connecting" as const,
                      environmentId: roster.environmentId,
                    },
                  }
                : {})}
              environmentId={bot?.environmentId ?? null}
              legacyAgentRoute={legacyAgentRoute}
              homeMove={
                moveTarget
                  ? {
                      label: moveTarget.label,
                      busy: homeSettings.busy,
                      onMove: () => homeSettings.changeHome(moveTarget.environmentId),
                    }
                  : undefined
              }
              homeMoveError={homeSettings.error}
            />
          </NtpoBotStepsProvider>
        </SidebarInset>
      </NtpoBotMemberContext>
    </NtpoBotMainProfileContext>
  );
}

function NtpoBotMemberMissing() {
  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <Empty className="min-h-0 flex-1">
        <EmptyHeader className="max-w-md">
          <EmptyTitle>This bot isn't available</EmptyTitle>
          <EmptyDescription>It may belong to another account or server.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <div className="flex justify-center">
            <Button size="sm" variant="outline" render={<Link to="/bot" search={{}} />}>
              Open ntpo bot
            </Button>
          </div>
        </EmptyContent>
      </Empty>
    </SidebarInset>
  );
}

export function NtpoBotTaskRoute({
  environmentId,
  session,
  taskId,
  taskTitle,
  attentionRequest,
}: {
  environmentId: EnvironmentId;
  session: ReturnType<typeof useNtpoBotSession>;
  taskId: ChannelTaskId;
  taskTitle?: string | undefined;
  attentionRequest?: string | undefined;
}) {
  const taskFocus = getTaskPaneFocus();
  const besideChat = useClientSettings((settings) => settings.ntpoBotTaskThreadsBesideChat);
  const { beside, rowRef, onChatFocus, watchModalClose, registerHomeDocked } =
    useNtpoBotTaskBeside(besideChat);
  const navigate = useNavigate();
  const legacyAgentRoute = useLegacyGlobalAgentRoute();
  const member = useNtpoBotMember();
  const manage = useBotManage(environmentId);
  const memberDeleted = member?.state === "deleted";
  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <div
        ref={rowRef}
        className={`flex min-h-0 min-w-0 flex-1 ${NTPO_BOT_HOME_RESERVE_ROW_CLASS}`}
        style={NTPO_BOT_HOME_RESERVE_ROW_STYLE}
      >
        {}
        <div
          ref={beside ? undefined : watchModalClose}
          onFocus={onChatFocus}
          hidden={!beside}
          className="flex min-h-0 min-w-0 flex-1"
        >
          <NavigationHoldsPaused value={!beside}>
            <NtpoBotChatHidden value={!beside}>
              <NtpoBotChatCanHide value>
                <NtpoBotHomeDockedRegistry value={registerHomeDocked}>
                  <NtpoBotStepsProvider
                    visibleTurnItems={session.visibleTurnItems}
                    environmentId={memberDeleted ? null : environmentId}
                  >
                    <NtpoBotChatView
                      {...session}
                      environmentId={environmentId}
                      legacyAgentRoute={legacyAgentRoute}
                      removal={memberDeleted ? "deleted" : null}
                      onRestore={
                        memberDeleted && manage.canManage
                          ? () => void manage.restore(member)
                          : undefined
                      }
                    />
                  </NtpoBotStepsProvider>
                </NtpoBotHomeDockedRegistry>
              </NtpoBotChatCanHide>
            </NtpoBotChatHidden>
          </NavigationHoldsPaused>
        </div>
        <NtpoBotTaskPane
          narrow={!beside}
          environmentId={environmentId}
          session={session}
          taskId={taskId}
          taskTitle={taskTitle}
          attentionRequest={attentionRequest}
          onClose={() => {
            requestTaskFocusReturn(taskFocus);
            void navigate({ to: "/bot", search: ntpoBotSearch(member) });
          }}
        />
      </div>
    </SidebarInset>
  );
}

export const Route = createFileRoute("/_chat/bot")({
  beforeLoad: () => {
    if (!isNtpoFeatureEnabled("inAppBot")) throw redirect({ to: "/", replace: true });
  },
  validateSearch: validateBotTaskSearch,
  component: NtpoBotRouteView,
});
