import type { FleetSnapshot, FleetThread } from "@ntpo/client-runtime/state/fleet";
import { fleetMachineSubtitle } from "@ntpo/client-runtime/state/fleet-machine-description";
import type { DesktopDiscoveredSshHost, ScopedThreadRef } from "@ntpo/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useState } from "react";

import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useOpenStudy } from "~/research/home/useOpenStudy";
import { useResearchLocale } from "~/research/i18n";
import { ListChecksIcon } from "~/components/solar";
import { useFleetCloudAgents } from "~/state/fleet";
import { buildThreadRouteParams } from "~/threadRoutes";

import { cn } from "../../lib/utils";
import { isConfigHost } from "./configuredGraph";
import { FleetCloudAgents } from "./FleetCloudAgents";
import type { FleetConnection } from "./fleetConnection";
import { fleetUncountedMachines } from "./fleetCount";
import { FleetLiveTopology } from "./FleetLiveTopology";
import { FleetServerWork } from "./FleetServerWork";
import { ConfiguredSshHost } from "./FleetTmux";
import { fleetPhaseSummary } from "./fleetTopologyModel";
import { FleetUncountedHosts } from "./FleetUncountedHosts";
import { useFleetTopology } from "./useFleetTopology";

function groupThreadsByMachine(threads: ReadonlyArray<FleetThread>) {
  const grouped = new Map<string, FleetThread[]>();
  for (const thread of threads) {
    const list = grouped.get(thread.machineId) ?? [];
    list.push(thread);
    grouped.set(thread.machineId, list);
  }
  return grouped;
}

/** The fleet graph and, below it, the work of the selected server or of every active one. */
export function FleetGraphPanel({
  snapshot,
  graph,
  connections,
  currentMachineId,
  loading,
  sshHosts,
  demo,
  selected,
  onSelect,
  onAddSsh,
}: {
  readonly snapshot: FleetSnapshot;
  /** The snapshot with this device's SSH config hosts added. */
  readonly graph: FleetSnapshot;
  readonly connections: ReadonlyMap<string, FleetConnection>;
  readonly currentMachineId: string | null;
  readonly loading: boolean;
  readonly sshHosts: readonly DesktopDiscoveredSshHost[] | null;
  readonly demo: boolean;
  readonly selected: string | null;
  readonly onSelect: (machineId: string | null) => void;
  readonly onAddSsh: (() => void) | undefined;
}) {
  const gt = useGT();
  const ko = useResearchLocale() === "ko";
  const cloudAgents = useFleetCloudAgents();
  const { servers: topology, studies } = useFleetTopology({
    graph,
    connections,
    currentMachineId,
    sshHosts,
    demo,
  });
  const navigate = useNavigate();
  const openStudy = useOpenStudy(useNewThreadHandler());
  const [studyFailed, setStudyFailed] = useState(false);

  function visitThread(ref: ScopedThreadRef) {
    void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
  }
  async function visitStudy(studyId: string) {
    setStudyFailed(false);
    const study = studies.find(({ state }) => state.study?.studyId === studyId);
    if (study === undefined) {
      setStudyFailed(true);
      return;
    }
    try {
      if (!(await openStudy(study))) setStudyFailed(true);
    } catch {
      setStudyFailed(true);
    }
  }

  const server = topology.find((candidate) => candidate.id === selected);
  const configured = server !== undefined && isConfigHost(server);
  const listed = server ? [server] : topology.filter((candidate) => !candidate.isIdle);
  // A server whose connection is unknown or away is not idle; the graph says which it is.
  const idle = topology.filter(
    (candidate) => candidate.isIdle && candidate.connectionState === "connected",
  );
  const machines = new Map(graph.machines.map((machine) => [machine.id, machine]));
  const threads = groupThreadsByMachine(snapshot.threads);
  const { totals } = snapshot;
  const uncounted = fleetUncountedMachines(snapshot.machines, connections);
  const empty = !loading && listed.length === 0 && uncounted.length === 0;

  const phases = { waiting: 0, experiment: 0, iterating: 0, reporting: 0 };
  for (const { phaseCounts } of topology) {
    phases.waiting += phaseCounts.waiting;
    phases.experiment += phaseCounts.experiment;
    phases.iterating += phaseCounts.iterating;
    phases.reporting += phaseCounts.reporting;
  }

  const summary = fleetPhaseSummary(phases, ko);

  return (
    <div className="flex flex-col gap-6">
      <FleetLiveTopology
        servers={topology}
        selectedMachineId={selected}
        onSelectMachine={(machineId) => {
          setStudyFailed(false);
          onSelect(machineId);
        }}
        loading={loading}
        onOpenThread={visitThread}
        onOpenStudy={(studyId) => void visitStudy(studyId)}
      />
      {studyFailed ? (
        <p role="alert" className="text-sm text-destructive">
          {ko
            ? "연구를 열지 못했어요. 프로젝트 연결을 확인해 주세요."
            : "Could not open this study. Check the project connection."}
        </p>
      ) : null}
      <div className="flex flex-col gap-4">
        {server ? null : (
          <p
            className={cn(
              "text-sm text-muted-foreground",
              empty && "flex flex-col items-center gap-3 py-9 text-center",
            )}
            role="status"
          >
            {empty && <ListChecksIcon className="size-7 text-muted-foreground/70" aria-hidden />}
            <span>
              {summary
                ? `${ko ? "전체" : "All servers"} · ${summary}`
                : gt("Nothing running on {machines, plural, one {# machine} other {# machines}}", {
                    machines: totals.machines,
                  })}
              {uncounted.length > 0 ? " " : null}
              <FleetUncountedHosts hosts={uncounted} />.
              {loading ? " " + gt("Checking SSH hosts and cloud machines…") : null}
            </span>
          </p>
        )}

        {listed.map((entry) => {
          const machine = machines.get(entry.id);
          return (
            <FleetServerWork
              key={entry.id}
              server={entry}
              threads={threads.get(entry.id) ?? []}
              subtitle={machine ? fleetMachineSubtitle(machine, gt) : null}
              panesListed={configured}
              ko={ko}
            />
          );
        })}
        {configured ? (
          <ConfiguredSshHost key={server.id} alias={server.label} ko={ko} onAddSsh={onAddSsh} />
        ) : null}

        {!server && idle.length > 0 && listed.length > 0 ? (
          <p className="text-meta text-muted-foreground">
            {ko ? "대기" : "Idle"}: {idle.map((entry) => entry.label).join(", ")}
          </p>
        ) : null}
        {server ? null : <FleetCloudAgents groups={cloudAgents} />}
      </div>
    </div>
  );
}
