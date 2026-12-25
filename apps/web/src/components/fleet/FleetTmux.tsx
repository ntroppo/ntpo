import type { DesktopBridge, DesktopTmuxPane, DesktopTmuxResult } from "@ntpo/contracts";
import type { LoopBridge } from "../../../../../packages/research-workbench-core/src/execution.ts";
import { useAutoConnectSshDevices } from "~/state/registeredSshHosts";
import { connectsByItself, useDeviceTasks } from "./deviceTasks";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { ChoiceSelect } from "../ui/choice-select";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  ChevronDownIcon,
  EllipsisIcon,
  PlusIcon,
  ServerIcon,
  TerminalIcon,
  RefreshCwIcon,
  SettingsIcon,
} from "../solar";
import { paneIsWorking, paneNeedsAttention } from "./deviceTasks";
import { useDeviceTerminalTabs } from "./deviceTerminalTabs";
import { deviceTerminalErrors as errors } from "./deviceTerminalErrors";
import { TmuxSessions, type PaneLog } from "./TmuxSessions";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
type Read = NonNullable<DesktopBridge["readTmux"]>;
export function FleetTmux({
  ko,
  aliases,
  preferred,
  heading,
  settings,
  connected = false,
  secondary = false,
  defaultOpen = false,
  paneFilter,
}: {
  ko: boolean;
  aliases: readonly string[];
  heading?: ReactNode;
  settings?: (() => void) | undefined;
  preferred?: string | undefined;
  connected?: boolean;
  secondary?: boolean;
  defaultOpen?: boolean;
  paneFilter?: ((pane: DesktopTmuxPane) => boolean) | undefined;
}) {
  const [selected, choose] = useState(preferred ?? "");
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
  return (
    <div className="@container/host mt-2 grid min-w-0 gap-2">
      <PaneList
        key={target}
        heading={heading}
        settings={settings}
        paneFilter={paneFilter}
        connected={connected}
        secondary={secondary}
        defaultOpen={defaultOpen}
        ko={ko}
        hosts={aliases}
        target={target}
        choose={choose}
        read={read}
      />
    </div>
  );
}
export function ConfiguredSshHost({
  paneFilter,
  alias,
  ko,
  onAddSsh,
  inConnectionList = false,
}: {
  alias: string;
  inConnectionList?: boolean;
  paneFilter?: ((pane: DesktopTmuxPane) => boolean) | undefined;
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
        {status && <FleetTmux ko={ko} aliases={[alias]} paneFilter={paneFilter} />}
        <p className="mt-2 text-2xs text-muted-foreground">
          {ko
            ? "ntpo 서버를 연결하면 Claude·Codex 대화와 시각화 보고서를 바로 열 수 있어요."
            : "Connect an ntpo server to open Claude & Codex chats and visual reports."}
        </p>
      </div>
    );
  }
  return (
    <FleetTmux
      ko={ko}
      aliases={[alias]}
      paneFilter={paneFilter}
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
  connected,
  secondary,
  defaultOpen,
  ko,
  hosts,
  target,
  choose,
  read,
  heading,
  settings,
}: {
  ko: boolean;
  connected: boolean;
  secondary: boolean;
  defaultOpen: boolean;
  paneFilter: ((pane: DesktopTmuxPane) => boolean) | undefined;
  hosts: readonly string[];
  target: string;
  choose: (s: string) => void;
  read: Read;
  heading: ReactNode;
  settings: (() => void) | undefined;
}) {
  const { devices, refresh, clear, disconnect: disconnectDevice } = useDeviceTasks();
  const [autoConnect] = useAutoConnectSshDevices();
  const snapshot = devices.get(target);
  const items =
    snapshot?.kind === "list"
      ? paneFilter
        ? snapshot.panes.filter(paneFilter)
        : snapshot.panes
      : null;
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
  const busy = pending || snapshot?.kind === "loading";
  const reload = () => {
    show(null);
    fail("");
    void refresh(target);
  };
  const inTaskView = !!paneFilter;
  const reconnect = useEffectEvent(() => {
    if (
      !pending &&
      (items || (snapshot?.kind === "error" && ["ssh", "timeout"].includes(snapshot.code)))
    )
      reload();
  });
  // oxlint-disable-next-line ntpo/react-effect-budget -- reconnect only previously opened devices after network recovery.
  useEffect(() => {
    if (!snapshot || !inTaskView) return;
    window.addEventListener("online", reconnect);
    return () => window.removeEventListener("online", reconnect);
  }, [snapshot, inTaskView]);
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
  const compactRefresh = !!items || (loading && snapshot.refreshing);
  const refreshLabel = compactRefresh
    ? ko
      ? "작업 새로고침"
      : "Refresh tasks"
    : connected
      ? ko
        ? "작업 보기"
        : "View tasks"
      : ko
        ? "기기 연결"
        : "Connect device";
  const settingsLabel = ko ? "연결 설정" : "Connection settings";
  const disconnectLabel = ko ? "연결 해제" : "Disconnect";
  const attentionPanes = items?.filter(paneNeedsAttention).length ?? 0;
  const workingPanes = items?.filter(paneIsWorking).length ?? 0;
  const sessionCount = new Set((items ?? []).filter((p) => !p.jobState).map((p) => p.session)).size;
  const sessionBody = (
    <>
      <TmuxSessions
        rows={inTaskView}
        panes={items ?? []}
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
      />
      <ObservationPin alias={target} panes={(items ?? []).filter((p) => !p.dead)} ko={ko} />
    </>
  );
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
                      variant={inTaskView ? "default" : "outline"}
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
                  {ko ? "탭을 닫아도 작업이 계속돼요." : "Tasks keep running when you close the tab."}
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
              {snapshot && !connected && (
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
        <p role="alert" className="text-sm text-muted-foreground">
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
        <p role="alert" className="text-sm text-destructive-foreground">
          {error}
        </p>
      )}
      {!secondary && items?.length === 0 && snapshot?.kind === "list" && snapshot.panes.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {ko ? "열려 있는 터미널 작업이 없어요." : "No open sessions."}
        </p>
      )}
      {secondary && (items || !snapshot) ? (
        <details
          data-secondary-tmux
          open={defaultOpen || undefined}
          className="group/tmux mt-1 border-t border-border/60 pt-2"
        >
          <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 rounded-md py-1 text-xs text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
            <TerminalIcon aria-hidden className="size-3.5 shrink-0" />
            <span className="font-medium">
              {ko ? "기존 tmux 세션 (부가 지원)" : "Existing tmux sessions (secondary)"}
            </span>
            {items && items.length > 0 && (
              <span className="text-2xs tabular-nums">
                {ko
                  ? `세션 ${sessionCount}개 · 창 ${items.length}개`
                  : `${sessionCount} sessions · ${items.length} panes`}
              </span>
            )}
            {attentionPanes > 0 && (
              <Badge variant="warning" size="sm">
                {ko ? `대기 ${attentionPanes}` : `${attentionPanes} waiting`}
              </Badge>
            )}
            {workingPanes > 0 && (
              <Badge variant="success" size="sm">
                {ko ? `작업 ${workingPanes}` : `${workingPanes} active`}
              </Badge>
            )}
            <ChevronDownIcon
              aria-hidden
              className="ml-auto size-3.5 shrink-0 transition-transform group-open/tmux:rotate-180"
            />
          </summary>
          <div className="mt-2 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {open && (
                <Button
                  variant="ghost-muted"
                  size="compact"
                  disabled={busy}
                  onClick={() =>
                    terminals.open({
                      target: { alias: target, mode: "task" },
                      title: ko ? "새 작업" : "New task",
                    })
                  }
                >
                  <PlusIcon aria-hidden />
                  {ko ? "백그라운드 작업" : "Background task"}
                </Button>
              )}
              <Button
                variant="ghost-muted"
                size="compact"
                aria-busy={loading}
                disabled={busy}
                onClick={reload}
              >
                <RefreshCwIcon
                  aria-hidden
                  className={loading ? "motion-safe:animate-spin" : undefined}
                />
                {refreshLabel}
              </Button>
            </div>
            {items?.length ? (
              sessionBody
            ) : (
              <p className="text-xs text-muted-foreground">
                {ko ? "열려 있는 tmux 세션이 없어요." : "No open tmux sessions."}
              </p>
            )}
          </div>
        </details>
      ) : items?.length ? (
        sessionBody
      ) : null}
    </>
  );
}
function ObservationPin({
  alias,
  panes,
  ko,
}: {
  alias: string;
  panes: readonly DesktopTmuxPane[];
  ko: boolean;
}) {
  const bridge = (window as Window & { ntpoLoops?: LoopBridge }).ntpoLoops;
  const [choices, update] = useState<Awaited<ReturnType<NonNullable<LoopBridge["pins"]>>> | null>(
    null,
  );
  const [selected, pick] = useState("");
  const [paneKey, selectPane] = useState("");
  const [status, notify] = useState("");
  if (!bridge?.pins || !bridge.pin) return null;
  const refresh = async () => {
    const data = (await bridge.pins?.()) ?? [];
    update(data);
    pick(data.find((d) => d.observation?.alias === alias)?.token ?? data[0]?.token ?? "");
  };
  const save = async (key: string | null) => {
    try {
      if (!(await bridge.pin?.(selected, alias, key))) throw Error();
      await refresh();
      notify(ko ? "저장됨" : "Saved");
    } catch {
      notify(ko ? "세션과 프로젝트를 다시 확인해 주세요." : "Refresh the session and project.");
    }
  };
  const active = choices?.find((d) => d.token === selected)?.observation;
  const pane =
    panes.find((p) => p.key === paneKey) ??
    panes.find((p) => active?.alias === alias && p.key === active.key) ??
    panes[0];
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {!choices ? (
        <Button
          size="compact"
          variant="ghost-muted"
          onClick={() => void refresh().catch(() => notify(ko ? "목록 오류" : "Unable to load"))}
        >
          {ko ? "실행 프로젝트에 연결" : "Link to project"}
        </Button>
      ) : choices.length === 0 ? (
        <span>
          {ko ? "홈에서 실행 프로젝트를 먼저 열어 주세요." : "Open a project on Home first."}
        </span>
      ) : (
        <>
          <ChoiceSelect
            inline
            aria-label={ko ? "실행 프로젝트" : "Project"}
            options={choices.map((d) => ({
              value: d.token,
              label:
                d.title +
                (d.observation ? " · " + d.observation.alias + "/" + d.observation.name : ""),
            }))}
            value={selected}
            onValueChange={(v) => {
              pick(v);
              selectPane("");
              notify("");
            }}
          />
          {pane && panes.length > 1 && (
            <ChoiceSelect
              inline
              aria-label={ko ? "연결할 창" : "Pane to link"}
              options={panes.map((p) => ({
                value: p.key,
                label: p.jobState ? p.name : p.name + " · " + p.window + "." + p.index,
              }))}
              value={pane.key}
              onValueChange={(key) => {
                selectPane(key);
                notify("");
              }}
            />
          )}
          {pane ? (
            <Button size="compact" variant="outline" onClick={() => void save(pane.key)}>
              {ko ? (active ? "연결 변경" : "관측 연결") : "Pin pane"}
            </Button>
          ) : (
            <span>{ko ? "연결할 작업이 없어요." : "No live tasks."}</span>
          )}
          {active?.alias === alias && (
            <Button size="compact" variant="ghost-muted" onClick={() => void save(null)}>
              {ko ? "연결 해제" : "Unpin"}
            </Button>
          )}
        </>
      )}
      <span role="status">{status}</span>
    </div>
  );
}
