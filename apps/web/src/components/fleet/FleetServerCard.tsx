import { useAtomValue } from "@effect/atom-react";
import type { DesktopTmuxPane, EnvironmentId, ServerProvider } from "@ntpo/contracts";
import { useState, type ReactNode } from "react";

import type { QuickChatDriver } from "~/hooks/useOpenServerChat";
import { serverEnvironment } from "~/state/server";
import { AGENT_OPTIONS, serverChatLabel } from "../quickChatAgents";
import { ChevronDownIcon, EllipsisIcon, PlusIcon, TerminalIcon } from "../solar";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { readablePanes, useDeviceTasks } from "./deviceTasks";
import { useDeviceTerminalTabs } from "./deviceTerminalTabs";
import { FleetConnectionIcon } from "./FleetConnectionGlyph";
import { FleetThreadList } from "./FleetThreadList";
import { FleetTmux } from "./FleetTmux";
import type { FleetConnectionState } from "./fleetConnection";
import { serverConnection } from "./fleetServerList";
import { fleetPhaseSummary, type FleetGpuOptions, type FleetWorkPhase } from "./fleetTopologyModel";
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

const QUICK_CHAT_STORAGE_KEY_PREFIX = "ntpo.fleet.lastQuickChatDriver.";

function readLastQuickChatDriver(serverId: string): QuickChatDriver | null {
  try {
    const saved = window.localStorage.getItem(`${QUICK_CHAT_STORAGE_KEY_PREFIX}${serverId}`);
    const match = AGENT_OPTIONS.find((option) => option.driver === saved);
    if (match !== undefined) return match.driver;
  } catch {
    // Ignore storage access errors and fall back to the default agent.
  }
  return null;
}

function resolveDefaultQuickChatDriver(
  saved: QuickChatDriver | null,
  providers: ReadonlyArray<ServerProvider> | null | undefined,
): QuickChatDriver {
  if (!providers || providers.length === 0) return saved ?? "antigravity";
  const isEnabled = (driver: QuickChatDriver) =>
    providers.some((provider) => provider.driver === driver && provider.enabled);
  const isReady = (driver: QuickChatDriver) =>
    providers.some(
      (provider) => provider.driver === driver && provider.enabled && provider.status === "ready",
    );
  if (saved !== null && isEnabled(saved)) return saved;
  return (
    AGENT_OPTIONS.find((option) => isReady(option.driver))?.driver ??
    AGENT_OPTIONS.find((option) => isEnabled(option.driver))?.driver ??
    saved ??
    "antigravity"
  );
}

function writeLastQuickChatDriver(serverId: string, driver: QuickChatDriver): void {
  try {
    window.localStorage.setItem(`${QUICK_CHAT_STORAGE_KEY_PREFIX}${serverId}`, driver);
  } catch {
    // Ignore storage access errors.
  }
}

function ServerQuickChatSplitButton({
  serverId,
  label,
  environmentId,
  opening,
  ko,
  onChat,
}: {
  readonly serverId: string;
  readonly label: string;
  readonly environmentId: EnvironmentId;
  readonly opening: boolean;
  readonly ko: boolean;
  readonly onChat: (driver: QuickChatDriver) => void;
}) {
  const providers = useAtomValue(serverEnvironment.providersValueAtom(environmentId));
  const [trackedServerId, setTrackedServerId] = useState(serverId);
  const [savedDriver, setSavedDriver] = useState<QuickChatDriver | null>(() =>
    readLastQuickChatDriver(serverId),
  );
  if (serverId !== trackedServerId) {
    setTrackedServerId(serverId);
    setSavedDriver(readLastQuickChatDriver(serverId));
  }
  const selectedDriver = resolveDefaultQuickChatDriver(savedDriver, providers);
  const selectedAgent =
    AGENT_OPTIONS.find((option) => option.driver === selectedDriver) ?? AGENT_OPTIONS[0];
  if (selectedAgent === undefined) return null;
  const SelectedIcon = selectedAgent.Icon;
  const chooseAgent = (driver: QuickChatDriver) => {
    setSavedDriver(driver);
    writeLastQuickChatDriver(serverId, driver);
    onChat(driver);
  };
  return (
    <div className="inline-flex shrink-0 items-center overflow-hidden rounded-md bg-secondary">
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              size="compact"
              variant="secondary"
              aria-label={serverChatLabel(label, selectedAgent.name, ko)}
              disabled={opening}
              onClick={() => onChat(selectedAgent.driver)}
            >
              <PlusIcon aria-hidden className="size-3.5" />
              {ko ? "새 대화" : "New chat"}
            </Button>
          }
        />
        <TooltipPopup>
          {ko ? `${selectedAgent.name} 대화` : `${selectedAgent.name} chat`}
        </TooltipPopup>
      </Tooltip>
      <span aria-hidden className="h-3.5 w-px bg-border/80" />
      <Menu>
        <MenuTrigger
          render={
            <Button
              size="compact"
              variant="ghost-muted"
              aria-label={ko ? `${label} 에이전트 선택` : `Choose agent on ${label}`}
              disabled={opening}
            />
          }
        >
          <SelectedIcon aria-hidden className="size-3.5 @md:hidden" />
          <span className="hidden @md:inline">{selectedAgent.name}</span>
          <ChevronDownIcon aria-hidden className="size-3.5" />
        </MenuTrigger>
        <MenuPopup align="end">
          {AGENT_OPTIONS.map(({ driver, name, Icon }) => (
            <MenuItem key={driver} onClick={() => chooseAgent(driver)}>
              <Icon aria-hidden className="size-3.5" />
              {ko ? `${name} 대화` : `${name} chat`}
            </MenuItem>
          ))}
        </MenuPopup>
      </Menu>
    </div>
  );
}

