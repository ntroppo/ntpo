import { useGT } from "gt-react";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { fleetView } from "./fleetDevices";
import { configuredGraph } from "./configuredGraph";
import { useRegisteredSshHosts } from "~/state/registeredSshHosts";

import { usePrimaryEnvironmentId } from "~/state/environments";
import { fleetPageEnvironmentsAtom } from "~/state/fleet";
import { useAtomValue, useAtom } from "@effect/atom-react";
import { useResearchLocale } from "~/research/i18n";
import { FleetExperiments } from "./FleetExperiments";

import { isElectron } from "../../env";
import { useFleetSnapshot } from "../../state/fleet";
import { useFleetHostMetrics } from "../../state/fleetHostMetrics";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { OpenWorkspaces } from "../../research/shell/OpenWorkspaces";
import { Tabs, TabsList, TabsPanel, TabsTab } from "../ui/tabs";
import { SidebarInset } from "../ui/sidebar";
import { GitForkIcon, ServerIcon } from "~/components/solar";
import { ConnectionCatalogUnreadableAlert } from "../desktop/ConnectionCatalogUnreadableNotice";
import { FleetConnectionMenu } from "./FleetConnectionMenu";
import { FleetGraphPanel } from "./FleetGraphPanel";
import { FleetSummaryBar } from "./FleetSummaryBar";
import { fleetHeatDemo } from "./fleetHeatDemo";

/** Dev builds draw a fixed fleet at /fleet?fleetDemo=heat, for screenshots. */
const readHeatDemo = () =>
  import.meta.env.DEV && new URLSearchParams(window.location.search).get("fleetDemo") === "heat"
    ? fleetHeatDemo()
    : null;

/** Everything running across connected machines, as a graph and a list grouped by machine. */
export function FleetPage() {
  const [{ panel: rawPanel, alias }, setView] = useAtom(fleetView);
  const panel = rawPanel === "graph" ? "graph" : "ssh";
  const setPanel = (value: string) => setView({ panel: value === "graph" ? "graph" : "ssh" });
  const navigate = useNavigate();
  const ko = useResearchLocale() === "ko";
  const title = ko ? "서버 현황" : "Servers";
  const openConnections = () => {
    void navigate({ to: "/settings/connections" });
  };
  const addSsh = window.desktopBridge ? () => openConnections() : undefined;
  const gt = useGT();
  const live = useFleetSnapshot();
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
  // Mounting this refreshes the host reports that the summary bar and the graph read.
  useFleetHostMetrics();
  const [selected, setSelected] = useState<string | null>(null);

  return (
    <SidebarInset>
      <div className="flex h-dvh min-h-0 flex-col overflow-hidden">
        <WorkspacePageHeader electron={isElectron} className="gap-2">
          <h1 className="shrink-0">{title}</h1>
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
              <div className="@container mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
                <TabsList aria-label={title} className="w-fit">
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
                <div className="ml-auto flex min-w-0 items-start gap-1">
                  <FleetSummaryBar
                    snapshot={snapshot}
                    graph={graph}
                    connections={connections}
                    currentMachineId={currentMachineId}
                    sshHosts={ssh.data}
                    demo={demo !== null}
                  />
                  <FleetConnectionMenu ko={ko} onManage={openConnections} onAddSsh={addSsh} />
                </div>
              </div>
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
                {panel === "graph" ? (
                  <FleetGraphPanel
                    snapshot={snapshot}
                    graph={graph}
                    connections={connections}
                    currentMachineId={currentMachineId}
                    loading={loading}
                    sshHosts={ssh.data}
                    demo={demo !== null}
                    selected={selected}
                    onSelect={setSelected}
                    onAddSsh={addSsh}
                  />
                ) : null}
              </TabsPanel>
            </Tabs>
          </WorkspacePageContainer>
        </main>
      </div>
    </SidebarInset>
  );
}
