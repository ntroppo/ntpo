import type { FleetThread } from "@ntpo/client-runtime/state/fleet";
import type { DesktopTmuxPane, ResearchStudyState } from "@ntpo/contracts";
import type { HomeStudy } from "~/research/home/useHomeStudies";

import {
  paneIsWorking,
  paneNeedsAttention,
  paneStatus,
  readablePanes,
  type DeviceSnapshot,
} from "./deviceTasks";
import type { FleetConnectionState } from "./fleetConnection";
import {
  isRunning,
  needsAttention,
  type ExperimentHost,
  type FleetExperiment,
} from "./groupFleetExperiments";

export type FleetWorkFilter = "all" | "attention" | "working";

/** The one definition of each filter. The tab counts, the tray and the rows all read it. */
export const WORK_FILTERS: Record<
  FleetWorkFilter,
  {
    readonly pane: (pane: DesktopTmuxPane) => boolean;
    readonly run: (experiment: FleetExperiment) => boolean;
    readonly thread: (thread: FleetThread) => boolean;
  }
> = {
  all: { pane: () => true, run: () => true, thread: () => true },
  attention: {
    pane: paneNeedsAttention,
    run: needsAttention,
    thread: (thread) => thread.state === "attention",
  },
  working: {
    pane: paneIsWorking,
    run: isRunning,
    thread: (thread) => thread.state === "running",
  },
};

export interface PendingDecision {
  readonly study: HomeStudy;
  readonly question: ResearchStudyState["questions"][number];
}

type ServerWork = Pick<ExperimentHost, "id" | "label" | "environmentId"> & {
  /** This device's SSH route to the server. */
  readonly alias: string | undefined;
  readonly panes: readonly DesktopTmuxPane[];
  readonly paneAliases?: ReadonlyMap<string, string>;
  readonly experiments: readonly FleetExperiment[];
  readonly threads: readonly FleetThread[];
};

export type FleetAttentionServer = Pick<ServerWork, "id" | "label" | "environmentId" | "alias">;

export type FleetAttentionTone = "waiting" | "failed" | "reporting";

export type FleetAttentionItem = { readonly key: string; readonly tone: FleetAttentionTone } & (
  | ({ readonly kind: "decision" } & PendingDecision)
  | {
      readonly kind: "pane";
      readonly server: FleetAttentionServer;
      readonly pane: DesktopTmuxPane;
    }
  | {
      readonly kind: "thread";
      readonly server: FleetAttentionServer;
      readonly thread: FleetThread;
    }
  | {
      readonly kind: "run";
      readonly server: FleetAttentionServer;
      readonly experiment: FleetExperiment;
    }
);

const TONES: ReadonlyArray<FleetAttentionTone> = ["waiting", "failed", "reporting"];

/** Two aliases can reach the same server, so a pane counts once however many lists hold it. */
function distinctPanes(servers: ReadonlyArray<ServerWork>) {
  const seen = new Set<string>();
  return servers.flatMap((server) =>
    server.panes.flatMap((pane) => {
      const key = JSON.stringify(["pane", server.id, pane.key]);
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ server, pane, key }];
    }),
  );
}

/** What waits for the person: requests first, then failed or unknown work, then results. */
export function fleetAttentionItems(
  decisions: ReadonlyArray<PendingDecision>,
  servers: ReadonlyArray<ServerWork>,
): ReadonlyArray<FleetAttentionItem> {
  const { pane: paneWaits, run: runWaits, thread: threadWaits } = WORK_FILTERS.attention;
  const items: FleetAttentionItem[] = [
    ...decisions.map(({ study, question }) => ({
      kind: "decision" as const,
      tone: "waiting" as const,
      key: JSON.stringify([
        "decision",
        study.project.environmentId,
        study.project.id,
        study.state.study?.studyId,
      ]),
      study,
      question,
    })),
    ...distinctPanes(servers).flatMap(({ server, pane, key }) =>
      paneWaits(pane)
        ? [
            {
              kind: "pane" as const,
              tone: paneStatus(pane) === "unknown" ? ("failed" as const) : ("waiting" as const),
              key,
              server: { ...server, alias: server.paneAliases?.get(pane.key) ?? server.alias },
              pane,
            },
          ]
        : [],
    ),
    ...servers.flatMap((server) =>
      server.threads.filter(threadWaits).map((thread) => ({
        kind: "thread" as const,
        tone: "waiting" as const,
        key: "thread:" + thread.key,
        server,
        thread,
      })),
    ),
    ...servers.flatMap((server) =>
      server.experiments.filter(runWaits).map((experiment) => ({
        kind: "run" as const,
        tone: experiment.review ? ("reporting" as const) : ("failed" as const),
        key: JSON.stringify([
          "run",
          experiment.study.project.environmentId,
          experiment.study.project.id,
          experiment.run.runId,
        ]),
        server,
        experiment,
      })),
    ),
  ];
  return TONES.flatMap((tone) => items.filter((item) => item.tone === tone));
}

export function fleetWorkingCount(servers: ReadonlyArray<ServerWork>): number {
  const { pane, run, thread } = WORK_FILTERS.working;
  let count = distinctPanes(servers).filter((entry) => pane(entry.pane)).length;
  for (const server of servers)
    count += server.experiments.filter(run).length + server.threads.filter(thread).length;
  return count;
}

/** The state to show for a server that ntpo, SSH, or both can reach. */
export function serverConnection(
  savedState: FleetConnectionState,
  device: DeviceSnapshot | undefined,
): FleetConnectionState {
  if (savedState === "connected" || readablePanes(device)) return "connected";
  return device?.kind === "loading" && savedState === "unknown" ? "connecting" : savedState;
}

export type FleetServerGroup = "active" | "check" | "idle";

/**
 * A server is idle only when every way in was read and none has work. One that does not answer, or
 * whose SSH sessions were not read, may still be busy.
 */
export function fleetServerGroup({
  work,
  savedState,
  device,
  readsPanes,
  environmentFailed,
}: {
  readonly work: Pick<ExperimentHost, "experiments" | "threads">;
  readonly savedState: FleetConnectionState;
  readonly device: DeviceSnapshot | undefined;
  /** This device has an SSH route to the server and can list its sessions. */
  readonly readsPanes: boolean;
  readonly environmentFailed?: boolean;
}): FleetServerGroup {
  if (savedState === "offline" || environmentFailed) return "check";
  const panes = readablePanes(device);
  if (
    work.experiments.length > 0 ||
    work.threads.length > 0 ||
    panes?.some((pane) => paneStatus(pane) !== "idle")
  )
    return "active";
  if (serverConnection(savedState, device) !== "connected") return "check";
  return readsPanes && panes === null ? "check" : "idle";
}
