import { useAtom } from "@effect/atom-react";
import { Navigate, useNavigate, useParams } from "@tanstack/react-router";
import { uuidV4Unsafe } from "effect/crypto/SecureRandom";
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { isElectron } from "../../env";
import { useStableCallback } from "../../hooks/useStableCallback";
import { cn } from "../../lib/utils";
import { useResearchLocale } from "../../research/i18n";
import { OpenWorkspaces } from "../../research/shell/OpenWorkspaces";
import { MaximizeIcon, MinimizeIcon, XIcon } from "../solar";
import { Button } from "../ui/button";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { SidebarInset } from "../ui/sidebar";
import { useDeviceActions } from "./deviceTasks";
import {
  DeviceTerminalContext,
  TERMINAL_WORKSPACE_ID,
  terminalLocation,
  terminalStripTabs,
  type TerminalStripTab,
  type TerminalTab,
  type TerminalTarget,
} from "./deviceTerminalTabs";
import { EmptyTerminalPane } from "./EmptyTerminalPane";
import { NewTerminalWorkspaceDialog } from "./NewTerminalWorkspaceDialog";
import {
  restoreOpenTerminals,
  saveOpenTerminals,
  type Arrangement,
  type Arrangements,
} from "./openTerminals";
import { useTmuxConnections } from "./useTmuxConnections";
import { TmuxChooser } from "./TmuxChooser";
import { TmuxMenu } from "./TmuxMenu";
import { TerminalLayoutMenu } from "./TerminalLayoutMenu";
import { TerminalWorkspacesPage } from "./TerminalWorkspacesPage";
import {
  getTerminalLayoutPreset,
  moveFocusBetweenSlots,
  reconcileTerminalSlots,
  splitDownLayout,
  splitRightLayout,
  type TerminalLayoutId,
} from "./terminalLayouts";
import {
  canOpenTerminalWorkspaces,
  terminalWorkspaceRequest,
  type NewWorkspaceDefaults,
  type TerminalWorkspaceRequest,
} from "./terminalWorkspaceRequest";
import {
  capturePanes,
  layoutForPaneCount,
  paneTarget,
  samePanes,
  useSavedTerminalWorkspaces,
  workspaceTitle,
  type SavedTerminalPane,
  type SavedTerminalWorkspace,
  type WorkspaceProject,
} from "./terminalWorkspacesStore";

const DeviceTerminal = lazy(() => import("./DeviceTerminal"));

const SINGLE: Arrangement = { layout: "single", slots: [], focused: 0, zoomed: null };

