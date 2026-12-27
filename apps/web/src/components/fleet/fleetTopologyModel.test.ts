import type { FleetThread } from "@ntpo/client-runtime/state/fleet";
import {
  EnvironmentId,
  ThreadId,
  type DesktopTmuxPane,
  type HostGpuMetric,
  type HostStatusMetrics,
  type ResearchStudyRun,
} from "@ntpo/contracts";
import { describe, expect, it } from "vite-plus/test";
import type { HomeStudy } from "~/research/home/useHomeStudies";
import { configHostId } from "./configuredGraph";
import type { DeviceSnapshot } from "./deviceTasks";
import type { FleetConnection, FleetConnectionState } from "./fleetConnection";
import {
  buildFleetTopology,
  fleetWorkPhaseLabel,
  parseGpuIndicesHint,
  type FleetTopologyServer,
} from "./fleetTopologyModel";
import type { ExperimentHost, FleetExperiment } from "./groupFleetExperiments";

function host(id: string, overrides: Partial<ExperimentHost> = {}): ExperimentHost {
  return {
    id,
    environmentId: null,
    label: id,
    aliases: new Set(),
    localAliases: new Set(),
    via: null,
    experiments: [],
    threads: [],
    local: false,
    ssh: true,
    ...overrides,
  };
}

const configHost = (alias: string) =>
  host(configHostId(alias), {
    label: alias,
    aliases: new Set([alias]),
    localAliases: new Set([alias]),
  });

const pane = (key: string, overrides: Partial<DesktopTmuxPane> = {}): DesktopTmuxPane => ({
  key,
  session: "$1",
  name: key,
  window: 0,
  index: 0,
  command: "python",
  attached: 0,
  dead: false,
  ...overrides,
});

const list = (...panes: DesktopTmuxPane[]): DeviceSnapshot => ({ kind: "list", panes });

const connection = (state: FleetConnectionState): FleetConnection => ({
  state,
  label: state,
  reason: null,
});

const gpu = (utilizationPct: number, index?: number): HostGpuMetric => ({
  name: "GPU",
  utilizationPct,
  ...(index === undefined ? {} : { index }),
});

const metrics = (...gpus: HostGpuMetric[]): HostStatusMetrics => ({
  sampledAt: 1,
  cpuUtilization: null,
  cpuCount: 8,
  availableMemoryBytes: 1,
  totalMemoryBytes: 2,
  loadAvg: null,
  disk: null,
  threads: { running: 0, waiting: 0, queued: 0 },
  quotas: [],
  gpus,
});

const thread = (state: FleetThread["state"], overrides: Partial<FleetThread> = {}): FleetThread =>
  ({
    key: state,
    machineId: "lab",
    ref: null,
    title: state,
    agentKey: "claude",
    agentLabel: "Claude",
    agentDriver: "claudeAgent",
    state,
    createdAt: null,
    reportedBy: null,
    subagents: [],
    ...overrides,
  }) as FleetThread;

function experiment(
  runId: string,
  run: Partial<ResearchStudyRun> = {},
  flags: Partial<Pick<FleetExperiment, "review" | "blocked">> = {},
): FleetExperiment {
  return {
    study: {
      project: { environmentId: EnvironmentId.make("desk"), id: "project", title: "Project" },
      state: { study: { hypothesis: "Batching helps" }, questions: [], runs: [], targets: [] },
    } as unknown as HomeStudy,
    run: {
      runId,
      studyId: "study",
      conditionLabel: runId,
      status: "running",
      execution: "running",
      ...run,
    } as ResearchStudyRun,
    review: false,
    blocked: false,
    ...flags,
  };
}

/** One config host "lab" listing these panes. */
function lab(panes: DesktopTmuxPane[], gpus: HostGpuMetric[] = []): FleetTopologyServer {
  const [server] = buildFleetTopology({
    hosts: [configHost("lab")],
    deviceSnapshots: new Map([["lab", list(...panes)]]),
    connections: new Map(),
    hostMetricsByMachineId: new Map([[configHostId("lab"), metrics(...gpus)]]),
    currentMachineId: null,
  });
  return server!;
}

