import { useAtomSet } from "@effect/atom-react";
import type { DesktopTmuxPane, ScopedThreadRef } from "@ntpo/contracts";

import { ProviderLogo } from "../chat/ProviderLogo";
import { ConnectAgentButton } from "../ConnectAgentButton";
import { useConnectedAgents } from "../quickChatAgents";
import { FlaskConicalIcon, MessageSquareIcon, TerminalIcon } from "../solar";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { readablePanes, useDeviceTasks } from "./deviceTasks";
import { fleetView } from "./fleetDevices";
import { serverStateText } from "./FleetTopologyNodes";
import {
  fleetPhaseSummary,
  programOf,
  type FleetTopologyServer,
  type FleetTopologyWorkItem,
} from "./fleetTopologyModel";
import {
  canOpenTerminalWorkspaces,
  useTerminalWorkspaceLauncher,
} from "./terminalWorkspaceRequest";
import { tmuxAgentDriver, tmuxContinueDescription, tmuxContinueLabel } from "./tmuxChatTakeover";
import { tmuxPaneTitle } from "./terminalWorkspacesStore";
import { TmuxTakeoverChoice } from "./TmuxTakeoverChoice";
import { useFleetServerChat } from "./useFleetServerChat";
import { useResumeTmuxInChat } from "./useResumeTmuxInChat";

