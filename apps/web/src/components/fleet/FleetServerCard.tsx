import type { DesktopTmuxPane } from "@ntpo/contracts";
import type { ReactNode } from "react";

import { ClaudeAI, OpenAI } from "../Icons";
import { EllipsisIcon, TerminalIcon } from "../solar";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { readablePanes, useDeviceTasks } from "./deviceTasks";
import { useDeviceTerminalTabs } from "./deviceTerminalTabs";
import { FleetConnectionIcon } from "./FleetConnectionGlyph";
import { FleetThreadList } from "./FleetThreadList";
import { FleetTmux } from "./FleetTmux";
import type { FleetConnectionState } from "./fleetConnection";
import { fleetPhaseSummary, type FleetWorkPhase } from "./fleetTopologyModel";
import type { ExperimentHost } from "./groupFleetExperiments";
import { ObservationPin, useObservationPin } from "./ObservationPin";
import { TmuxTakeoverChoice } from "./TmuxTakeoverChoice";
import { useFleetServerChat } from "./useFleetServerChat";
import { useResumeTmuxInChat } from "./useResumeTmuxInChat";

const connectionNames: Record<FleetConnectionState, readonly [string, string]> = {
  connected: ["연결됨", "Connected"],
  connecting: ["연결 중", "Connecting"],
  reconnecting: ["다시 연결 중", "Reconnecting"],
  degraded: ["연결 불안정", "Degraded"],
  unreachable: ["접속 불가", "Unreachable"],
  offline: ["오프라인", "Offline"],
  stopped: ["중지됨", "Stopped"],
  attention: ["확인 필요", "Needs attention"],
  unknown: ["연결 확인", "Check connection"],
};