const lanesOf = (server: FleetTopologyServer) =>
  server.gpuLanes.map((lane) => [lane.gpuLabel, lane.items.map((item) => item.title)]);
const titles = (server: FleetTopologyServer) => server.workItems.map((item) => item.title);

it("names each phase in Korean and English", () => {
  const phases = ["waiting", "experiment", "iterating", "reporting"] as const;
  expect(phases.map((phase) => fleetWorkPhaseLabel(phase, true))).toEqual([
    "답변 대기",
    "실험 중",
    "개선 중",
    "결과 보고",
  ]);
  expect(phases.map((phase) => fleetWorkPhaseLabel(phase, false))).toEqual([
    "Waiting",
    "Experiment",
    "Iterating",
    "Reporting",
  ]);
});

describe("parseGpuIndicesHint", () => {
  it.each([
    ["CUDA_VISIBLE_DEVICES=0 python train.py", [0]],
    ["CUDA_VISIBLE_DEVICES=1,0,1 torchrun", [0, 1]],
    ['export CUDA_VISIBLE_DEVICES="2,3"', [2, 3]],
    ["gpu0", [0]],
    ["gpu:1", [1]],
    ["GPU 2", [2]],
    ["train_gpu3_lr1e-4", [3]],
    ["gpu1 and gpu0", [0, 1]],
    ["CUDA_VISIBLE_DEVICES=2 python eval.py --name gpu0", [2]],
    ["CUDA_VISIBLE_DEVICES=31,32", [31]],
  ])("reads %j", (text, expected) => {
    expect(parseGpuIndicesHint(text)).toEqual(expected);
  });

  it.each([
    "",
    "python train.py",
    "CUDA_VISIBLE_DEVICES=",
    "CUDA_VISIBLE_DEVICES=-1",
    "GPU 30% used",
    "GPU 24 GB",
    "GPU 80GB",
    "GPU 4개",
    "--gpus 2",
    "gpu 99",
  ])("finds no index in %j", (text) => {
    expect(parseGpuIndicesHint(text)).toEqual([]);
  });
});

