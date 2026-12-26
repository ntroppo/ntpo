import { useAtomSet } from "@effect/atom-react";
import { useState } from "react";

import { useOpenServerChat, type QuickChatDriver } from "~/hooks/useOpenServerChat";
import { usePrimaryEnvironmentId } from "~/state/environments";

import { ClaudeAI, OpenAI } from "../Icons";
import { TerminalIcon } from "../solar";
import { Button } from "../ui/button";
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
  const { openServerChat, opening } = useOpenServerChat();
  const launcher = useTerminalWorkspaceLauncher();
  const setView = useAtomSet(fleetView);
  const primary = usePrimaryEnvironmentId();
  const [failed, setFailed] = useState(false);
  const { sshAlias } = server;
  // A server without its own ntpo is reached over SSH by an agent on this device.
  const overSsh = server.environmentId === null && sshAlias !== null;
  const environmentId = server.environmentId ?? (overSsh ? primary : null);

  async function chat(driver: QuickChatDriver) {
    if (environmentId === null) return;
    setFailed(false);
    try {
      const opened = await openServerChat({
        environmentId,
        driver,
        ...(overSsh
          ? {
              initialPrompt: ko
                ? `SSH 서버 ${sshAlias}에 접속해서 작업해 주세요.\n`
                : `Work on the SSH server ${sshAlias}.\n`,
            }
          : {}),
      });
      if (!opened) setFailed(true);
    } catch {
      setFailed(true);
    }
  }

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
        {environmentId !== null ? (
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
      {failed ? (
        <p role="alert" className="w-full text-sm text-destructive">
          {ko
            ? "대화를 열지 못했어요. 서버 연결을 확인하고 다시 시도해 주세요."
            : "Could not open the chat. Check the server connection and try again."}
        </p>
      ) : null}
    </div>
  );
}
