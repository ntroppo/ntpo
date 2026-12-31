import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { cn } from "~/lib/utils";
import { useResearchLocale } from "~/research/i18n";
import { useRegisteredSshHosts } from "~/state/registeredSshHosts";
import { RegisterDevices } from "./RegisterDevices";
import {
  canOpenTerminalWorkspaces,
  useTerminalWorkspaceLauncher,
} from "../fleet/terminalWorkspaceRequest";
import { useOpenServerChat } from "~/hooks/useOpenServerChat";
import { AGENT_OPTIONS, serverChatLabel } from "../quickChatAgents";
import { Columns2Icon, XIcon } from "../solar";
import { CollapsibleRegion, DisclosureChevron } from "../ui/collapsible";
import { SidebarTool } from "./SidebarTool";
import { SidebarDeviceTasks } from "./SidebarDeviceTasks";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { fleetEnvironmentsAtom, useFleetSummary } from "~/state/fleet";

import {
  deviceCounts,
  paneIsWorking,
  paneNeedsAttention,
  useDeviceTasks,
} from "../fleet/deviceTasks";
import { fleetView, sidebarDevices } from "../fleet/fleetDevices";

export function SidebarDevices({ onNavigate }: { onNavigate?: () => void }) {
  const ko = useResearchLocale() === "ko";
  const { machines } = useFleetSummary();
  const environments = useAtomValue(fleetEnvironmentsAtom);
  const navigate = useNavigate();
  const primary = usePrimaryEnvironmentId();
  const tasks = useDeviceTasks();
  const workspaces = useTerminalWorkspaceLauncher();
  const { openServerChat, opening } = useOpenServerChat();
  const open = useAtomSet(fleetView);
  const saved = environments.flatMap((e) => e.sshAliases);
  const { data, enabled, refresh, aliases: registered, save } = useRegisteredSshHosts(saved);
  // oxlint-disable-next-line ntpo/react-effect-budget -- refresh the shared SSH config when returning from an external editor.
  useEffect(() => {
    if (!enabled) return;
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [enabled, refresh]);
  const devices = sidebarDevices(machines, environments, primary, data);
  const [dockOpen, setDockOpen] = useState(true);
  const [expandedDevices, setExpandedDevices] = useState<ReadonlySet<string>>(() => new Set());
  if (!devices.length && !enabled) return null;
  const totalRunning = devices.reduce((sum, { machine, aliases }) => {
    const alias = aliases[0];
    const snapshot = alias ? tasks.devices.get(alias) : undefined;
    const panes = snapshot && "panes" in snapshot ? snapshot.panes : [];
    return sum + deviceCounts(panes).running + (machine?.running ?? 0);
  }, 0);
  const toggleDevice = (key: string) =>
    setExpandedDevices((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const anyExpandable = devices.some(({ aliases }) => {
    const alias = aliases[0];
    const snapshot = alias ? tasks.devices.get(alias) : undefined;
    const panes = snapshot && "panes" in snapshot ? snapshot.panes : [];
    return !!alias && panes.some((pane) => paneNeedsAttention(pane) || paneIsWorking(pane));
  });
  const title = ko ? "기기" : "Devices";
  return (
    <section
      aria-label={title}
      className="mx-2 mt-2 min-w-0 border-t border-sidebar-border/70 pt-2 pb-1"
    >
      <div className="flex items-center justify-between gap-1 pr-1">
        {devices.length > 0 ? (
          <button
            type="button"
            aria-expanded={dockOpen}
            onClick={() => setDockOpen((open) => !open)}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-left text-xs font-medium text-sidebar-muted-foreground outline-hidden hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <DisclosureChevron open={dockOpen} placement="leading" />
            <span className="truncate">{title}</span>
            <span className="tabular-nums text-sidebar-muted-foreground/80">{devices.length}</span>
            {totalRunning > 0 ? (
              <span className="ml-auto shrink-0 tabular-nums text-info-foreground/90">
                {ko ? `실행 ${totalRunning}` : `Running ${totalRunning}`}
              </span>
            ) : null}
          </button>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-1 px-2 py-1 text-xs font-medium text-sidebar-muted-foreground">
            <span className="truncate">{title}</span>
          </div>
        )}
        {enabled ? <RegisterDevices ko={ko} saved={saved} /> : null}
      </div>
      <CollapsibleRegion open={dockOpen && devices.length > 0}>
        <ul className="mt-0.5 space-y-0.5">
          {devices.map(({ key, label, machine, aliases }) => {
            const alias = aliases[0];
            const name = [label, ...aliases.filter((a) => a !== label)].join(" · ");
            const snapshot = alias ? tasks.devices.get(alias) : undefined;
            const panes = snapshot && "panes" in snapshot ? snapshot.panes : [];
            const { running, idle } = deviceCounts(panes);
            const total = running + (machine?.running ?? 0);
            const connected =
              !!machine ||
              snapshot?.kind === "list" ||
              (snapshot?.kind === "loading" && snapshot.refreshing);
            const state = connected
              ? null
              : snapshot?.kind === "loading"
                ? ko
                  ? "확인 중…"
                  : "Checking…"
                : snapshot?.kind === "error"
                  ? ko
                    ? "연결 실패"
                    : "Connection failed"
                  : ko
                    ? "연결 안 됨"
                    : "Not connected";
            const counts = [
              state,
              machine?.attention ? (ko ? "할 일 " : "To do ") + machine.attention : null,
              total ? (ko ? "실행 " : "Running ") + total : null,
              idle ? (ko ? "대기 " : "Idle ") + idle : null,
            ]
              .filter(Boolean)
              .join(" · ");
            // An empty device search opens all machines for a device without an alias.
            const show = () => {
              open({ panel: "ssh", alias: alias ?? "" });
              if (alias) void tasks.refresh(alias);
              onNavigate?.();
            };
            const environmentId = connected ? machine?.environmentId : undefined;
            const terminals = !!alias && canOpenTerminalWorkspaces();
            const removable = !machine && !!alias && registered.includes(alias);
            const hasExpandableTasks =
              !!alias && panes.some((pane) => paneNeedsAttention(pane) || paneIsWorking(pane));
            const isExpanded = expandedDevices.has(key);
            return (
              <li key={key}>
                <div className="group/device relative flex items-center">
                  {hasExpandableTasks ? (
                    <SidebarTool
                      aria-expanded={isExpanded}
                      label={
                        isExpanded
                          ? ko
                            ? `${name} 작업 접기`
                            : `Collapse ${name} tasks`
                          : ko
                            ? `${name} 작업 펼치기`
                            : `Expand ${name} tasks`
                      }
                      onClick={() => toggleDevice(key)}
                    >
                      <DisclosureChevron open={isExpanded} placement="leading" />
                    </SidebarTool>
                  ) : anyExpandable ? (
                    <span aria-hidden className="size-6 shrink-0" />
                  ) : null}
                  <Link
                    to="/fleet"
                    onClick={(event) => {
                      if (
                        event.button === 0 &&
                        !event.ctrlKey &&
                        !event.metaKey &&
                        !event.shiftKey &&
                        !event.altKey
                      )
                        show();
                    }}
                    aria-label={[name, connected ? (ko ? "연결됨" : "Connected") : null, counts]
                      .filter(Boolean)
                      .join(" · ")}
                    title={name}
                    className="flex h-8 min-w-0 flex-1 items-center gap-2.5 rounded-md px-2 text-left outline-hidden hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "size-1.5 shrink-0 rounded-full",
                        connected ? "bg-success" : "border border-sidebar-muted-foreground",
                      )}
                    />
                    <span className="min-w-0 flex-1 truncate text-sm text-sidebar-foreground">
                      {name}
                    </span>
                    <span
                      className={cn(
                        "shrink-0 text-xs tabular-nums",
                        connected && total > 0
                          ? "text-info-foreground/90"
                          : "text-sidebar-muted-foreground",
                        (environmentId || terminals || removable) &&
                          "pointer-fine:group-has-focus-visible/device:hidden pointer-fine:group-hover/device:hidden",
                      )}
                    >
                      {counts}
                    </span>
                  </Link>
                  {environmentId || terminals || removable ? (
                    <div className="flex items-center pointer-fine:absolute pointer-fine:right-0 pointer-fine:opacity-0 group-hover/device:static group-hover/device:opacity-100 group-has-focus-visible/device:static group-has-focus-visible/device:opacity-100">
                      {environmentId
                        ? AGENT_OPTIONS.map(({ driver, name: agent, Icon }) => (
                            <SidebarTool
                              key={driver}
                              label={serverChatLabel(name, agent, ko)}
                              disabled={opening}
                              onClick={() => {
                                void openServerChat({ environmentId, driver });
                                onNavigate?.();
                              }}
                            >
                              <Icon aria-hidden className="size-3.5" />
                            </SidebarTool>
                          ))
                        : null}
                      {terminals ? (
                        <SidebarTool
                          label={ko ? `${name} 워크스페이스 열기` : `Open ${name} workspace`}
                          onClick={() => {
                            workspaces.openForDevice(alias);
                            onNavigate?.();
                          }}
                        >
                          <Columns2Icon />
                        </SidebarTool>
                      ) : null}
                      {removable ? (
                        <SidebarTool
                          label={ko ? alias + " 목록에서 빼기" : "Remove " + alias + " from list"}
                          onClick={() => save((prev) => prev.filter((n) => n !== alias))}
                        >
                          <XIcon />
                        </SidebarTool>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                <CollapsibleRegion open={Boolean(alias && isExpanded)}>
                  {alias ? (
                    <SidebarDeviceTasks
                      alias={alias}
                      panes={panes}
                      ko={ko}
                      onNavigate={onNavigate}
                      onShowDevice={() => {
                        show();
                        void navigate({ to: "/fleet" });
                      }}
                    />
                  ) : null}
                </CollapsibleRegion>
              </li>
            );
          })}
        </ul>
      </CollapsibleRegion>
    </section>
  );
}