describe("work items", () => {
  it("counts a pane once when two aliases reach the same server", () => {
    const [server] = buildFleetTopology({
      hosts: [host("lab", { localAliases: new Set(["lab-a", "lab-b"]) })],
      deviceSnapshots: new Map([
        ["lab-a", list(pane("one"))],
        ["lab-b", list(pane("one"), pane("two"))],
      ]),
      connections: new Map(),
      currentMachineId: null,
    });
    expect(titles(server!)).toEqual(["one", "two"]);
    expect(server!.phaseCounts.experiment).toBe(2);
  });

  it("uses the route with running work when the first alias lists no panes", () => {
    const [server] = buildFleetTopology({
      hosts: [host("lab", { localAliases: new Set(["lab-a", "lab-b"]) })],
      deviceSnapshots: new Map([
        ["lab-a", list()],
        ["lab-b", list(pane("train"))],
      ]),
      connections: new Map(),
      currentMachineId: null,
    });
    expect(server).toMatchObject({
      sshAlias: "lab-b",
      phaseCounts: { experiment: 1 },
      workItems: [{ paneKey: "train" }],
    });
  });

  it("does not read an alias that only another machine's SSH config defines", () => {
    const [server] = buildFleetTopology({
      hosts: [host("lab", { aliases: new Set(["shared"]) })],
      deviceSnapshots: new Map([["shared", list(pane("one"))]]),
      connections: new Map(),
      currentMachineId: null,
    });
    expect(server).toMatchObject({ isIdle: true, sshAlias: null, connectionState: "unknown" });
  });

  it.each([
    ["a shell waiting for approval", { command: "bash", agentState: "needs_approval" }, "waiting"],
    ["an agent waiting for input", { command: "claude", agentState: "waiting_input" }, "waiting"],
    ["a finished job", { command: "", jobState: "done" }, "reporting"],
    ["a running job", { command: "", jobState: "running" }, "experiment"],
    ["qsub", { command: "qsub", agentState: "running" }, "experiment"],
    ["a versioned Python", { command: "python3.11" }, "experiment"],
    ["a cluster GPU shell", { command: "coss_agpu", agentState: "running" }, "experiment"],
    ["Python at its own prompt", { command: "python", agentState: "waiting_input" }, "waiting"],
    ["a job whose state was lost", { command: "", jobState: "unknown" }, "waiting"],
    ["a working agent", { command: "codex", agentState: "working" }, "iterating"],
    ["an agent with no reading yet", { command: "claude" }, "iterating"],
  ] as const)("classifies %s", (_, overrides, phase) => {
    expect(lab([pane("one", overrides)]).workItems).toMatchObject([{ phase }]);
  });

  it.each([
    ["an idle shell", { command: "zsh", agentState: "idle" }],
    ["a shell with no reading", { command: "bash" }],
    ["an exited program", { command: "python", dead: true }],
    ["an unread gpu wrapper shell", { command: "gpu" }],
    ["an idle gpu wrapper shell", { command: "coss_agpu", agentState: "idle" }],
    ["a program that is neither agent nor experiment", { command: "vim", agentState: "running" }],
    ["a failed job", { command: "", jobState: "failed" }],
  ] as const)("leaves out %s", (_, overrides) => {
    expect(lab([pane("one", overrides)])).toMatchObject({ workItems: [], isIdle: true });
  });

  it("ignores a running GPU shell wrapper when reported GPU utilization is idle", () => {
    const idleGpu = buildFleetTopology({
      hosts: [
        host("gpu-box", {
          aliases: new Set(["gpu-box"]),
          localAliases: new Set(["gpu-box"]),
        }),
      ],
      deviceSnapshots: new Map([
        ["gpu-box", list(pane("gpu", { command: "gpu", agentState: "running" }))],
      ]),
      connections: new Map(),
      hostMetricsByMachineId: new Map([
        [
          "gpu-box",
          {
            gpus: [{ index: 0, utilizationPct: 0, memoryUsedBytes: 0, memoryTotalBytes: 1000 }],
          } as never,
        ],
      ]),
      currentMachineId: null,
    })[0]!;
    expect(idleGpu.workItems).toEqual([]);
    expect(idleGpu.isIdle).toBe(true);

    const busyGpu = buildFleetTopology({
      hosts: [
        host("gpu-box", {
          aliases: new Set(["gpu-box"]),
          localAliases: new Set(["gpu-box"]),
        }),
      ],
      deviceSnapshots: new Map([
        ["gpu-box", list(pane("gpu", { command: "gpu", agentState: "running" }))],
      ]),
      connections: new Map(),
      hostMetricsByMachineId: new Map([
        [
          "gpu-box",
          {
            gpus: [{ index: 0, utilizationPct: 45, memoryUsedBytes: 500, memoryTotalBytes: 1000 }],
          } as never,
        ],
      ]),
      currentMachineId: null,
    })[0]!;
    expect(busyGpu.workItems).toMatchObject([{ phase: "experiment" }]);
  });

  it("names the program without its path, arguments or screen text", () => {
    const [qsub, claude] = lab([
      pane("train", { command: "/usr/bin/qsub -l gpu=1 run.sh", preview: "PID 4242" }),
      pane("claude", { command: "claude", agentState: "working" }),
    ]).workItems;
    expect(qsub).toEqual({
      id: "pane:train",
      title: "train",
      phase: "experiment",
      kind: "job",
      provider: "qsub",
      paneKey: "train",
      detail: "qsub",
    });
    expect(claude).toEqual({
      id: "pane:claude",
      title: "claude",
      phase: "iterating",
      kind: "agent",
      provider: "claude",
      paneKey: "claude",
    });
  });

  it("classifies threads and study runs, and counts them with panes", () => {
    // A second ntpo server on the same machine.
    const ref = { environmentId: EnvironmentId.make("lab-2"), threadId: ThreadId.make("t1") };
    const [server] = buildFleetTopology({
      hosts: [
        host("lab", {
          localAliases: new Set(["lab"]),
          threads: [thread("attention"), thread("running", { ref }), thread("reported")],
          experiments: [
            experiment("live"),
            experiment("lost", { transportState: "disconnected" }),
            experiment("failed", { status: "failed", execution: "failed" }, { blocked: true }),
            // A failure with an open next step is a result to review, not a question.
            experiment("result", { status: "failed" }, { blocked: true, review: true }),
            experiment("queued", { status: "queued", execution: "not_started" }),
          ],
        }),
      ],
      deviceSnapshots: new Map([["lab", list(pane("train"))]]),
      connections: new Map(),
      currentMachineId: null,
    });
    expect(server!.workItems.map((item) => [item.detail ?? item.title, item.phase])).toEqual([
      ["live", "experiment"],
      ["lost", "waiting"],
      ["failed", "waiting"],
      ["result", "reporting"],
      ["Claude", "waiting"],
      ["Claude", "iterating"],
      ["Claude", "iterating"],
      ["python", "experiment"],
    ]);
    expect(server!.workItems[0]).toMatchObject({ title: "Batching helps", studyId: "study" });
    expect(server!.workItems[5]).toMatchObject({ ...ref, provider: "claude" });
    expect(server!.phaseCounts).toEqual({
      waiting: 3,
      experiment: 2,
      iterating: 2,
      reporting: 1,
    });
    expect(server!.isIdle).toBe(false);
  });
});