/** A header action named by its icon and tooltip, since every server repeats it. */
function IconAction({
  label,
  tip,
  disabled = false,
  onClick,
  children,
}: {
  /** Names the server too, for a list of buttons read without the page. */
  readonly label: string;
  readonly tip: string;
  readonly disabled?: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-sm"
            variant="ghost-muted"
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipPopup>{tip}</TooltipPopup>
    </Tooltip>
  );
}

/** One server and all of its work: a header with what can be opened there, then flat rows. */
export function FleetServerCard({
  host,
  alias,
  savedState,
  phaseCounts,
  gpuOptions,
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
  readonly gpuOptions?: FleetGpuOptions | undefined;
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
  const takeover = useResumeTmuxInChat({
    environmentId,
    sshAlias: alias ?? null,
    serverLabel: label,
    linked,
    ko,
  });
  const connection = serverConnection(savedState, device);
  const connected = connection === "connected";
  const route = window.desktopBridge?.readTmux ? alias : undefined;

  const phases = phaseCounts ? fleetPhaseSummary(phaseCounts, ko) : "";
  // ntpo answers there, but the server's terminal sessions are still unknown.
  const sshUnread = connected && route !== undefined && !panes;
  const connectionName = sshUnread
    ? loading
      ? ko
        ? "SSH 연결 중"
        : "Connecting SSH"
      : ko
        ? "SSH 연결 안 됨"
        : "SSH not connected"
    : connectionNames[connection][ko ? 0 : 1];
  const own = ko ? "이 기기" : "This device";
  const summary = [
    host.local && label !== own ? own : null,
    host.via ? (ko ? `${host.via} 경유` : `via ${host.via}`) : null,
    phases,
    // Running work already says that the server answers.
    phases && (connected || connection === "unknown") ? null : connectionName,
  ].filter(Boolean);

  return (
    <section aria-label={label} className="border-t border-border py-3">
      <header className="flex items-center gap-2 px-1">
        <span aria-hidden className="flex size-4 shrink-0 items-center justify-center">
          {connection === "unknown" ? (
            <span className="size-2 rounded-full border border-muted-foreground" />
          ) : (
            <FleetConnectionIcon state={connection} />
          )}
        </span>
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2.5">
          <h3 className="max-w-full truncate text-sm font-semibold">{label}</h3>
          <span className="max-w-full truncate text-meta text-muted-foreground tabular-nums">
            {summary.join(" · ")}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {connected && server.available && server.target !== null ? (
            <ServerQuickChatSplitButton
              serverId={host.id}
              label={label}
              environmentId={server.target}
              opening={server.opening}
              ko={ko}
              onChat={(driver) => void server.chat(driver)}
            />
          ) : null}
          {connected && alias !== undefined && terminals ? (
            <IconAction
              label={ko ? `${label} 터미널 열기` : `Open terminal on ${label}`}
              tip={ko ? "터미널" : "Terminal"}
              onClick={() =>
                terminals.open({
                  target: { alias, mode: "shell" },
                  title: `${label} · ${ko ? "터미널" : "Terminal"}`,
                })
              }
            >
              <TerminalIcon aria-hidden className="size-3.5" />
            </IconAction>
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
          <Menu>
            <Tooltip>
              <TooltipTrigger
                render={
                  <MenuTrigger
                    render={<Button size="icon-sm" variant="ghost-muted" />}
                    aria-label={ko ? `${label} 더보기` : `More options for ${label}`}
                  />
                }
              >
                <EllipsisIcon aria-hidden />
              </TooltipTrigger>
              <TooltipPopup>{ko ? "더보기" : "More options"}</TooltipPopup>
            </Tooltip>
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
        </div>
      </header>
      <div className="mt-1 empty:hidden">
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
            gpuOptions={gpuOptions}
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
