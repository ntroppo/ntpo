import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentProject } from "@ntpo/client-runtime/state/models";
import type { FleetSnapshot } from "@ntpo/client-runtime/state/fleet";
import { matchFleetHostEntries } from "@ntpo/client-runtime/state/fleet-heat";
import type { DesktopDiscoveredSshHost } from "@ntpo/contracts";

import { useHomeStudies } from "~/research/home/useHomeStudies";
import { useProjects } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { fleetPageEnvironmentsAtom } from "~/state/fleet";
import { fleetHostReportsAtom } from "~/state/fleetHostMetrics";

import { useDeviceTasks } from "./deviceTasks";
import type { FleetConnection } from "./fleetConnection";
import { configuredAliases } from "./fleetDevices";
import { buildFleetTopology } from "./fleetTopologyModel";
import { groupFleetExperiments } from "./groupFleetExperiments";

const NO_PROJECTS: ReadonlyArray<EnvironmentProject> = [];

/**
 * Threads, study runs and tmux panes merged per server. It reads studies while mounted, so only
 * the open Fleet page uses it, and it hands those studies back so the graph can open one.
 */
export function useFleetTopology({
  graph,
  connections,
  currentMachineId,
  sshHosts,
  demo,
}: {
  /** The fleet with this device's SSH config hosts added. */
  readonly graph: FleetSnapshot;
  readonly connections: ReadonlyMap<string, FleetConnection>;
  readonly currentMachineId: string | null;
  readonly sshHosts: readonly DesktopDiscoveredSshHost[] | null;
  /** The demo fleet shows no real studies beside its fixed machines. */
  readonly demo: boolean;
}) {
  const environments = useAtomValue(fleetPageEnvironmentsAtom);
  const { reports } = useAtomValue(fleetHostReportsAtom);
  const primary = usePrimaryEnvironmentId();
  const projects = useProjects();
  const homeStudies = useHomeStudies(demo ? NO_PROJECTS : projects);
  const { devices } = useDeviceTasks();

  const entries = matchFleetHostEntries({
    machines: graph.machines,
    sshAliases: new Map(environments.map((env) => [env.environmentId, env.sshAliases])),
    reports,
    primaryEnvironmentId: primary,
  });
  const servers = buildFleetTopology({
    hosts: groupFleetExperiments(
      graph,
      environments,
      primary,
      homeStudies.entries,
      false,
      configuredAliases(sshHosts),
    ),
    deviceSnapshots: devices,
    connections,
    hostMetricsByMachineId: new Map([...entries].map(([id, entry]) => [id, entry.metrics])),
    currentMachineId,
  });
  return { servers, studies: homeStudies.entries };
}
