import type { DesktopTmuxPane, EnvironmentId, HostStatusMetrics, ThreadId } from "@ntpo/contracts";
import type { FleetThread } from "@ntpo/client-runtime/state/fleet";
import { studyInfo } from "~/research/study/studyNavigation";
import { isConfigHost } from "./configuredGraph";
import { paneStatus, readablePanes, type DeviceSnapshot } from "./deviceTasks";
import {
  isFleetConnectionReachable,
  isFleetConnectionWait,
  type FleetConnection,
} from "./fleetConnection";
import {
  isRunning,
  needsAttention,
  type ExperimentHost,
  type FleetExperiment,
} from "./groupFleetExperiments";

export type FleetWorkPhase = "waiting" | "experiment" | "iterating" | "reporting";

const PHASE_LABELS: Record<FleetWorkPhase, readonly [string, string]> = {
  waiting: ["답변 대기", "Waiting"],
  experiment: ["실험 중", "Experiment"],
  iterating: ["개선 중", "Iterating"],
  reporting: ["결과 보고", "Reporting"],
};

export function fleetWorkPhaseLabel(phase: FleetWorkPhase, ko: boolean): string {
  return PHASE_LABELS[phase][ko ? 0 : 1];
}

const PHASE_ORDER: ReadonlyArray<FleetWorkPhase> = [
  "experiment",
  "iterating",
  "waiting",
  "reporting",
];

/** The phases with work in them, in the order the legend lists them. */
export function fleetActivePhases(counts: Record<FleetWorkPhase, number>) {
  return PHASE_ORDER.flatMap((phase) =>
    counts[phase] > 0 ? [{ phase, count: counts[phase] }] : [],
  );
}

export function fleetPhaseSummary(counts: Record<FleetWorkPhase, number>, ko: boolean): string {
  return fleetActivePhases(counts)
    .map(({ phase, count }) => `${fleetWorkPhaseLabel(phase, ko)} ${count}`)
    .join(" · ");
}

/** The work of several servers, phase by phase. */
export function fleetPhaseTotals(servers: ReadonlyArray<Pick<FleetTopologyServer, "phaseCounts">>) {
  const totals = { waiting: 0, experiment: 0, iterating: 0, reporting: 0 };
  for (const { phaseCounts } of servers)
    for (const phase of PHASE_ORDER) totals[phase] += phaseCounts[phase];
  return totals;
}

export interface FleetTopologyWorkItem {
  readonly id: string;
  readonly title: string;
  readonly phase: FleetWorkPhase;
  readonly kind: "agent" | "experiment" | "job";
  /** The agent or scheduler doing the work, such as "claude", "codex" or "qsub". */
  readonly provider?: string | undefined;
  /** Set only when the work itself names its GPUs. */
  readonly gpuIndices?: ReadonlyArray<number> | undefined;
  readonly threadId?: ThreadId | undefined;
  /** The ntpo server that holds the thread. One machine can run several. */
  readonly environmentId?: EnvironmentId | undefined;
  readonly paneKey?: string | undefined;
  readonly studyId?: string | undefined;
  readonly detail?: string | undefined;
}

export interface FleetTopologyGpuLane {
  readonly id: string;
  readonly gpuLabel: string;
  readonly gpuIndices: ReadonlyArray<number>;
  readonly busy: boolean;
  readonly items: ReadonlyArray<FleetTopologyWorkItem>;
}

export type FleetTopologyConnectionState = "connected" | "connecting" | "offline" | "unknown";

export interface FleetTopologyServer {
  readonly id: string;
  readonly label: string;
  readonly isLocal: boolean;
  readonly environmentId: EnvironmentId | null;
  readonly sshAlias: string | null;
  readonly connectionState: FleetTopologyConnectionState;
  readonly activeGpuCount: number;
  readonly totalGpuCount: number;
  /** Empty unless work is spread over separate GPUs or holds several at once. */
  readonly gpuLanes: ReadonlyArray<FleetTopologyGpuLane>;
  /** Active work that is not in a GPU lane. */
  readonly workItems: ReadonlyArray<FleetTopologyWorkItem>;
  readonly phaseCounts: Record<FleetWorkPhase, number>;
  /** No active work. A server whose connection is unknown may still be busy. */
  readonly isIdle: boolean;
}

