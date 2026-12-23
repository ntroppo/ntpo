import { useGT } from "gt-react";
import type { FleetMachine, FleetThread } from "@ntpo/client-runtime/state/fleet";
import { FLEET_HEAT_LABEL, FLEET_HEAT_TIERS } from "@ntpo/client-runtime/state/fleet-heat";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { fleetView } from "./fleetDevices";
import { configuredGraph } from "./configuredGraph";
import { ConfiguredSshHost } from "./FleetTmux";
import { useRegisteredSshHosts } from "~/state/registeredSshHosts";

import { usePrimaryEnvironmentId } from "~/state/environments";
import { fleetPageEnvironmentsAtom } from "~/state/fleet";
import { useAtomValue, useAtom } from "@effect/atom-react";
import { useResearchLocale } from "~/research/i18n";
import { FleetExperiments } from "./FleetExperiments";

import { isElectron } from "../../env";
import { useNowWhile } from "../../hooks/useNowWhile";
import { cn } from "../../lib/utils";
import { useFleetCloudAgents, useFleetSnapshot } from "../../state/fleet";
import { useFleetHostMetrics } from "../../state/fleetHostMetrics";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { OpenWorkspaces } from "../../research/shell/OpenWorkspaces";
import { Button } from "../ui/button";
import { Tabs, TabsList, TabsPanel, TabsTab } from "../ui/tabs";
import { SidebarInset } from "../ui/sidebar";
import { GitForkIcon, ListChecksIcon, ServerIcon, SettingsIcon } from "~/components/solar";
import { ConnectionCatalogUnreadableAlert } from "../desktop/ConnectionCatalogUnreadableNotice";
import { FleetCloudAgents } from "./FleetCloudAgents";
import { FleetGraph } from "./FleetGraph";
import { FleetSummaryBar } from "./FleetSummaryBar";
import {
  fleetMachineSubtitle,
  fleetMachineWork,
  isFleetMachineBusy as isBusy,
} from "@ntpo/client-runtime/state/fleet-machine-description";
import {
  fleetConnectionLegend,
  isFleetConnectionReachable,
  isFleetConnectionWait,
  UNKNOWN_FLEET_CONNECTION,
} from "./fleetConnection";
import { FleetConnectionIcon } from "./FleetConnectionGlyph";
import { fleetUncountedMachines } from "./fleetCount";
import { fleetHeatDemo } from "./fleetHeatDemo";
import { slowConnectionWaits } from "./fleetTelemetry";
import { FleetNoteHead } from "./FleetGraphGuide";
import { FleetThreadList, STATE_LABEL } from "./FleetThreadList";
import { FleetUncountedHosts } from "./FleetUncountedHosts";

const HEAT_DOT = {
  warm: "bg-heat-warm",
  hot: "bg-heat-hot",
  burning: "bg-heat-burning",
} as const;

/** Dev builds draw a fixed fleet in every heat tier at /fleet?fleetDemo=heat, for screenshots. */
const readHeatDemo = () =>
  import.meta.env.DEV && new URLSearchParams(window.location.search).get("fleetDemo") === "heat"
    ? fleetHeatDemo()
    : null;

function groupThreadsByMachine(threads: ReadonlyArray<FleetThread>) {
  const grouped = new Map<string, FleetThread[]>();
  for (const thread of threads) {
    const list = grouped.get(thread.machineId) ?? [];
    list.push(thread);
    grouped.set(thread.machineId, list);
  }
  return grouped;
}