// Live SSH sessions belong to this app window only. URLs carry an opaque tab id,
// never a host, a pane or a command that a link could use to start a connection.
export function DeviceTerminalWorkspaces({ children }: { children: ReactNode }) {
  const ko = useResearchLocale() === "ko";
  const [restored] = useState(() => restoreOpenTerminals(ko));
  const [tabs, setTabs] = useState<readonly TerminalTab[]>(restored?.tabs ?? []);
  const [arrangements, setArrangements] = useState<Arrangements>(restored?.arrangements ?? {});
  // Terminals opened one by one share a workspace until all of them are closed.
  const [loose, setLoose] = useState<string>(() => restored?.loose ?? uuidV4Unsafe());
  const [forgotten, setForgotten] = useState<ReadonlySet<string>>(new Set());
  const [creating, setCreating] = useState<NewWorkspaceDefaults | null>(null);
  const [request, setRequest] = useAtom(terminalWorkspaceRequest);
  const pendingSlot = useRef<number | null>(null);
  const navigate = useNavigate();
  const { terminalId } = useParams({ strict: false });
  const { refresh, livePanes, onPanes } = useDeviceActions();
  const saved = useSavedTerminalWorkspaces();
  const { retries, ...connection } = useTmuxConnections({
    setTabs,
    refresh,
    livePanes,
    onPanes,
    ko,
  });
  const active = tabs.find((tab) => tab.id === terminalId);
  const showsList = terminalId === TERMINAL_WORKSPACE_ID && canOpenTerminalWorkspaces();

  const workspaceId = active?.workspace ?? loose;
  const arrangement = arrangements[workspaceId] ?? SINGLE;
  const layoutId = arrangement.layout;
  const preset = getTerminalLayoutPreset(layoutId);
  const ownTabs = tabs.filter((tab) => tab.workspace === workspaceId);
  const ownIds = ownTabs.map((tab) => tab.id);
  const slots = reconcileTerminalSlots(preset.slots, arrangement.slots, ownIds, active?.id);
  const clampedFocus = Math.min(arrangement.focused, Math.max(0, preset.slots - 1));
  const activeZoom =
    arrangement.zoomed !== null && arrangement.zoomed < preset.slots ? arrangement.zoomed : null;
  const multiPane = preset.slots > 1;

  const arrange = (id: string, change: (current: Arrangement) => Partial<Arrangement>) =>
    setArrangements((previous) => {
      const current = previous[id] ?? SINGLE;
      return { ...previous, [id]: { ...current, ...change(current) } };
    });
  const setFocusedSlot = (focused: number) => arrange(workspaceId, () => ({ focused }));
  const toggleZoom = (slot: number) =>
    arrange(workspaceId, (current) => ({
      focused: slot,
      zoomed: current.zoomed === slot ? null : slot,
    }));

  const captured =
    active && multiPane
      ? JSON.stringify([workspaceId, layoutId, slots, capturePanes(layoutId, slots, ownTabs)])
      : null;
  const saveArrangement = useStableCallback(() => {
    if (forgotten.has(workspaceId)) return;
    const previous = saved.workspaces.find((item) => item.id === workspaceId);
    const panes = capturePanes(layoutId, slots, ownTabs, previous);
    if (panes.length === 0) return;
    if (previous?.layout === layoutId && samePanes(previous.panes, panes)) return;
    saved.save({
      ...(previous ?? { name: "" }),
      id: workspaceId,
      layout: layoutId,
      panes,
    });
  });
  // oxlint-disable-next-line ntpo/react-effect-budget -- Save every arrangement as it changes, whichever control, shortcut or closed terminal changed it.
  useEffect(() => {
    if (captured !== null) saveArrangement();
  }, [captured, saveArrangement]);
  // oxlint-disable-next-line ntpo/react-effect-budget -- Closing the app gives no chance to save, so the open terminals are written as they change.
  useEffect(() => saveOpenTerminals(tabs, arrangements, loose), [tabs, arrangements, loose]);

  const assignSlot = (slotIndex: number, tabId: string) => {
    // A terminal picked for a place moves into this workspace.
    setTabs((previous) =>
      previous.map((tab) => (tab.id === tabId ? { ...tab, workspace: workspaceId } : tab)),
    );
    const next = slots.map((entry) => (entry === tabId ? null : entry));
    next[slotIndex] = tabId;
    arrange(workspaceId, () => ({ slots: next, focused: slotIndex }));
    void navigate(terminalLocation(tabId));
  };

  const changeLayout = (nextLayout: TerminalLayoutId) => {
    const nextPreset = getTerminalLayoutPreset(nextLayout);
    arrange(workspaceId, (current) => ({
      layout: nextLayout,
      zoomed: null,
      slots: reconcileTerminalSlots(nextPreset.slots, slots, ownIds, active?.id),
      focused: Math.min(current.focused, nextPreset.slots - 1),
    }));
  };

  const uniqueTitle = (label: string, taken: ReadonlySet<string>) => {
    let unique = label;
    for (let n = 2; taken.has(unique); n++) unique = label + " (" + n + ")";
    return unique;
  };

  const open = ({ target, title }: TerminalTarget) => {
    const targetSlot = multiPane ? pendingSlot.current : null;
    pendingSlot.current = null;
    const workspace = targetSlot === null ? loose : workspaceId;
    const existing =
      target.mode === "attach" &&
      tabs.find(
        (tab) =>
          !tab.ended &&
          tab.target.mode === "attach" &&
          tab.target.alias === target.alias &&
          tab.target.pane === target.pane &&
          (targetSlot === null || tab.workspace === workspace),
      );
    if (existing) {
      if (targetSlot !== null) assignSlot(targetSlot, existing.id);
      else void navigate(terminalLocation(existing.id));
      return;
    }
    const id = uuidV4Unsafe();
    const unique = uniqueTitle(target.alias + " · " + title, new Set(tabs.map((tab) => tab.title)));
    setTabs((previous) => [...previous, { id, workspace, target, title: unique, ended: false }]);
    if (targetSlot !== null) {
      const next = [...slots];
      next[targetSlot] = id;
      arrange(workspace, () => ({ slots: next, focused: targetSlot }));
    }
    void navigate(terminalLocation(id));
  };

  /** Puts another terminal of the same device in a tab's place. */
  const enter = (tab: TerminalTab, { target, title }: TerminalTarget) => {
    connection.forget(tab.id);
    setTabs((previous) => {
      const taken = new Set(
        previous.flatMap((other) => (other.id === tab.id ? [] : [other.title])),
      );
      return previous.map((current) =>
        current.id === tab.id
          ? {
              id: tab.id,
              workspace: current.workspace,
              target,
              title: uniqueTitle(target.alias + " · " + title, taken),
              ended: false,
              connection: (current.connection ?? 0) + 1,
            }
          : current,
      );
    });
  };

  const chooseTmux = (tab: TerminalTab) => {
    connection.forget(tab.id);
    void refresh(tab.target.alias);
    setTabs((previous) =>
      previous.map((current) => (current.id === tab.id ? { ...current, choose: "ask" } : current)),
    );
  };

  const openInSlot = (slotIndex: number, target: TerminalTarget) => {
    pendingSlot.current = slotIndex;
    open(target);
  };

  /** Opens a layout's terminals; the ones still open stay as they are, and closed ones return. */
  const launch = (id: string, layout: TerminalLayoutId, panes: readonly SavedTerminalPane[]) => {
    const count = getTerminalLayoutPreset(layout).slots;
    const own = tabs.filter((tab) => tab.workspace === id && !tab.ended);
    const shown = arrangements[id]?.layout === layout ? arrangements[id].slots : [];
    const taken = new Set(tabs.map((tab) => tab.title));
    const opened: TerminalTab[] = [];
    const next = Array.from({ length: count }, (_, slot) => {
      const running = own.find((tab) => tab.id === shown[slot]);
      if (running) return running.id;
      const pane = panes.find((candidate) => candidate.slot === slot);
      if (!pane) return null;
      const { target, title } = paneTarget(pane, livePanes(pane.alias), ko);
      const unique = uniqueTitle(target.alias + " · " + title, taken);
      taken.add(unique);
      const tab: TerminalTab = {
        id: uuidV4Unsafe(),
        workspace: id,
        target,
        title: unique,
        ended: false,
        fromSaved: true,
        ...(target.mode === "shell" ? { choose: "auto" as const } : {}),
      };
      opened.push(tab);
      return tab.id;
    });
    const first = next.find((entry) => entry !== null);
    if (!first) return;
    setTabs((previous) => [
      ...previous.filter((tab) => !(tab.workspace === id && tab.ended)),
      ...opened,
    ]);
    arrange(id, () => ({ layout, slots: next, focused: next.indexOf(first), zoomed: null }));
    void navigate(terminalLocation(first));
  };

  const openSaved = (workspace: SavedTerminalWorkspace) => {
    saved.save(workspace);
    launch(workspace.id, workspace.layout, workspace.panes);
  };

  const create = (
    layout: TerminalLayoutId,
    panes: readonly SavedTerminalPane[],
    project: WorkspaceProject | null,
  ) => {
    const id = uuidV4Unsafe();
    saved.save({
      id,
      name: "",
      layout,
      panes,
      ...(project ? { projectId: project.id, projectName: project.name } : {}),
    });
    launch(id, layout, panes);
  };

  const openSessions = (sessions: readonly Omit<SavedTerminalPane, "slot">[]) => {
    const panes = sessions.slice(0, 6).map((pane, slot) => ({ ...pane, slot }));
    const [only, ...others] = panes;
    if (only && others.length === 0) open(paneTarget(only, null, ko));
    else create(layoutForPaneCount(panes.length), panes, null);
  };

  const answerRequest = useStableCallback((asked: TerminalWorkspaceRequest) => {
    setRequest(null);
    if (asked.kind === "new") {
      setCreating(asked);
      return;
    }
    if (asked.kind === "terminal") {
      open(asked.terminal);
      return;
    }
    const workspace = saved.workspaces.find((item) => item.id === asked.id);
    if (workspace) openSaved(workspace);
  });
  // oxlint-disable-next-line ntpo/react-effect-budget -- Answer a sidebar request once, also when it mounted this host.
  useEffect(() => {
    if (request) answerRequest(request);
  }, [request, answerRequest]);

  /** Forgets closed terminals, and the split of a workspace that has none left. */
  const drop = (gone: (tab: TerminalTab) => boolean) => {
    const rest = tabs.filter((tab) => !gone(tab));
    const left = new Set(rest.map((tab) => tab.workspace));
    setTabs((previous) => previous.filter((tab) => !gone(tab)));
    setArrangements((previous) =>
      Object.fromEntries(Object.entries(previous).filter(([id]) => left.has(id))),
    );
    if (!left.has(loose)) setLoose(uuidV4Unsafe());
  };

  const strip = terminalStripTabs(tabs, (id) => {
    const { layout, slots: places, focused } = arrangements[id] ?? SINGLE;
    if (getTerminalLayoutPreset(layout).slots === 1) return null;
    const layoutSaved = saved.workspaces.find((item) => item.id === id);
    const open = tabs.filter((tab) => tab.workspace === id).map((tab) => tab.target);
    return {
      title: workspaceTitle(layoutSaved ?? { name: "", panes: open }, ko),
      focused: places[focused],
    };
  });

  const leaveFor = (next: string | undefined) =>
    navigate({ ...(next ? terminalLocation(next) : { to: "/fleet" as const }), replace: true });

  const closeTab = async (closing: TerminalStripTab) => {
    const ids = new Set(closing.ids);
    if (terminalId && ids.has(terminalId)) {
      const index = strip.findIndex((tab) => tab.key === closing.key);
      await leaveFor((strip[index + 1] ?? strip[index - 1])?.opens);
    }
    const aliases = new Set(tabs.filter((tab) => ids.has(tab.id)).map((tab) => tab.target.alias));
    drop((tab) => ids.has(tab.id));
    for (const alias of aliases) void refresh(alias);
  };

  const closePane = async (tab: TerminalTab) => {
    const index = ownTabs.indexOf(tab);
    const next = ownTabs[index + 1] ?? ownTabs[index - 1];
    const own = strip.find((entry) => entry.ids.includes(tab.id));
    if (!next && own) return closeTab(own);
    if (tab.id === terminalId) await leaveFor(next?.id);
    drop((candidate) => candidate.id === tab.id);
    void refresh(tab.target.alias);
  };

  const handleWorkspaceKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.shiftKey && (event.key === "\\" || event.code === "Backslash")) {
      event.preventDefault();
      changeLayout(splitRightLayout(layoutId));
      return;
    }
    if (
      mod &&
      event.shiftKey &&
      (event.key === "-" || event.key === "_" || event.code === "Minus")
    ) {
      event.preventDefault();
      changeLayout(splitDownLayout(layoutId));
      return;
    }
    if (mod && event.shiftKey && event.key === "Enter" && multiPane) {
      event.preventDefault();
      toggleZoom(clampedFocus);
      return;
    }
    if (event.altKey && !mod && !event.shiftKey && multiPane && activeZoom === null) {
      const directionMap = {
        ArrowLeft: "left",
        ArrowRight: "right",
        ArrowUp: "up",
        ArrowDown: "down",
      } as const;
      const direction = directionMap[event.key as keyof typeof directionMap];
      if (direction) {
        event.preventDefault();
        const nextSlot = moveFocusBetweenSlots(layoutId, clampedFocus, direction);
        setFocusedSlot(nextSlot);
        const slotTabId = slots[nextSlot];
        if (slotTabId && slotTabId !== terminalId) {
          void navigate(terminalLocation(slotTabId));
        }
      }
    }
  };

  const slottedIds = new Set(slots.filter((id): id is string => id !== null));
  // Another split keeps its terminals; ones open on their own can be placed here.
  const unslottedTabs = tabs.filter(
    (tab) =>
      !slottedIds.has(tab.id) &&
      (tab.workspace === workspaceId ||
        (arrangements[tab.workspace] ?? SINGLE).layout === "single"),
  );

  return (
    <DeviceTerminalContext
      value={{
        tabs,
        strip,
        activeId: terminalId,
        open,
        closeTab,
        disconnect: (alias) => drop((tab) => tab.target.alias === alias),
      }}
    >
      {children}
      {terminalId && !active && !showsList && <Navigate to="/fleet" replace />}
      {showsList && (
        <TerminalWorkspacesPage
          openIds={new Set(tabs.map((tab) => tab.workspace))}
          onOpen={openSaved}
          onOpenSessions={openSessions}
          onNew={() => setCreating({})}
          onRemove={(id) => {
            // Its open terminals stay, and are not saved again under the deleted layout.
            setForgotten((previous) => new Set(previous).add(id));
            saved.remove(id);
          }}
        />
      )}
      <NewTerminalWorkspaceDialog
        defaults={creating}
        onClose={() => setCreating(null)}
        onCreate={create}
      />
      {tabs.length > 0 && (
        <SidebarInset
          hidden={!active}
          onKeyDown={active ? handleWorkspaceKeyDown : undefined}
          className={active ? "flex h-dvh flex-col overflow-hidden" : "hidden"}
        >
          {active && (
            <WorkspacePageHeader electron={isElectron}>
              <OpenWorkspaces />
              <div className="ml-auto flex shrink-0 items-center gap-1 [-webkit-app-region:no-drag]">
                {!multiPane && (
                  <TmuxMenu tab={active} ko={ko} onEnter={(terminal) => enter(active, terminal)} />
                )}
                <TerminalLayoutMenu
                  layout={layoutId}
                  ko={ko}
                  onSelectLayout={changeLayout}
                  onSplitRight={() => changeLayout(splitRightLayout(layoutId))}
                  onSplitDown={() => changeLayout(splitDownLayout(layoutId))}
                />
              </div>
            </WorkspacePageHeader>
          )}
          <div
            className={
              multiPane
                ? cn(
                    "grid min-h-0 flex-1 gap-1.5 bg-background p-1.5",
                    activeZoom !== null ? "grid-cols-1 grid-rows-1" : preset.gridClass,
                  )
                : "flex min-h-0 flex-1 flex-col overflow-hidden"
            }
          >
            {tabs.map((tab) => {
              const slotIndex = multiPane ? slots.indexOf(tab.id) : active === tab ? 0 : -1;
              const isVisible =
                Boolean(active) &&
                (multiPane
                  ? slotIndex !== -1 && (activeZoom === null || activeZoom === slotIndex)
                  : active === tab);
              const isFocused = multiPane ? slotIndex === clampedFocus : active === tab;
              const slotClass =
                multiPane && slotIndex !== -1 && activeZoom === null
                  ? (preset.slotClasses[slotIndex] ?? "")
                  : "";
              return (
                <div
                  key={tab.id}
                  style={multiPane && slotIndex !== -1 ? { order: slotIndex } : undefined}
                  onMouseDown={
                    multiPane && slotIndex !== -1
                      ? () => {
                          setFocusedSlot(slotIndex);
                          if (tab.id !== terminalId) void navigate(terminalLocation(tab.id));
                        }
                      : undefined
                  }
                  className={
                    isVisible
                      ? cn(
                          "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden",
                          multiPane && "rounded-lg border bg-card/40",
                          multiPane && (isFocused ? "border-foreground/40" : "border-border/60"),
                          slotClass,
                        )
                      : "hidden"
                  }
                >
                  {multiPane && isVisible && slotIndex !== -1 ? (
                    <header className="flex h-7 shrink-0 items-center gap-1.5 border-b border-border/60 bg-muted/30 px-2 text-2xs">
                      <span
                        className={cn(
                          "inline-flex size-4 shrink-0 items-center justify-center rounded-sm font-mono text-2xs font-medium",
                          isFocused
                            ? "bg-foreground text-background"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        {slotIndex + 1}
                      </span>
                      <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                        {tab.tmux?.title ?? tab.title}
                      </span>
                      <TmuxMenu tab={tab} ko={ko} onEnter={(terminal) => enter(tab, terminal)} />
                      <Button
                        type="button"
                        size="icon-micro"
                        variant="ghost-muted"
                        aria-label={
                          activeZoom === slotIndex
                            ? ko
                              ? "창 복원"
                              : "Restore pane"
                            : ko
                              ? "창 확대"
                              : "Zoom pane"
                        }
                        onClick={(event) => {
                          event.stopPropagation();
                          toggleZoom(slotIndex);
                        }}
                      >
                        {activeZoom === slotIndex ? (
                          <MinimizeIcon aria-hidden className="size-3" />
                        ) : (
                          <MaximizeIcon aria-hidden className="size-3" />
                        )}
                      </Button>
                      <Button
                        type="button"
                        size="icon-micro"
                        variant="ghost-muted"
                        aria-label={ko ? "터미널 닫기" : "Close terminal"}
                        onClick={(event) => {
                          event.stopPropagation();
                          void closePane(tab);
                        }}
                      >
                        <XIcon aria-hidden className="size-3" />
                      </Button>
                    </header>
                  ) : null}
                  {tab.choose ? (
                    <TmuxChooser
                      alias={tab.target.alias}
                      mode={tab.choose}
                      visible={isVisible}
                      ko={ko}
                      onEnter={(terminal) => enter(tab, terminal)}
                    />
                  ) : (
                    <Suspense fallback={null}>
                      <DeviceTerminal
                        key={tab.id}
                        request={tab}
                        visible={isVisible}
                        focused={isFocused}
                        ko={ko}
                        retry={retries.get(tab.id)}
                        onReconnect={() => connection.reconnect(tab)}
                        onChoose={() => chooseTmux(tab)}
                        onClose={() => void closePane(tab)}
                        onOpen={() => connection.opened(tab)}
                        onScreenSwitch={() => connection.screenSwitched(tab)}
                        onEnd={(code) => connection.ended(tab, code)}
                      />
                    </Suspense>
                  )}
                </div>
              );
            })}

            {multiPane &&
              slots.map((slotTabId, slotIndex) => {
                if (slotTabId !== null) return null;
                if (activeZoom !== null && activeZoom !== slotIndex) return null;
                const isFocused = slotIndex === clampedFocus;
                const slotRect = preset.rects[slotIndex];
                const slotKey = slotRect
                  ? `empty-${layoutId}-${slotRect.x}-${slotRect.y}`
                  : `empty-${layoutId}-${slotIndex + 1}`;
                return (
                  <div
                    key={slotKey}
                    style={{ order: slotIndex }}
                    onMouseDown={() => setFocusedSlot(slotIndex)}
                    className={cn(
                      "flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border bg-card/30",
                      isFocused ? "border-foreground/40" : "border-border/60",
                      activeZoom === null ? (preset.slotClasses[slotIndex] ?? "") : "",
                    )}
                  >
                    <header className="flex h-7 shrink-0 items-center gap-1.5 border-b border-border/60 bg-muted/20 px-2 text-2xs">
                      <span
                        className={cn(
                          "inline-flex size-4 shrink-0 items-center justify-center rounded-sm font-mono text-2xs font-medium",
                          isFocused
                            ? "bg-foreground text-background"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        {slotIndex + 1}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-muted-foreground">
                        {ko ? "빈 분할 창" : "Empty pane"}
                      </span>
                      <Button
                        type="button"
                        size="icon-micro"
                        variant="ghost-muted"
                        aria-label={
                          activeZoom === slotIndex
                            ? ko
                              ? "창 복원"
                              : "Restore pane"
                            : ko
                              ? "창 확대"
                              : "Zoom pane"
                        }
                        onClick={() => toggleZoom(slotIndex)}
                      >
                        {activeZoom === slotIndex ? (
                          <MinimizeIcon aria-hidden className="size-3" />
                        ) : (
                          <MaximizeIcon aria-hidden className="size-3" />
                        )}
                      </Button>
                    </header>
                    <EmptyTerminalPane
                      ko={ko}
                      availableTabs={unslottedTabs}
                      onPickTab={(tabId) => assignSlot(slotIndex, tabId)}
                      onOpenTarget={(target) => openInSlot(slotIndex, target)}
                    />
                  </div>
                );
              })}
          </div>
        </SidebarInset>
      )}
    </DeviceTerminalContext>
  );
}