/** One server and all of its work: a header with what can be opened there, then flat rows. */
export function FleetServerCard({
  host,
  alias,
  savedState,
  phaseCounts,
  paneFilter,
  expandIdle,
  onSettings,
  ko,
  children,
}: {
  readonly host: Pick<
    ExperimentHost,
    "id" | "label" | "environmentId" | "local" | "via" | "threads"
  >;
  /** This device's SSH route to the server. */
  readonly alias: string | undefined;
  /** The state of the server's own ntpo connection. */
  readonly savedState: FleetConnectionState;
  /** All of the server's work, also what the current filter hides. */
  readonly phaseCounts: Record<FleetWorkPhase, number> | undefined;
  readonly paneFilter: (pane: DesktopTmuxPane) => boolean;
  readonly expandIdle: boolean;
  readonly onSettings: () => void;
  readonly ko: boolean;
  /** Study runs. */
  readonly children: ReactNode;
}) {
  const { devices, refresh, disconnect } = useDeviceTasks();
  const tabs = useDeviceTerminalTabs();
  const terminals = window.desktopBridge?.openDeviceTerminal ? tabs : null;
  const { label, environmentId } = host;
  const server = useFleetServerChat({ environmentId, sshAlias: alias ?? null, ko });
  const pin = useObservationPin(alias, ko);

  const device = alias === undefined ? undefined : devices.get(alias);
  const panes = readablePanes(device);
  const loading = device?.kind === "loading";
  const linked = savedState === "connected";
  const takeover = useResumeTmuxInChat({ environmentId, sshAlias: alias ?? null, linked, ko });
  const connection =
    linked || panes ? "connected" : loading && savedState === "unknown" ? "connecting" : savedState;
  const connected = connection === "connected";
  const route = window.desktopBridge?.readTmux ? alias : undefined;

  const phases = phaseCounts ? fleetPhaseSummary(phaseCounts, ko) : "";
  const connectionName = connectionNames[connection][ko ? 0 : 1];
  const own = ko ? "이 기기" : "This device";
  const summary = [
    host.local && label !== own ? own : null,
    host.via ? (ko ? `${host.via} 경유` : `via ${host.via}`) : null,
    phases,
    // Running work already says that the server answers.
    phases && (connected || connection === "unknown") ? null : connectionName,
  ].filter(Boolean);

  return (
    <section
      aria-label={label}
      className="@container/server overflow-hidden rounded-xl border border-border bg-card text-card-foreground"
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
        <div className="flex min-w-40 flex-1 items-center gap-2.5">
          <span aria-hidden className="flex size-4 shrink-0 items-center justify-center">
            {connection === "unknown" ? (
              <span className="size-2 rounded-full border border-muted-foreground" />
            ) : (
              <FleetConnectionIcon state={connection} />
            )}
          </span>
          <h3 className="min-w-0 truncate text-sm font-semibold">{label}</h3>
          <span className="min-w-0 flex-1 truncate text-meta text-muted-foreground tabular-nums">
            {summary.join(" · ")}
          </span>
        </div>
        {/* On a narrow card the actions take their own line, so the menu stays beside the name. */}
        <div className="order-last flex w-full flex-wrap items-center gap-1 empty:hidden @xl/server:order-none @xl/server:w-auto">
          {connected && server.available ? (
            <>
              <Button
                size="compact"
                variant="outline"
                disabled={server.opening}
                aria-label={ko ? `${label} Claude 대화 시작` : `Start Claude chat on ${label}`}
                onClick={() => void server.chat("claudeAgent")}
              >
                <ClaudeAI aria-hidden className="size-3.5" />
                {ko ? "Claude 대화" : "Claude chat"}
              </Button>
              <Button
                size="compact"
                variant="outline"
                disabled={server.opening}
                aria-label={ko ? `${label} Codex 대화 시작` : `Start Codex chat on ${label}`}
                onClick={() => void server.chat("codex")}
              >
                <OpenAI aria-hidden className="size-3.5" />
                {ko ? "Codex 대화" : "Codex chat"}
              </Button>
            </>
          ) : null}
          {connected && alias !== undefined && terminals ? (
            <Button
              size="compact"
              variant="ghost-muted"
              aria-label={ko ? `${label} 터미널 열기` : `Open terminal on ${label}`}
              onClick={() =>
                terminals.open({
                  target: { alias, mode: "shell" },
                  title: `${label} · ${ko ? "터미널" : "Terminal"}`,
                })
              }
            >
              <TerminalIcon aria-hidden className="size-3.5" />
              {ko ? "터미널" : "Terminal"}
            </Button>
          ) : null}
          {route !== undefined && !connected ? (
            <Button
              size="compact"
              variant="outline"
              aria-busy={loading}
              disabled={loading}
              onClick={() => void refresh(route)}
            >
              {ko ? "기기 연결" : "Connect device"}
            </Button>
          ) : null}
        </div>
        <Menu>
          <MenuTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost-muted"
                aria-label={ko ? `${label} 더보기` : `More options for ${label}`}
              />
            }
          >
            <EllipsisIcon aria-hidden />
          </MenuTrigger>
          <MenuPopup align="end">
            {route !== undefined && panes ? (
              <>
                {terminals ? (
                  <MenuItem
                    disabled={loading}
                    onClick={() =>
                      terminals.open({
                        target: { alias: route, mode: "task" },
                        title: ko ? "새 작업" : "New task",
                      })
                    }
                  >
                    {ko ? "백그라운드 작업" : "Background task"}
                  </MenuItem>
                ) : null}
                <MenuItem disabled={loading} onClick={() => void refresh(route)}>
                  {ko ? "새로고침" : "Refresh"}
                </MenuItem>
                {pin.available ? (
                  <MenuItem onClick={pin.open}>
                    {ko ? "프로젝트에 연결" : "Link to project"}
                  </MenuItem>
                ) : null}
                <MenuSeparator />
              </>
            ) : null}
            <MenuItem onClick={onSettings}>{ko ? "연결 설정" : "Connection settings"}</MenuItem>
            {route !== undefined && device ? (
              <MenuItem
                disabled={loading}
                onClick={() => {
                  disconnect(route);
                  terminals?.disconnect(route);
                  pin.close();
                }}
              >
                {/* The server's own ntpo connection stays, so only the SSH side is named. */}
                {linked
                  ? ko
                    ? "SSH 연결 해제"
                    : "Disconnect SSH"
                  : ko
                    ? "연결 해제"
                    : "Disconnect"}
              </MenuItem>
            ) : null}
          </MenuPopup>
        </Menu>
      </header>
      <div className="divide-y divide-border/60 border-t border-border/70 empty:hidden">
        {server.error !== null ? (
          <p role="alert" className="px-4 py-2.5 text-sm text-destructive-foreground">
            {server.error}
          </p>
        ) : null}
        {takeover.error !== null ? (
          <p role="alert" className="px-4 py-2.5 text-sm text-destructive-foreground">
            {takeover.error}
          </p>
        ) : null}
        {takeover.pendingChoice !== null ? (
          <div className="px-4 py-2.5">
            <TmuxTakeoverChoice
              choice={takeover.pendingChoice}
              ko={ko}
              onSelect={takeover.selectCandidate}
              onCancel={takeover.clearChoice}
            />
          </div>
        ) : null}
        {alias !== undefined && panes && pin.shown ? (
          <div className="px-4 py-2.5">
            <ObservationPin pin={pin} alias={alias} panes={panes.filter((p) => !p.dead)} ko={ko} />
          </div>
        ) : null}
        {host.threads.length > 0 ? (
          <div className="px-2 py-1">
            <FleetThreadList threads={host.threads} korean={ko} />
          </div>
        ) : null}
        {children}
        {route !== undefined ? (
          <FleetTmux
            ko={ko}
            secondary
            expandIdle={expandIdle}
            paneFilter={paneFilter}
            aliases={[route]}
            onContinueInChat={
              takeover.canContinue ? (pane) => void takeover.resumePane(pane) : undefined
            }
            continueMode={takeover.continueMode}
            resumingKey={takeover.resumingKey}
          />
        ) : null}
        {route !== undefined && linked && !panes ? (
          <div className="px-2 py-1.5">
            <Button
              size="compact"
              variant="ghost-muted"
              aria-busy={loading}
              disabled={loading}
              onClick={() => void refresh(route)}
            >
              {ko ? "작업 보기" : "View tasks"}
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
