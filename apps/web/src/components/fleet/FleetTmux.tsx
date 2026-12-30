import type { DesktopBridge, DesktopTmuxPane, DesktopTmuxResult } from "@ntpo/contracts";
import { useAutoConnectSshDevices } from "~/state/registeredSshHosts";
import { connectsByItself, readablePanes, useDeviceTasks } from "./deviceTasks";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { ChoiceSelect } from "../ui/choice-select";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  EllipsisIcon,
  PlusIcon,
  ServerIcon,
  TerminalIcon,
  RefreshCwIcon,
  SettingsIcon,
} from "../solar";
import { useDeviceTerminalTabs } from "./deviceTerminalTabs";
import { deviceTerminalErrors as errors } from "./deviceTerminalErrors";
import { ObservationPin, useObservationPin } from "./ObservationPin";
import { TmuxSessions, type PaneLog } from "./TmuxSessions";
import type { FleetGpuOptions } from "./fleetTopologyModel";
import type { TmuxContinueMode } from "./tmuxChatTakeover";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
type Read = NonNullable<DesktopBridge["readTmux"]>;
/**
 * One device's tmux panes. On its own it brings a heading and connection controls; `secondary`
 * leaves those to the server card around it and lists only the panes.
 */
export function FleetTmux({
  ko,
  aliases,
  heading,
  settings,
  secondary = false,
  expandIdle = false,
  gpuOptions,
  paneFilter,
  onContinueInChat,
  continueMode,
  resumingKey,
}: {
  ko: boolean;
  aliases: readonly string[];
  heading?: ReactNode;
  settings?: (() => void) | undefined;
  secondary?: boolean;
  expandIdle?: boolean;
  gpuOptions?: FleetGpuOptions | undefined;
  paneFilter?: ((pane: DesktopTmuxPane) => boolean) | undefined;
  onContinueInChat?: ((pane: DesktopTmuxPane) => void) | undefined;
  continueMode?: TmuxContinueMode | undefined;
  resumingKey?: string | null | undefined;
}) {
  const [selected, choose] = useState("");
  const target = aliases.includes(selected) ? selected : aliases[0];
  const read = window.desktopBridge?.readTmux;
  if (!read || !target) {
    if (!heading) return null;
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {heading}
        {settings && (
          <Button size="compact" variant="ghost-muted" onClick={settings}>
            {ko ? "연결 설정" : "Connection settings"}
          </Button>
        )}
      </div>
    );
  }
  const list = (
    <PaneList
      key={target}
      heading={heading}
      settings={settings}
      paneFilter={paneFilter}
      secondary={secondary}
      expandIdle={expandIdle}
      gpuOptions={gpuOptions}
      ko={ko}
      hosts={aliases}
      target={target}
      choose={choose}
      read={read}
      onContinueInChat={onContinueInChat}
      continueMode={continueMode}
      resumingKey={resumingKey}
    />
  );
  return secondary ? list : <div className="@container/host mt-2 grid min-w-0 gap-2">{list}</div>;
}
export function ConfiguredSshHost({
  alias,
  ko,
  onAddSsh,
  inConnectionList = false,
}: {
  alias: string;
  inConnectionList?: boolean;
  ko: boolean;
  onAddSsh: ((alias: string) => void) | undefined;
}) {
  const { devices, refresh } = useDeviceTasks();
  const status = devices.get(alias);
  if (inConnectionList) {
    const settings = ko ? "연결 설정" : "Connection settings";
    return (
      <div className="min-w-0 px-3 py-2.5 sm:px-4">
        <div className="flex items-center gap-2 sm:gap-3">
          <TerminalIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="text-sm font-medium wrap-anywhere">{alias}</h3>
            <Badge variant="secondary">{ko ? "SSH 설정" : "SSH config"}</Badge>
          </div>
          {status?.kind === "list" ? (
            <span className="shrink-0 text-sm text-success-foreground">
              {ko ? "연결됨" : "Connected"}
            </span>
          ) : (
            !status && (
              <Button type="button" variant="outline" size="sm" onClick={() => void refresh(alias)}>
                {ko ? "연결" : "Connect"}
              </Button>
            )
          )}
          {onAddSsh && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    aria-label={settings}
                    size="icon-sm"
                    variant="ghost-muted"
                    onClick={() => onAddSsh(alias)}
                  />
                }
              >
                <SettingsIcon aria-hidden className="size-4" />
              </TooltipTrigger>
              <TooltipPopup>{settings}</TooltipPopup>
            </Tooltip>
          )}
        </div>
        {status && <FleetTmux ko={ko} aliases={[alias]} />}
        <p className="mt-2 text-2xs text-muted-foreground">
          {ko
            ? "ntpo 서버를 연결하면 에이전트 대화와 시각화 보고서를 바로 열 수 있어요."
            : "Connect an ntpo server to open agent chats and visual reports."}
        </p>
      </div>
    );
  }
  return (
    <FleetTmux
      ko={ko}
      aliases={[alias]}
      settings={onAddSsh ? () => onAddSsh(alias) : undefined}
      heading={
        <div className="mr-auto flex min-w-0 items-center gap-2 @max-lg/host:w-full">
          <ServerIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <h3 className="min-w-0 text-sm font-medium wrap-anywhere">{alias}</h3>
          {status?.kind === "list" && (
            <span className="flex shrink-0 items-center gap-1 text-xs text-success-foreground">
              <span className="size-1.5 rounded-full bg-success" />
              {ko ? "연결됨" : "Connected"}
            </span>
          )}
        </div>
      }
    />
  );
}
function PaneList({
  paneFilter,
  secondary,
  expandIdle,
  gpuOptions,
  ko,
  hosts,
  target,
  choose,
  read,
  heading,
  settings,
  onContinueInChat,
  continueMode,
  resumingKey,
}: {
  ko: boolean;
  secondary: boolean;
  expandIdle: boolean;
  gpuOptions: FleetGpuOptions | undefined;
  paneFilter: ((pane: DesktopTmuxPane) => boolean) | undefined;
  hosts: readonly string[];
  target: string;
  choose: (s: string) => void;
  read: Read;
  heading: ReactNode;
  settings: (() => void) | undefined;
  onContinueInChat: ((pane: DesktopTmuxPane) => void) | undefined;
  continueMode: TmuxContinueMode | undefined;
  resumingKey: string | null | undefined;
}) {
  const { devices, refresh, clear, disconnect: disconnectDevice } = useDeviceTasks();
  const [autoConnect] = useAutoConnectSshDevices();
  const snapshot = devices.get(target);
  const panes = readablePanes(snapshot);
  const items = panes && paneFilter ? panes.filter(paneFilter) : panes;
  const pin = useObservationPin(target, ko);
  const terminals = useDeviceTerminalTabs();
  const open =
    terminals &&
    window.desktopBridge?.openDeviceTerminal &&
    window.desktopBridge.deviceTerminalAction &&
    window.desktopBridge.onDeviceTerminal;
  const [view, show] = useState<PaneLog | null>(null);
  if (view && !items?.some((p) => p.key === view.key)) show(null);
  const [pending, wait] = useState(false),
    [error, fail] = useState("");
  // The server card reads the device again itself, which settles a stale list.
  if (error && snapshot) fail("");
  const busy = pending || snapshot?.kind === "loading";
  const reload = () => {
    show(null);
    fail("");
    void refresh(target);
  };
  const reconnect = useEffectEvent(() => {
    if (
      !pending &&
      (items || (snapshot?.kind === "error" && ["ssh", "timeout"].includes(snapshot.code)))
    )
      reload();
  });
  // oxlint-disable-next-line ntpo/react-effect-budget -- reconnect only previously opened devices after network recovery.
  useEffect(() => {
    if (!snapshot || !secondary) return;
    window.addEventListener("online", reconnect);
    return () => window.removeEventListener("online", reconnect);
  }, [snapshot, secondary]);
  const readLog = async (pane: DesktopTmuxPane) => {
    if (!pane.dead && !pane.jobState) return;
    wait(true);
    fail("");
    const ticket = { key: pane.key };
    show(ticket);
    try {
      const result: DesktopTmuxResult = await read({
        alias: target,
        pane: pane.key,
      });
      if (result.kind === "error" && result.code === "stale") {
        clear(target);
        fail(errors.stale[ko ? 0 : 1]);
        return;
      }
      const content =
        result.kind === "screen"
          ? { screen: result.screen }
          : { error: errors[result.kind === "error" ? result.code : "ssh"][ko ? 0 : 1] };
      show((current) => (current === ticket ? { ...ticket, ...content } : current));
    } catch {
      show((current) =>
        current === ticket ? { ...ticket, error: errors.ssh[ko ? 0 : 1] } : current,
      );
    } finally {
      wait(false);
    }
  };
  const disconnect = () => {
    disconnectDevice(target);
    terminals?.disconnect(target);
    show(null);
    fail("");
  };
  const loading = snapshot?.kind === "loading";
  const failed = snapshot?.kind === "error" ? snapshot.code : loading ? snapshot.failed : undefined;
  const compactRefresh = !!items;
  const refreshLabel = compactRefresh
    ? ko
      ? "작업 새로고침"
      : "Refresh tasks"
    : ko
      ? "기기 연결"
      : "Connect device";
  const settingsLabel = ko ? "연결 설정" : "Connection settings";
  const disconnectLabel = ko ? "연결 해제" : "Disconnect";
  return (
    <>
      {!secondary && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {heading}
          {hosts.length > 1 && (
            <ChoiceSelect
              inline
              disabled={busy}
              aria-label={ko ? "SSH 서버" : "SSH host"}
              options={hosts.map((value) => ({ value, label: value }))}
              value={target}
              onValueChange={choose}
            />
          )}
          {items && open && (
            <>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="outline"
                      size="compact"
                      disabled={busy}
                      aria-label={ko ? "새 작업 실행" : "New task"}
                      onClick={() =>
                        terminals.open({
                          target: { alias: target, mode: "task" },
                          title: ko ? "새 작업" : "New task",
                        })
                      }
                    >
                      <PlusIcon aria-hidden />
                      {ko ? "새 작업 실행" : "New task"}
                    </Button>
                  }
                />
                <TooltipPopup>
                  {ko
                    ? "탭을 닫아도 작업이 계속돼요."
                    : "Tasks keep running when you close the tab."}
                </TooltipPopup>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="outline"
                      size="compact"
                      disabled={busy}
                      aria-label={ko ? "터미널 열기" : "Open terminal"}
                      onClick={() =>
                        terminals.open({
                          target: { alias: target, mode: "shell" },
                          title: ko ? "터미널" : "Terminal",
                        })
                      }
                    >
                      <TerminalIcon />
                      {ko ? "터미널" : "Terminal"}
                    </Button>
                  }
                />
                <TooltipPopup>
                  {ko ? "탭을 닫으면 터미널이 종료돼요." : "Closing the tab ends this terminal."}
                </TooltipPopup>
              </Tooltip>
            </>
          )}
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant={compactRefresh ? "ghost-muted" : "outline"}
                  size={compactRefresh ? "icon-sm" : "compact"}
                  aria-busy={loading}
                  aria-label={refreshLabel}
                  disabled={busy}
                  onClick={reload}
                >
                  <RefreshCwIcon
                    aria-hidden
                    className={loading ? "motion-safe:animate-spin" : undefined}
                  />
                  {!compactRefresh && refreshLabel}
                </Button>
              }
            />
            <TooltipPopup>{refreshLabel}</TooltipPopup>
          </Tooltip>
          {items && heading ? (
            <Menu>
              <MenuTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="ghost-muted"
                    aria-label={ko ? "연결 메뉴" : "Connection menu"}
                  />
                }
              >
                <EllipsisIcon aria-hidden />
              </MenuTrigger>
              <MenuPopup align="end">
                {settings && <MenuItem onClick={settings}>{settingsLabel}</MenuItem>}
                <MenuItem disabled={busy} onClick={disconnect}>
                  {disconnectLabel}
                </MenuItem>
              </MenuPopup>
            </Menu>
          ) : (
            <>
              {settings && (
                <Button size="compact" variant="ghost-muted" onClick={settings}>
                  {settingsLabel}
                </Button>
              )}
              {snapshot && (
                <Button variant="ghost-muted" size="compact" disabled={busy} onClick={disconnect}>
                  {disconnectLabel}
                </Button>
              )}
            </>
          )}
          {busy && !view && (
            <span role="status" className="text-xs text-muted-foreground">
              {ko ? "조회 중…" : "Loading…"}
            </span>
          )}
        </div>
      )}
      {failed && (
        <p role="alert" className={cn("text-sm text-muted-foreground", secondary && "px-4 py-2.5")}>
          {autoConnect && connectsByItself(failed)
            ? ko
              ? "아직 연결하지 못했어요. 자동으로 다시 시도할게요."
              : "Not connected yet. Trying again automatically."
            : errors[failed][ko ? 0 : 1]}
        </p>
      )}
      {!secondary && snapshot?.kind === "list" && open && snapshot.multiplexer === false && (
        <p className="text-xs text-muted-foreground">
          {ko
            ? "새 작업은 터미널에 입력한 명령을 백그라운드에서 실행해요. 출력은 기기의 ~/.local/state/ntpo/jobs에 저장돼요."
            : "New tasks run in the background. Output is saved in ~/.local/state/ntpo/jobs on this device."}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className={cn("text-sm text-destructive-foreground", secondary && "px-4 py-2.5")}
        >
          {error}
        </p>
      )}
      {!secondary &&
        items?.length === 0 &&
        snapshot?.kind === "list" &&
        snapshot.panes.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {ko ? "열려 있는 터미널 작업이 없어요." : "No open sessions."}
          </p>
        )}
      {items?.length ? (
        <TmuxSessions
          alias={target}
          rows={secondary}
          expandIdle={expandIdle}
          gpuOptions={gpuOptions}
          panes={items}
          ko={ko}
          view={view}
          busy={busy}
          readLog={(pane) => void readLog(pane)}
          close={() => show(null)}
          attach={
            open && terminals
              ? (pane) =>
                  terminals.open({
                    target: { alias: target, mode: "attach", pane: pane.key },
                    title: pane.name + " · " + pane.window + "." + pane.index,
                  })
              : undefined
          }
          onContinueInChat={onContinueInChat}
          continueMode={continueMode}
          resumingKey={resumingKey}
        />
      ) : null}
      {!secondary && items?.length && pin.available ? (
        pin.shown ? (
          <ObservationPin pin={pin} alias={target} panes={items.filter((p) => !p.dead)} ko={ko} />
        ) : (
          <div>
            <Button size="compact" variant="ghost-muted" onClick={pin.open}>
              {ko ? "실행 프로젝트에 연결" : "Link to project"}
            </Button>
          </div>
        )
      ) : null}
    </>
  );
}