describe("connection state", () => {
  const stateOf = (
    machine: ExperimentHost,
    state?: FleetConnectionState,
    snapshot?: DeviceSnapshot,
    currentMachineId: string | null = null,
  ) =>
    buildFleetTopology({
      hosts: [machine],
      deviceSnapshots: new Map(snapshot ? [["lab", snapshot]] : []),
      connections: new Map(state ? [[machine.id, connection(state)]] : []),
      currentMachineId,
    })[0]?.connectionState;

  it.each([
    ["connected", "connected"],
    ["connecting", "connecting"],
    ["reconnecting", "connecting"],
    ["offline", "offline"],
    ["unreachable", "offline"],
    ["unknown", "unknown"],
    [undefined, "unknown"],
  ] as const)("shows a %s machine as %s", (state, expected) => {
    expect(stateOf(host("m"), state)).toBe(expected);
  });

  it("trusts an SSH config host only once its tmux list was read", () => {
    expect(stateOf(configHost("lab"))).toBe("unknown");
    expect(stateOf(configHost("lab"), undefined, { kind: "error", code: "timeout" })).toBe(
      "unknown",
    );
    expect(stateOf(configHost("lab"), undefined, list())).toBe("connected");
  });

  it("keeps the last list while it is read again, but not during a first read", () => {
    const loading = (refreshing: boolean) =>
      ({ kind: "loading", refreshing, panes: [], failed: undefined }) as const;
    expect(stateOf(configHost("lab"), undefined, loading(true))).toBe("connected");
    expect(stateOf(configHost("lab"), undefined, loading(false))).toBe("unknown");
  });

  it("always shows the local machine as connected", () => {
    expect(stateOf(host("m", { local: true }), "offline")).toBe("connected");
    expect(stateOf(host("m"), "offline", undefined, "m")).toBe("connected");
  });
});