/** Everything running across connected machines, as a graph and a list grouped by machine. */
export function FleetPage() {
  const [{ panel: rawPanel, alias }, setView] = useAtom(fleetView);
  const panel = rawPanel === "graph" ? "graph" : "ssh";
  const setPanel = (value: string) => setView({ panel: value === "graph" ? "graph" : "ssh" });
  const navigate = useNavigate();
  const ko = useResearchLocale() === "ko";
  const openConnections = () => {
    void navigate({ to: "/settings/connections" });
  };
  const addSsh = window.desktopBridge ? () => openConnections() : undefined;
  const gt = useGT();
  const live = useFleetSnapshot();
  const liveHeat = useFleetHostMetrics();
  const cloudAgents = useFleetCloudAgents();
  const [demo] = useState(readHeatDemo);
  const { snapshot, connections, currentMachineId, loading } =
    demo === null ? live : { ...demo, loading: false };
  const primary = usePrimaryEnvironmentId();
  const environments = useAtomValue(fleetPageEnvironmentsAtom);
  const ssh = useRegisteredSshHosts(
    environments.flatMap((e) => e.sshAliases),
    !demo,
  );
  const graph =
    panel === "graph" ? configuredGraph(snapshot, ssh.data, environments, primary) : snapshot;
  const heat = demo?.heat ?? liveHeat;
  // A coarse check while an attempt has not yet turned slow; nothing ticks once it has.
  const waiting = [...connections.values()].some((connection) =>
    isFleetConnectionWait(connection.state),
  );
  const now = useNowWhile(waiting, 5_000);
  const slowIds = [...slowConnectionWaits(connections, now)].join("\n");
  // Derived from the joined ids, so the compiler keeps one Set until the slow set changes.
  const slowMachineIds = new Set(slowIds === "" ? [] : slowIds.split("\n"));
  const [selected, setSelected] = useState<string | null>(null);
  const selectedMachine = snapshot.machines.find((machine) => machine.id === selected) ?? null;
  const configured =
    !selectedMachine && selected ? graph.machines.find((m) => m.id === selected) : undefined;
  const toggleMachine = (machineId: string) =>
    setSelected((current) => (current === machineId ? null : machineId));
  const threadsByMachine = groupThreadsByMachine(snapshot.threads);
  const listed = (selectedMachine ? [selectedMachine] : snapshot.machines).filter(isBusy);
  // A host that is away or blocked is not idle; its row in Connections says why.
  const reachable = (machine: FleetMachine) =>
    isFleetConnectionReachable((connections.get(machine.id) ?? UNKNOWN_FLEET_CONNECTION).state);
  const idle = selectedMachine
    ? []
    : snapshot.machines.filter((machine) => !isBusy(machine) && reachable(machine));
  const connectionLegend = fleetConnectionLegend(connections.values());
  const heatLegend = FLEET_HEAT_TIERS.flatMap((tier) =>
    tier !== "normal" && [...heat.values()].some((entry) => entry.tier === tier) ? [tier] : [],
  );
  const { totals } = snapshot;
  const uncounted = fleetUncountedMachines(snapshot.machines, connections);

  const empty =
    selectedMachine === null &&
    !loading &&
    listed.length === 0 &&
    uncounted.length === 0 &&
    !totals.reported;
  const work = (
    <div className="flex flex-col gap-4">
      {selectedMachine === null && (
        <p
          className={cn(
            "text-sm text-muted-foreground",
            empty && "flex flex-col items-center gap-3 py-9 text-center",
          )}
          role="status"
        >
          {empty && <ListChecksIcon className="size-7 text-muted-foreground/70" aria-hidden />}
          <span>
            {totals.running + totals.attention === 0
              ? gt("Nothing running on {machines, plural, one {# machine} other {# machines}}", {
                  machines: totals.machines,
                })
              : gt(
                  "{running, plural, one {# thread} other {# threads}} running, {attention} need you, on {machines, plural, one {# machine} other {# machines}}",
                  {
                    running: totals.running,
                    attention: totals.attention,
                    machines: totals.machines,
                  },
                )}
            {uncounted.length > 0 ? " " : null}
            <FleetUncountedHosts hosts={uncounted} />.
            {totals.reported > 0
              ? " " +
                gt(
                  "{count, plural, one {# launch} other {# launches}} on SSH hosts as last reported.",
                  { count: totals.reported },
                )
              : null}
            {loading ? " " + gt("Checking SSH hosts and cloud machines…") : null}
          </span>
        </p>
      )}
      {selectedMachine ? (
        <div className="flex items-center gap-2 text-sm">
          <span className="inline-flex items-center gap-1.5">
            {gt("Showing {machine}", { machine: selectedMachine.label })}
          </span>
          <Button size="compact" variant="ghost" onClick={() => setSelected(null)}>
            {gt("Show all")}
          </Button>
        </div>
      ) : null}

      {listed.map((machine) => {
        const subtitle = fleetMachineSubtitle(machine, gt);
        return (
          <section key={machine.id} aria-label={machine.label} className="flex flex-col gap-1">
            <button
              type="button"
              aria-pressed={selected === machine.id}
              onClick={() => toggleMachine(machine.id)}
              className="flex items-baseline gap-2 rounded-md text-left outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <span className="text-sm font-medium">{machine.label}</span>
              {subtitle !== null ? (
                <span className="text-xs text-muted-foreground">{subtitle}</span>
              ) : null}
              <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                {fleetMachineWork(machine, gt)}
              </span>
            </button>
            <FleetThreadList korean={ko} threads={threadsByMachine.get(machine.id) ?? []} />
          </section>
        );
      })}

      {idle.length > 0 && listed.length > 0 ? (
        <p className="text-xs text-muted-foreground">
          {gt("Idle: {machines}", {
            machines: idle.map((machine) => machine.label).join(", "),
          })}
        </p>
      ) : null}
      {selectedMachine && listed.length === 0 ? (
        <p className="text-sm text-muted-foreground">{gt("Nothing running on this machine.")}</p>
      ) : null}

      {selectedMachine ? null : <FleetCloudAgents groups={cloudAgents} />}
    </div>
  );

  return (
    <SidebarInset>
      <div className="flex h-dvh min-h-0 flex-col overflow-hidden">
        <WorkspacePageHeader electron={isElectron} className="gap-2">
          <h1 className="shrink-0">{gt("Fleet")}</h1>
          <OpenWorkspaces />
        </WorkspacePageHeader>
        <main className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
          <WorkspacePageContainer width="expanded">
            <ConnectionCatalogUnreadableAlert />
            <Tabs
              value={panel}
              onValueChange={(value) => {
                if (value === "graph" || value === "ssh") ssh.refresh();
                setPanel(String(value));
              }}
            >
              <div className="@container mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-3">
                <TabsList aria-label={gt("Fleet")} className="w-fit">
                  <TabsTab value="ssh">
                    <ServerIcon className="hidden size-4 shrink-0 @min-[20rem]:block" aria-hidden />
                    {ko ? "기기와 작업" : "Devices & tasks"}
                  </TabsTab>
                  <TabsTab value="graph">
                    <GitForkIcon
                      className="hidden size-4 shrink-0 @min-[20rem]:block"
                      aria-hidden
                    />
                    {gt("Fleet graph")}
                  </TabsTab>
                </TabsList>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-xs text-muted-foreground"
                  render={<Link to="/settings/connections" />}
                >
                  <SettingsIcon className="size-3.5" aria-hidden />
                  {ko ? "연결 설정" : "Connection settings"}
                </Button>
              </div>
              <FleetSummaryBar snapshot={snapshot} />
              <TabsPanel value="ssh">
                {panel === "ssh" ? (
                  <FleetExperiments
                    snapshot={snapshot}
                    connections={connections}
                    onManage={openConnections}
                    key={alias}
                    initialAlias={alias}
                    onAddSsh={addSsh}
                  />
                ) : null}
              </TabsPanel>
              <TabsPanel value="graph">
                <div className="flex flex-col gap-4">
                  <section
                    aria-label={gt("Fleet graph")}
                    className="@container/fleet-graph overflow-hidden rounded-lg border bg-card"
                    onKeyDown={(event) => {
                      if (event.key === "Escape" && selected !== null) setSelected(null);
                    }}
                  >
                    <FleetGraph
                      snapshot={graph}
                      connections={connections}
                      currentMachineId={currentMachineId}
                      selectedMachineId={selected}
                      onSelectMachine={toggleMachine}
                      heat={heat}
                      slowMachineIds={slowMachineIds}
                    />
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t bg-background/40 px-4 py-2.5 text-xs text-muted-foreground">
                      {(["running", "attention", "reported"] as const).map((state) => (
                        <span key={state} className="inline-flex items-center gap-1.5">
                          <FleetNoteHead state={state} />
                          {gt(STATE_LABEL[state], {
                            $context: "Thread status in the Fleet graph legend",
                          })}
                        </span>
                      ))}
                      {connectionLegend.length > 0 ? (
                        <span aria-hidden className="hidden h-3 w-px bg-border sm:block" />
                      ) : null}
                      {connectionLegend.map((entry) => (
                        <span key={entry.label} className="inline-flex items-center gap-1.5">
                          <FleetConnectionIcon state={entry.state} />
                          {gt(entry.label)}
                        </span>
                      ))}
                      {heatLegend.length > 0 ? (
                        <span aria-hidden className="hidden h-3 w-px bg-border sm:block" />
                      ) : null}
                      {heatLegend.map((tier) => (
                        <span key={tier} className="inline-flex items-center gap-1.5">
                          <span aria-hidden className={cn("size-2 rounded-full", HEAT_DOT[tier])} />
                          {gt(FLEET_HEAT_LABEL[tier])}
                        </span>
                      ))}
                      <span className="ml-auto hidden text-muted-foreground/80 @min-[40rem]/fleet-graph:inline">
                        {gt("Select a machine to show only its threads.")}
                      </span>
                    </div>
                  </section>

                  {configured ? (
                    <ConfiguredSshHost
                      key={configured.id}
                      alias={configured.label}
                      ko={ko}
                      onAddSsh={addSsh}
                    />
                  ) : (
                    work
                  )}
                </div>
              </TabsPanel>
            </Tabs>
          </WorkspacePageContainer>
        </main>
      </div>
    </SidebarInset>
  );
}
