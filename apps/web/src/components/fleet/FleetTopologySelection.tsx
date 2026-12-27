import { useAtomSet } from "@effect/atom-react";

import { ClaudeAI, OpenAI } from "../Icons";
import { MessageSquareIcon, TerminalIcon } from "../solar";
import { Button } from "../ui/button";
import { readablePanes, useDeviceTasks } from "./deviceTasks";
import { fleetView } from "./fleetDevices";
import { serverStateText } from "./FleetTopologyNodes";
import {
  fleetPhaseSummary,
  type FleetTopologyServer,
  type FleetTopologyWorkItem,
} from "./fleetTopologyModel";
import {
  canOpenTerminalWorkspaces,
  useTerminalWorkspaceLauncher,
} from "./terminalWorkspaceRequest";
import { tmuxAgentDriver, tmuxContinueLabel } from "./tmuxChatTakeover";
import { TmuxTakeoverChoice } from "./TmuxTakeoverChoice";
import { useFleetServerChat } from "./useFleetServerChat";
import { useResumeTmuxInChat } from "./useResumeTmuxInChat";

/** The selected server in one line, with what can be opened on it. */
export function FleetTopologySelection({
  server,
  item,
  ko,
  onClear,
}: {
  readonly server: FleetTopologyServer;
  readonly item: FleetTopologyWorkItem | undefined;
  readonly ko: boolean;
  readonly onClear: () => void;
}) {
  const { environmentId, sshAlias } = server;
  const { available, opening, chat, error } = useFleetServerChat({ environmentId, sshAlias, ko });
  const { devices } = useDeviceTasks();
  const selectedPane =
    item?.paneKey !== undefined && sshAlias !== null
      ? readablePanes(devices.get(sshAlias))?.find((pane) => pane.key === item.paneKey)
      : undefined;
  const paneDriver = selectedPane ? tmuxAgentDriver(selectedPane) : null;
  const takeover = useResumeTmuxInChat({
    environmentId,
    sshAlias,
    linked: server.connectionState === "connected" && environmentId !== null,
    ko,
  });
  const launcher = useTerminalWorkspaceLauncher();
  const setView = useAtomSet(fleetView);

  function terminal(alias: string) {
    if (canOpenTerminalWorkspaces())
      launcher.openTerminal({
        target: { alias, mode: "shell" },
        title: `${server.label} · ${ko ? "터미널" : "Terminal"}`,
      });
    else setView({ panel: "ssh", alias });
  }

  const summary = fleetPhaseSummary(server.phaseCounts, ko);
  const detail = item
    ? // Runs of one study share its title, so the condition tells them apart.
      [item.title, item.studyId === undefined ? undefined : item.detail]
    : [serverStateText(server, ko), summary];
  const chatDisabled = opening || server.connectionState === "offline";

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
        {selectedPane && paneDriver !== null && takeover.canContinue ? (
          <Button
            size="compact"
            variant="outline"
            disabled={takeover.resumingKey !== null}
            aria-busy={takeover.resumingKey === selectedPane.key}
            onClick={() => void takeover.resumePane(selectedPane)}
          >
            <MessageSquareIcon aria-hidden className="size-3.5" />
            {tmuxContinueLabel(takeover.continueMode, ko)}
          </Button>
        ) : null}
        {available ? (
          <>
            <Button size="compact" disabled={chatDisabled} onClick={() => void chat("claudeAgent")}>
              <ClaudeAI aria-hidden className="size-3.5" />
              {ko ? "Claude 대화" : "Claude chat"}
            </Button>
            <Button
              size="compact"
              variant="outline"
              disabled={chatDisabled}
              onClick={() => void chat("codex")}
            >
              <OpenAI aria-hidden className="size-3.5" />
              {ko ? "Codex 대화" : "Codex chat"}
            </Button>
          </>
        ) : null}
        {sshAlias !== null ? (
          <Button size="compact" variant="outline" onClick={() => terminal(sshAlias)}>
            <TerminalIcon aria-hidden className="size-3.5" />
            {ko ? "터미널" : "Terminal"}
          </Button>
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