/** All of a server's work. GPU lanes hang below the server's own line, so their work comes last. */
export function fleetServerItems(
  server: Pick<FleetTopologyServer, "gpuLanes" | "workItems">,
): ReadonlyArray<FleetTopologyWorkItem> {
  return [...server.workItems, ...server.gpuLanes.flatMap((lane) => lane.items)];
}

const MAX_GPU_INDEX = 32;
const ACTIVE_GPU_PERCENT = 5;
const CUDA_DEVICES = /CUDA_VISIBLE_DEVICES\s*=\s*["']?(\d+(?:,\d+)*)/giu;
// A load ("GPU 30%"), a size ("GPU 24 GB") or a count ("GPU 4개") is not an index.
const GPU_INDEX =
  /(?<![a-z])gpu[\s:#_-]*(\d{1,2})(?![\da-z]|\.\d|\s*%|\s*[gm]i?b(?![a-z])|\s*[개장])/giu;

/** The GPUs a text names. CUDA_VISIBLE_DEVICES decides when present; `gpu N` is only a name. */
export function parseGpuIndicesHint(text: string): ReadonlyArray<number> {
  const cuda = [...text.matchAll(CUDA_DEVICES)];
  const matches = cuda.length > 0 ? cuda : [...text.matchAll(GPU_INDEX)];
  const indices = matches.flatMap((match) => (match[1] ?? "").split(",").map(Number));
  return [...new Set(indices)].filter((index) => index < MAX_GPU_INDEX).sort((a, b) => a - b);
}

// `node` is how npm-installed agent CLIs appear in tmux; the desktop reads it as an agent too.
const AGENT_COMMAND =
  /^(?:claude|codex|opencode|gemini|grok|agy|pi|cursor|aider|goose|amp|copilot|node)$/iu;
const SCHEDULER_COMMAND = /^(?:qsub|sbatch)$/iu;
const GPU_SHELL_WRAPPER = /^(?:singularity|apptainer|[\w-]*gpu)$/iu;
const EXPERIMENT_COMMAND =
  /^(?:python[\d.]*|torchrun|accelerate|deepspeed|singularity|apptainer|[\w-]*gpu)$/iu;

/** The program alone, so arguments and paths stay out of the graph. */
export const programOf = (command: string) =>
  command.trim().split(/\s/u)[0]?.split("/").at(-1) ?? "";

/** A scheduler or a program that trains or measures, rather than an agent or a shell. */
export const isComputeProgram = (program: string) =>
  SCHEDULER_COMMAND.test(program) || EXPERIMENT_COMMAND.test(program);

/** Null when a pane is idle, over, or runs neither an agent nor an experiment. */
export interface FleetGpuOptions {
  readonly hasGpuMetrics: boolean;
  readonly hasActiveGpu: boolean;
}

export function gpuOptionsForHostMetrics(metrics: HostStatusMetrics | undefined): FleetGpuOptions {
  const gpus = metrics?.gpus ?? [];
  const hasActiveGpu = gpus.some((gpu) => gpu.utilizationPct >= ACTIVE_GPU_PERCENT);
  return { hasGpuMetrics: gpus.length > 0, hasActiveGpu };
}

export function paneWorkPhase(
  pane: DesktopTmuxPane,
  options?: { readonly hasGpuMetrics?: boolean; readonly hasActiveGpu?: boolean },
): FleetWorkPhase | null {
  switch (paneStatus(pane)) {
    case "needs_approval":
    case "waiting_input":
    case "unknown":
      return "waiting";
    case "working":
    case "running": {
      if (pane.jobState !== undefined) return "experiment";
      const program = programOf(pane.command);
      if (isComputeProgram(program)) {
        if (GPU_SHELL_WRAPPER.test(program)) {
          if (pane.agentState === undefined) return null;
          if (
            pane.agentState === "running" &&
            options?.hasGpuMetrics === true &&
            options.hasActiveGpu === false
          ) {
            return null;
          }
        }
        return "experiment";
      }
      return AGENT_COMMAND.test(program) ? "iterating" : null;
    }
    case "done":
      return "reporting";
    case "idle":
    case "failed":
    case "ended":
      return null;
  }
}

function paneItem(
  pane: DesktopTmuxPane,
  options?: { readonly hasGpuMetrics?: boolean; readonly hasActiveGpu?: boolean },
): FleetTopologyWorkItem | null {
  const program = programOf(pane.command);
  const phase = paneWorkPhase(pane, options);
  if (phase === null) return null;
  const agent = AGENT_COMMAND.test(program);
  const scheduler = SCHEDULER_COMMAND.test(program);
  const known = scheduler || (agent && program !== "node");
  // An agent's screen is prose about GPUs, not a claim on one.
  const hint = [pane.name, pane.command, agent ? "" : (pane.preview ?? "")].join("\n");
  return {
    id: "pane:" + pane.key,
    title: pane.name || program,
    phase,
    kind: agent ? "agent" : EXPERIMENT_COMMAND.test(program) ? "experiment" : "job",
    paneKey: pane.key,
    ...(known ? { provider: program.toLowerCase() } : {}),
    ...(program && program !== pane.name ? { detail: program } : {}),
    ...gpuClaim(phase, hint),
  };
}

export function experimentWorkPhase(exp: FleetExperiment): FleetWorkPhase | null {
  // `needsAttention` counts a result to review, so review is settled first.
  if (exp.review) return "reporting";
  if (needsAttention(exp)) return "waiting";
  return isRunning(exp) ? "experiment" : null;
}

function experimentItem(exp: FleetExperiment): FleetTopologyWorkItem | null {
  const { study, run } = exp;
  const phase = experimentWorkPhase(exp);
  if (phase === null) return null;
  return {
    id: "run:" + JSON.stringify([study.project.environmentId, study.project.id, run.runId]),
    title: studyInfo(study.state).title || study.project.title,
    phase,
    kind: "experiment",
    studyId: run.studyId,
    detail: run.conditionLabel,
    ...gpuClaim(phase, run.conditionLabel),
  };
}

export const THREAD_PHASES: Record<FleetThread["state"], FleetWorkPhase> = {
  attention: "waiting",
  running: "iterating",
  // A launch on an SSH host that is still starting or running, not a finished result.
  reported: "iterating",
};

function threadItem(thread: FleetThread): FleetTopologyWorkItem {
  const driver = thread.agentDriver;
  return {
    id: "thread:" + thread.key,
    title: thread.title,
    phase: THREAD_PHASES[thread.state],
    kind: "agent",
    ...(driver === null
      ? {}
      : { provider: driver === "claudeAgent" ? "claude" : driver, detail: thread.agentLabel }),
    ...(thread.ref === null
      ? {}
      : { threadId: thread.ref.threadId, environmentId: thread.ref.environmentId }),
  };
}

/** Work that is waiting or finished holds no GPU, whatever its name says. */
function gpuClaim(phase: FleetWorkPhase, text: string) {
  if (phase !== "experiment" && phase !== "iterating") return {};
  const gpuIndices = parseGpuIndicesHint(text);
  return gpuIndices.length > 0 ? { gpuIndices } : {};
}

function connectionStateOf(
  host: ExperimentHost,
  isLocal: boolean,
  listed: boolean,
  connection: FleetConnection | undefined,
): FleetTopologyConnectionState {
  if (isLocal) return "connected";
  const state = connection?.state ?? "unknown";
  // `isFleetConnectionReachable` accepts "unknown", so only a list that was read can vouch for it.
  if (isConfigHost(host) || state === "unknown") return listed ? "connected" : "unknown";
  if (isFleetConnectionReachable(state)) return "connected";
  return isFleetConnectionWait(state) ? "connecting" : "offline";
}

/** Puts work that names its GPUs on lanes. A busy GPU does not say whose work it runs. */
function splitByGpu(
  serverId: string,
  items: ReadonlyArray<FleetTopologyWorkItem>,
  activeGpus: ReadonlySet<number>,
  totalGpus: number,
): Pick<FleetTopologyServer, "gpuLanes" | "workItems"> {
  const lanes = new Map<
    string,
    { gpuIndices: ReadonlyArray<number>; items: FleetTopologyWorkItem[] }
  >();
  const rest: FleetTopologyWorkItem[] = [];
  for (const item of items) {
    const { gpuIndices } = item;
    if (gpuIndices === undefined) {
      rest.push(item);
      continue;
    }
    const key = gpuIndices.join("+");
    const lane = lanes.get(key) ?? { gpuIndices, items: [] };
    lane.items.push(item);
    lanes.set(key, lane);
  }
  // One GPU alone separates nothing, so the server stays a single compact node.
  const [only] = lanes.values();
  if (only === undefined || (lanes.size === 1 && only.gpuIndices.length === 1))
    return { gpuLanes: [], workItems: items };

  const gpuLanes = [...lanes]
    .map(([key, lane]) => ({
      id: `${serverId}:gpu:${key}`,
      gpuLabel: `GPU ${key}`,
      gpuIndices: lane.gpuIndices,
      busy: totalGpus === 0 || lane.gpuIndices.some((index) => activeGpus.has(index)),
      items: lane.items,
    }))
    .sort(
      (a, b) =>
        (a.gpuIndices[0] ?? 0) - (b.gpuIndices[0] ?? 0) ||
        a.gpuIndices.length - b.gpuIndices.length,
    );
  return { gpuLanes, workItems: rest };
}

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

type ListedServer = FleetTopologyServer & {
  readonly panes: readonly DesktopTmuxPane[] | null;
  readonly paneAliases: ReadonlyMap<string, string>;
};

/** Every machine with its active work. The order depends on names alone, so nodes never move. */
export function buildFleetTopology(input: {
  readonly hosts: ReadonlyArray<ExperimentHost>;
  /** Tmux lists by this device's SSH alias. */
  readonly deviceSnapshots: ReadonlyMap<string, DeviceSnapshot>;
  readonly connections: ReadonlyMap<string, FleetConnection>;
  readonly hostMetricsByMachineId?: ReadonlyMap<string, HostStatusMetrics | undefined> | undefined;
  readonly currentMachineId: string | null;
}): ReadonlyArray<ListedServer> {
  const servers = input.hosts.map((host): ListedServer => {
    const isLocal =
      input.currentMachineId === null ? host.local : host.id === input.currentMachineId;
    // Another machine's config can give the same alias to a different server.
    const aliases = [...host.localAliases];
    const panes: DesktopTmuxPane[] = [];
    const paneAliases = new Map<string, string>();
    let listedAlias: string | undefined;
    for (const alias of aliases) {
      const list = readablePanes(input.deviceSnapshots.get(alias));
      if (list === null) continue;
      if (listedAlias === undefined || (!panes.length && list.length)) listedAlias = alias;
      for (const pane of list) {
        if (paneAliases.has(pane.key)) continue;
        paneAliases.set(pane.key, alias);
        panes.push(pane);
      }
    }

    const gpus = input.hostMetricsByMachineId?.get(host.id)?.gpus ?? [];
    const activeGpus = new Set(
      gpus.flatMap((gpu, position) =>
        gpu.utilizationPct >= ACTIVE_GPU_PERCENT ? [gpu.index ?? position] : [],
      ),
    );
    const gpuOptions = gpuOptionsForHostMetrics(input.hostMetricsByMachineId?.get(host.id));
    const items = [
      ...host.experiments.map(experimentItem),
      ...host.threads.map(threadItem),
      ...panes.map((pane) => paneItem(pane, gpuOptions)),
    ].filter((item) => item !== null);
    const phaseCounts = { waiting: 0, experiment: 0, iterating: 0, reporting: 0 };
    for (const item of items) phaseCounts[item.phase] += 1;

    return {
      id: host.id,
      label: host.label,
      isLocal,
      environmentId: host.environmentId,
      panes: listedAlias === undefined ? null : panes,
      paneAliases,
      sshAlias: listedAlias ?? aliases[0] ?? null,
      connectionState: connectionStateOf(
        host,
        isLocal,
        listedAlias !== undefined,
        input.connections.get(host.id),
      ),
      activeGpuCount: activeGpus.size,
      totalGpuCount: gpus.length,
      ...splitByGpu(host.id, items, activeGpus, gpus.length),
      phaseCounts,
      isIdle: items.length === 0,
    };
  });
  return servers.sort(
    (a, b) =>
      Number(b.isLocal) - Number(a.isLocal) ||
      compareText(a.label.toLowerCase(), b.label.toLowerCase()) ||
      compareText(a.id, b.id),
  );
}