describe("GPU lanes", () => {
  it("gives experiments that name different GPUs a lane each", () => {
    const server = lab(
      [
        pane("a", { preview: "CUDA_VISIBLE_DEVICES=5 python train.py" }),
        pane("b", { preview: "CUDA_VISIBLE_DEVICES=6 python train.py" }),
      ],
      [gpu(0, 4), gpu(90, 5), gpu(5, 6)],
    );
    expect(lanesOf(server)).toEqual([
      ["GPU 5", ["a"]],
      ["GPU 6", ["b"]],
    ]);
    expect(server.gpuLanes[0]).toMatchObject({
      gpuIndices: [5],
      busy: true,
      items: [{ gpuIndices: [5] }],
    });
    expect(server).toMatchObject({
      workItems: [],
      activeGpuCount: 2,
      totalGpuCount: 3,
      phaseCounts: { experiment: 2 },
      isIdle: false,
    });
  });

  it("uses list positions for a host that reports no index", () => {
    const server = lab([pane("gpu0"), pane("gpu1"), pane("gpu2")], [gpu(50), gpu(4), gpu(50)]);
    expect(server.gpuLanes.map((lane) => [lane.gpuLabel, lane.busy])).toEqual([
      ["GPU 0", true],
      ["GPU 1", false],
      ["GPU 2", true],
    ]);
  });

  it("groups an explicit multi-GPU claim into one shared lane", () => {
    const server = lab(
      [pane("a", { preview: "CUDA_VISIBLE_DEVICES=1,0 torchrun train.py" })],
      [gpu(90), gpu(90)],
    );
    expect(lanesOf(server)).toEqual([["GPU 0+1", ["a"]]]);
  });

  it("keeps experiments that name no GPU under the server, in whatever order they arrive", () => {
    const panes = [
      pane("a"),
      pane("b gpu0"),
      pane("c"),
      pane("d gpu1"),
      pane("chat", { command: "claude" }),
    ];
    for (const ordered of [panes, panes.toReversed()]) {
      const server = lab(ordered, [gpu(90), gpu(90), gpu(90), gpu(90)]);
      expect(lanesOf(server)).toEqual([
        ["GPU 0", ["b gpu0"]],
        ["GPU 1", ["d gpu1"]],
      ]);
      expect(titles(server).toSorted()).toEqual(["a", "c", "chat"]);
      expect(server.workItems.every((item) => item.gpuIndices === undefined)).toBe(true);
      expect(server.phaseCounts).toMatchObject({ experiment: 4, iterating: 1 });
    }
  });

  it.each([
    ["one experiment on two active GPUs", [pane("a")], [gpu(90), gpu(90)]],
    ["two experiments on two active GPUs", [pane("a"), pane("b")], [gpu(90), gpu(90)]],
    ["two experiments on one active GPU", [pane("a"), pane("b")], [gpu(90), gpu(4)]],
    ["two experiments without a GPU", [pane("a"), pane("b")], []],
    ["one experiment that names one GPU", [pane("gpu0")], [gpu(90), gpu(90)]],
    ["no work on busy GPUs", [], [gpu(90), gpu(90)]],
    [
      "two agents on two active GPUs",
      [pane("a", { command: "claude" }), pane("b", { command: "codex" })],
      [gpu(90), gpu(90)],
    ],
    [
      "finished jobs that name GPUs",
      [pane("gpu0", { jobState: "done" }), pane("gpu1", { jobState: "done" })],
      [gpu(0), gpu(0)],
    ],
  ] as const)("draws no lanes for %s", (_, panes, gpus) => {
    const server = lab([...panes], [...gpus]);
    expect(server.gpuLanes).toEqual([]);
    expect(titles(server)).toEqual(panes.map((item) => item.name));
  });
});

it("orders servers by local machine, label and id, whatever they are doing", () => {
  const order = (busy: string) =>
    buildFleetTopology({
      hosts: [
        host("2", { label: "beta" }),
        host("1", { label: "Beta" }),
        host("3", { label: "alpha" }),
        host("4", { label: "zeta", local: true }),
      ].map((machine) =>
        machine.id === busy ? { ...machine, threads: [thread("attention")] } : machine,
      ),
      deviceSnapshots: new Map(),
      connections: new Map([[busy, connection("connected")]]),
      currentMachineId: null,
    }).map((server) => server.id);
  expect(order("1")).toEqual(["4", "3", "1", "2"]);
  expect(order("2")).toEqual(["4", "3", "1", "2"]);
});