/** The selected server in one line, with what can be opened on it. Selected work comes first. */
export function FleetTopologySelection({
  server,
  item,
  ko,
  onClear,
  onOpenThread,
  onOpenStudy,
}: {
  readonly server: FleetTopologyServer;
  readonly item: FleetTopologyWorkItem | undefined;
  readonly ko: boolean;
  readonly onClear: () => void;
  readonly onOpenThread?: ((ref: ScopedThreadRef) => void) | undefined;
  readonly onOpenStudy?: ((studyId: string) => void) | undefined;
}) {
  const { environmentId, sshAlias } = server;
  const { target, opening, chat, error } = useFleetServerChat({ environmentId, sshAlias, ko });
  const agents = useConnectedAgents(target);
  const { devices } = useDeviceTasks();
  const selectedPane =
    item?.paneKey !== undefined && sshAlias !== null
      ? readablePanes(devices.get(sshAlias))?.find((pane) => pane.key === item.paneKey)
      : undefined;
  const paneDriver = selectedPane ? tmuxAgentDriver(selectedPane) : null;
  const takeover = useResumeTmuxInChat({
    environmentId,
    sshAlias,
    serverLabel: server.label,
    linked: server.connectionState === "connected" && environmentId !== null,
    ko,
  });
  const launcher = useTerminalWorkspaceLauncher();
  const setView = useAtomSet(fleetView);

  function terminal(alias: string, pane: DesktopTmuxPane | undefined) {
    if (canOpenTerminalWorkspaces())
      launcher.openTerminal(
        pane === undefined
          ? {
              target: { alias, mode: "shell" },
              title: `${server.label} · ${ko ? "터미널" : "Terminal"}`,
            }
          : { target: { alias, mode: "attach", pane: pane.key }, title: tmuxPaneTitle(pane) },
      );
    else setView({ panel: "ssh", alias });
  }

  // A background job or an exited program has a log but no live pane to attach to.
  const attachable =
    selectedPane && !selectedPane.dead && !selectedPane.jobState ? selectedPane : undefined;
  const threadEnvironmentId = item?.environmentId ?? environmentId;
  const threadRef =
    item?.threadId !== undefined && threadEnvironmentId !== null
      ? { environmentId: threadEnvironmentId, threadId: item.threadId }
      : null;
  const studyId = item?.studyId;
  const primary =
    threadRef !== null && onOpenThread !== undefined
      ? "thread"
      : studyId !== undefined && onOpenStudy !== undefined
        ? "study"
        : attachable !== undefined
          ? "attach"
          : null;
  const canContinue = attachable !== undefined && paneDriver !== null && takeover.canContinue;
  const terminalLabel =
    attachable === undefined ? (ko ? "터미널" : "Terminal") : ko ? "이 창 열기" : "Attach pane";

  const summary = fleetPhaseSummary(server.phaseCounts, ko);
  const detail = item
    ? // Runs of one study share its title, so the condition tells them apart.
      [item.title, item.studyId === undefined ? undefined : item.detail]
    : [serverStateText(server, ko), summary];
  const chatDisabled = opening || server.connectionState === "offline";
  const terminalButton =
    sshAlias === null ? null : (
      <Button
        size="compact"
        variant={primary === "attach" ? "default" : "outline"}
        onClick={() => terminal(sshAlias, attachable)}
      >
        <TerminalIcon aria-hidden className="size-3.5" />
        {terminalLabel}
      </Button>
    );

  return (
    <div
      role="group"
      aria-label={ko ? "선택한 서버" : "Selected server"}
      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border bg-background px-4 py-2.5"
    >
      <p className="flex min-w-48 flex-1 items-baseline gap-2 text-sm">
        <span className="min-w-0 truncate font-medium">{server.label}</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground tabular-nums">
          {detail.filter(Boolean).join(" · ")}
        </span>
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        {primary === "thread" && threadRef !== null ? (
          <Button size="compact" onClick={() => onOpenThread?.(threadRef)}>
            <MessageSquareIcon aria-hidden className="size-3.5" />
            {item?.phase === "waiting"
              ? ko
                ? "답변 확인"
                : "Review request"
              : ko
                ? "대화 열기"
                : "Open chat"}
          </Button>
        ) : null}
        {primary === "study" && studyId !== undefined ? (
          <Button size="compact" onClick={() => onOpenStudy?.(studyId)}>
            <FlaskConicalIcon aria-hidden className="size-3.5" />
            {ko ? "연구 열기" : "Open study"}
          </Button>
        ) : null}
        {primary === "attach" ? terminalButton : null}
        {agents?.map(({ driver, name }) => {
          const label = ko ? `${name} 대화` : `${name} chat`;
          return (
            <Tooltip key={driver}>
              <TooltipTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="outline"
                    aria-label={label}
                    disabled={chatDisabled}
                    onClick={() => void chat(driver)}
                  />
                }
              >
                <ProviderLogo driver={driver} className="size-4" />
              </TooltipTrigger>
              <TooltipPopup>{label}</TooltipPopup>
            </Tooltip>
          );
        })}
        {agents?.length === 0 && target !== null ? (
          <ConnectAgentButton environmentId={target} ko={ko} />
        ) : null}
        {primary === "attach" ? null : terminalButton}
        {canContinue && attachable !== undefined ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  size="compact"
                  variant="ghost-muted"
                  disabled={takeover.resumingKey !== null}
                  aria-busy={takeover.resumingKey === attachable.key}
                  onClick={() => void takeover.resumePane(attachable)}
                >
                  <MessageSquareIcon aria-hidden className="size-3.5" />
                  {tmuxContinueLabel(takeover.continueMode, ko)}
                </Button>
              }
            />
            <TooltipPopup>
              {tmuxContinueDescription(takeover.continueMode, programOf(attachable.command), ko)}
            </TooltipPopup>
          </Tooltip>
        ) : null}
        <Button size="compact" variant="ghost-muted" onClick={onClear}>
          {ko ? "전체 보기" : "Show all"}
        </Button>
      </div>
      {error !== null ? (
        <p role="alert" className="w-full text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {takeover.error !== null ? (
        <p role="alert" className="w-full text-sm text-destructive">
          {takeover.error}
        </p>
      ) : null}
      {takeover.pendingChoice !== null ? (
        <div className="w-full">
          <TmuxTakeoverChoice
            choice={takeover.pendingChoice}
            ko={ko}
            onSelect={takeover.selectCandidate}
            onCancel={takeover.clearChoice}
          />
        </div>
      ) : null}
    </div>
  );
}
