import type { DesktopTmuxPane } from "@ntpo/contracts";
import { useState } from "react";
import { useRegisteredSshHosts } from "~/state/registeredSshHosts";
import { RefreshCwIcon, ServerIcon, TerminalIcon } from "../solar";
import { Button } from "../ui/button";
import { useDeviceTasks } from "./deviceTasks";
import type { TerminalTab, TerminalTarget } from "./deviceTerminalTabs";
import { tmuxPaneTitle } from "./terminalWorkspacesStore";

export function EmptyTerminalPane({
  ko,
  availableTabs,
  onPickTab,
  onOpenTarget,
}: {
  readonly ko: boolean;
  readonly availableTabs: readonly TerminalTab[];
  readonly onPickTab: (tabId: string) => void;
  readonly onOpenTarget: (target: TerminalTarget) => void;
}) {
  const ssh = useRegisteredSshHosts([]);
  const hosts = (ssh.data ?? []).map((host) => host.alias);
  const [selectedHost, setSelectedHost] = useState<string | null>(null);
  const activeHost =
    selectedHost && hosts.includes(selectedHost) ? selectedHost : (hosts[0] ?? null);
  const { devices, refresh } = useDeviceTasks();
  const device = activeHost ? devices.get(activeHost) : undefined;
  const panes: readonly DesktopTmuxPane[] =
    device?.kind === "list" ? device.panes.filter((pane) => !pane.dead && !pane.jobState) : [];
  const loading = device?.kind === "loading";

  return (
    <div className="scrollbar-gutter-both flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto p-4 text-xs">
      <div className="flex w-full max-w-xs flex-col gap-3">
        {availableTabs.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <p className="text-2xs font-semibold tracking-wider text-muted-foreground uppercase">
              {ko ? "열린 터미널 배치" : "Place open terminal"}
            </p>
            <div className="flex flex-col gap-1">
              {availableTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onPickTab(tab.id)}
                  className="flex items-center gap-2 rounded-md border border-border/70 bg-card/70 px-2.5 py-1.5 text-left hover:bg-muted"
                >
                  <TerminalIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                    {tab.title}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {hosts.length > 0 ? (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-2xs font-semibold tracking-wider text-muted-foreground uppercase">
                {ko ? "원격 서버 · tmux 세션" : "Remote host · tmux sessions"}
              </p>
              {activeHost ? (
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost-muted"
                  aria-label={ko ? "tmux 세션 새로고침" : "Refresh tmux sessions"}
                  disabled={loading}
                  onClick={() => void refresh(activeHost)}
                >
                  <RefreshCwIcon aria-hidden className={loading ? "animate-spin" : undefined} />
                </Button>
              ) : null}
            </div>

            <div className="flex flex-wrap gap-1">
              {hosts.map((alias) => (
                <Button
                  key={alias}
                  type="button"
                  size="compact"
                  variant={alias === activeHost ? "secondary" : "ghost"}
                  onClick={() => {
                    setSelectedHost(alias);
                    if (!devices.has(alias)) void refresh(alias);
                  }}
                >
                  <ServerIcon aria-hidden className="size-3.5" />
                  {alias}
                </Button>
              ))}
            </div>

            {activeHost ? (
              <div className="flex flex-col gap-1.5">
                {panes.map((pane) => (
                  <button
                    key={pane.key}
                    type="button"
                    onClick={() =>
                      onOpenTarget({
                        title: tmuxPaneTitle(pane),
                        target: { alias: activeHost, mode: "attach", pane: pane.key },
                      })
                    }
                    className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-card/70 px-2.5 py-1.5 text-left hover:bg-muted"
                  >
                    <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                      {pane.name}{" "}
                      <span className="font-mono text-muted-foreground">
                        {pane.window}.{pane.index}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-2xs text-muted-foreground">
                      {pane.command}
                    </span>
                  </button>
                ))}
                {!loading && panes.length === 0 && device?.kind === "list" ? (
                  <p className="text-2xs text-muted-foreground">
                    {ko ? "열려 있는 tmux 세션이 없어요." : "No active tmux sessions found."}
                  </p>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    onOpenTarget({
                      title: ko ? "터미널" : "Terminal",
                      target: { alias: activeHost, mode: "shell" },
                    })
                  }
                >
                  <TerminalIcon aria-hidden className="size-3.5" />
                  {ko ? `${activeHost} 새 터미널 시작` : `Start new session on ${activeHost}`}
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <p className="text-center text-muted-foreground">
            {ko
              ? "서버 현황에서 원격 서버를 추가하면 여기서 바로 분할 터미널을 열 수 있어요."
              : "Add a remote host in Servers to open split terminals here."}
          </p>
        )}
      </div>
    </div>
  );
}
