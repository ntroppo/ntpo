import "~/index.css";
import { RegistryProvider } from "@effect/atom-react";
import { EnvironmentId, ThreadId, type DesktopTmuxPane, type HostGpuMetric } from "@ntpo/contracts";
import { type ComponentProps, useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { researchLocaleScope } from "~/research/harness.testkit";
import { captureBoard } from "~/research/shell/researchBoard.testkit";
import { render, stubGlobal } from "../../../test/render";
import { configHostId } from "./configuredGraph";
import { useDeviceActions } from "./deviceTasks";
import { presentFleetConnection } from "./fleetConnection";
import { FleetLiveTopology } from "./FleetLiveTopology";
import { FleetServerWork } from "./FleetServerWork";
import { buildFleetTopology, type FleetTopologyServer } from "./fleetTopologyModel";
import type { ExperimentHost } from "./groupFleetExperiments";

const state = vi.hoisted(() => ({
  openServerChat: vi.fn(async (_input: unknown) => true),
  openTerminal: vi.fn(),
  agents: (id: string): string[] | null =>
    id === "bare" ? [] : id === "loading" ? null : ["antigravity", "claudeAgent", "codex"],
}));
vi.mock("~/hooks/useOpenServerChat", async (original) => ({
  ...(await original<typeof import("~/hooks/useOpenServerChat")>()),
  useOpenServerChat: () => ({ openServerChat: state.openServerChat, opening: false }),
}));
vi.mock("~/state/server", async (original) =>
  (await import("~/components/connectedAgents.testkit")).serverStateWithAgents(
    await original<typeof import("~/state/server")>(),
    (id) => state.agents(id),
  ),
);
vi.mock("./terminalWorkspaceRequest", () => ({
  canOpenTerminalWorkspaces: () => true,
  useTerminalWorkspaceLauncher: () => ({ openTerminal: state.openTerminal }),
}));
vi.mock("~/state/environments", async (original) => ({
  ...(await original<typeof import("~/state/environments")>()),
  usePrimaryEnvironmentId: () => EnvironmentId.make("desk"),
}));

interface Machine {
  readonly id: string;
  readonly panes?: ReadonlyArray<DesktopTmuxPane>;
  readonly gpus?: ReadonlyArray<number>;
  /** False for a host only this device's SSH config names. */
  readonly ntpo?: boolean;
  readonly local?: boolean;
}

const pane = (name: string, overrides: Partial<DesktopTmuxPane> = {}): DesktopTmuxPane => ({
  key: name,
  session: "$1",
  name,
  window: 0,
  index: 0,
  command: "python",
  attached: 0,
  dead: false,
  ...overrides,
});

function topology(...machines: Machine[]): ReadonlyArray<FleetTopologyServer> {
  const all = [{ id: "0-p18", local: true }, ...machines] satisfies Machine[] as Machine[];
  const hostId = ({ id, ntpo }: Machine) => (ntpo === false ? configHostId(id) : id);
  return buildFleetTopology({
    hosts: all.map((machine): ExperimentHost => ({
      id: hostId(machine),
      environmentId: machine.ntpo === false ? null : EnvironmentId.make(machine.id),
      label: machine.id,
      aliases: new Set([machine.id]),
      localAliases: new Set(machine.local ? [] : [machine.id]),
      via: null,
      experiments: [],
      threads: [],
      local: machine.local === true,
      ssh: machine.ntpo === false,
    })),
    deviceSnapshots: new Map(
      all.flatMap(({ id, panes }) => (panes ? [[id, { kind: "list", panes }] as const] : [])),
    ),
    connections: new Map(
      all.map((machine) => [
        machine.id,
        presentFleetConnection({ phase: "connected", error: null }),
      ]),
    ),
    hostMetricsByMachineId: new Map(
      all.map((machine) => [
        hostId(machine),
        {
          sampledAt: 1,
          cpuUtilization: null,
          cpuCount: 8,
          availableMemoryBytes: 1,
          totalMemoryBytes: 2,
          loadAvg: null,
          disk: null,
          threads: { running: 0, waiting: 0, queued: 0 },
          quotas: [],
          gpus: (machine.gpus ?? []).map((utilizationPct, index): HostGpuMetric => ({
            name: "GPU",
            utilizationPct,
            index,
          })),
        },
      ]),
    ),
    currentMachineId: "0-p18",
  });
}

function Harness({
  servers,
  onSelect,
  ...open
}: {
  readonly servers: ReadonlyArray<FleetTopologyServer>;
  readonly onSelect?: (id: string | null) => void;
} & Pick<ComponentProps<typeof FleetLiveTopology>, "onOpenThread" | "onOpenStudy">) {
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <FleetLiveTopology
      servers={servers}
      selectedMachineId={selected}
      onSelectMachine={(id) => {
        setSelected(id);
        onSelect?.(id);
      }}
      {...open}
    />
  );
}

const mixed = [
  pane("train_lm"),
  pane("refactor", { command: "codex", agentState: "working" }),
  pane("review", { command: "claude", agentState: "waiting_input" }),
  pane("eval_done", { command: "", jobState: "done" }),
];

const split = [
  pane("a", { preview: "CUDA_VISIBLE_DEVICES=0 python train.py" }),
  pane("b", { preview: "CUDA_VISIBLE_DEVICES=1 python train.py" }),
];

const lanes = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>("[data-gpu-lane]")].map(
    (lane) => lane.dataset.gpuLane,
  );
const works = (container: HTMLElement) => container.querySelectorAll("[data-topology-work]");
const edges = (container: HTMLElement, selector = "") =>
  [...container.querySelectorAll<SVGPathElement>(`path[data-edge]${selector}`)].map(
    (edge) => edge.dataset.edge,
  );

it("keeps an idle server on one line without GPU lanes or work, even when its GPUs report", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(1200, 800);
  await using screen = await render(
    <Harness servers={topology({ id: "gpu-01", gpus: [90, 90] })} />,
  );
  const server = screen.getByRole("button", { name: "gpu-01 대기" });
  await expect.element(server).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: /0-p18 이 기기 연결 1대/ }))
    .toBeVisible();
  expect(server.element().getBoundingClientRect().height).toBeLessThan(36);
  expect(lanes(screen.container)).toEqual([]);
  expect(works(screen.container)).toHaveLength(0);
});

it("labels each piece of mixed work with its phase and joins it to its server", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(1200, 800);
  await using screen = await render(<Harness servers={topology({ id: "gpu-01", panes: mixed })} />);
  await expect
    .element(
      screen.getByRole("button", { name: "gpu-01 실험 중 1 작업 중 1 답변 대기 1 결과 보고 1" }),
    )
    .toBeVisible();
  for (const name of [
    "train_lm 실험 중",
    "refactor 작업 중",
    "review 답변 대기",
    "eval_done 결과 보고",
  ])
    await expect.element(screen.getByRole("button", { name })).toBeVisible();
  await expect.element(screen.getByText(/쉬는/)).not.toBeInTheDocument();
  await vi.waitFor(() => expect(edges(screen.container)).toHaveLength(5));
});

it("gives independent GPU experiments a lane and a branch each", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(1200, 800);
  await using screen = await render(
    <Harness servers={topology({ id: "gpu-01", panes: split, gpus: [90, 90] })} />,
  );
  await vi.waitFor(() =>
    expect(edges(screen.container)).toEqual([
      "hub>in:gpu-01",
      "lane:gpu-01:gpu:0>work:gpu-01\npane:a",
      "lane:gpu-01:gpu:1>work:gpu-01\npane:b",
    ]),
  );
  expect(lanes(screen.container)).toEqual(["GPU 0", "GPU 1"]);
});

it("draws one shared lane for a run on two GPUs", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(1200, 800);
  const shared = pane("ddp", { preview: "CUDA_VISIBLE_DEVICES=0,1 torchrun train.py" });
  await using screen = await render(
    <Harness servers={topology({ id: "gpu-01", panes: [shared], gpus: [90, 90] })} />,
  );
  await vi.waitFor(() => expect(edges(screen.container)).toHaveLength(2));
  expect(lanes(screen.container)).toEqual(["GPU 0+1"]);
});

it("selects a server or its work, highlights the path and offers quick actions", async () => {
  using _locale = researchLocaleScope("ko");
  state.openServerChat.mockClear();
  state.openTerminal.mockClear();
  const onSelect = vi.fn();
  await page.viewport(1200, 800);
  await using screen = await render(
    <Harness
      servers={topology(
        { id: "gpu-01", panes: split, gpus: [90, 90] },
        { id: "gpu-02", panes: mixed },
      )}
      onSelect={onSelect}
    />,
  );
  const footer = screen.getByRole("group", { name: "선택한 서버" });
  await expect.element(footer).not.toBeInTheDocument();

  await screen.getByRole("button", { name: "a GPU 0 실험 중", exact: true }).click();
  expect(onSelect).toHaveBeenLastCalledWith("gpu-01");
  await vi.waitFor(() =>
    expect(edges(screen.container, "[data-active]")).toEqual([
      "hub>in:gpu-01",
      "lane:gpu-01:gpu:0>work:gpu-01\npane:a",
    ]),
  );

  await screen.getByRole("button", { name: /^gpu-02/ }).click();
  expect(onSelect).toHaveBeenLastCalledWith("gpu-02");
  await footer.getByRole("button", { name: "Codex 대화" }).click();
  expect(state.openServerChat).toHaveBeenCalledExactlyOnceWith({
    environmentId: "gpu-02",
    driver: "codex",
  });
  await footer.getByRole("button", { name: "터미널" }).click();
  expect(state.openTerminal).toHaveBeenCalledExactlyOnceWith({
    target: { alias: "gpu-02", mode: "shell" },
    title: "gpu-02 · 터미널",
  });

  await footer.getByRole("button", { name: "전체 보기" }).click();
  expect(onSelect).toHaveBeenLastCalledWith(null);
  await expect.element(footer).not.toBeInTheDocument();
});

it("opens the selected thread or study before offering a new chat", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(1200, 800);
  const onOpenThread = vi.fn();
  const onOpenStudy = vi.fn();
  const threadId = ThreadId.make("thread-1");
  const servers = topology({ id: "gpu-01" }).map((server): FleetTopologyServer =>
    server.id !== "gpu-01"
      ? server
      : {
          ...server,
          isIdle: false,
          workItems: [
            { id: "t1", title: "ablation", phase: "waiting", kind: "agent", threadId },
            {
              id: "t2",
              title: "refactor",
              phase: "iterating",
              kind: "agent",
              threadId,
              environmentId: EnvironmentId.make("gpu-01-second"),
            },
            { id: "r1", title: "warmup", phase: "experiment", kind: "experiment", studyId: "s1" },
          ],
        },
  );
  const chosen = { onOpenThread, onOpenStudy };
  await using screen = await render(<Harness servers={servers} {...chosen} />);
  const footer = screen.getByRole("group", { name: "선택한 서버" });
  const firstAction = () => footer.getByRole("button").first();

  await screen.getByRole("button", { name: "ablation 답변 대기" }).click();
  await expect.element(firstAction()).toHaveTextContent("답변 확인");
  await captureBoard("fleet-selection-thread");
  await firstAction().click();
  expect(onOpenThread).toHaveBeenLastCalledWith({ environmentId: "gpu-01", threadId });

  await screen.getByRole("button", { name: "refactor 작업 중" }).click();
  await expect.element(firstAction()).toHaveTextContent("대화 열기");
  await firstAction().click();
  expect(onOpenThread).toHaveBeenLastCalledWith({ environmentId: "gpu-01-second", threadId });

  await screen.getByRole("button", { name: "warmup 실험 중" }).click();
  await expect.element(firstAction()).toHaveTextContent("연구 열기");
  await firstAction().click();
  expect(onOpenStudy).toHaveBeenCalledExactlyOnceWith("s1");

  await screen.rerender(<Harness servers={servers} />);
  await expect.element(firstAction()).toHaveAccessibleName("Antigravity 대화");
});

function ReadDevice({ alias }: { readonly alias: string }) {
  const { refresh } = useDeviceActions();
  return (
    <button type="button" onClick={() => void refresh(alias)}>
      read
    </button>
  );
}

it("attaches the selected tmux pane, and opens a plain shell for a background job", async () => {
  using _locale = researchLocaleScope("ko");
  state.openTerminal.mockClear();
  await page.viewport(1200, 800);
  const panes = [
    pane("train_lm", { key: "$1|1|2|%3", index: 1 }),
    pane("review", { key: "$2|1|2|%4", command: "claude", agentState: "waiting_input" }),
    pane("job", { key: "job-1", command: "", jobState: "running" }),
  ];
  using _bridge = stubGlobal("desktopBridge", { readTmux: async () => ({ kind: "list", panes }) });
  await using screen = await render(
    <RegistryProvider>
      <ReadDevice alias="gpu-01" />
      <Harness servers={topology({ id: "gpu-01", panes })} />
    </RegistryProvider>,
  );
  await screen.getByRole("button", { name: "read" }).click();
  const footer = screen.getByRole("group", { name: "선택한 서버" });
  const plain = footer.getByRole("button", { name: "터미널", exact: true });

  await screen.getByRole("button", { name: "train_lm 실험 중" }).click();
  const attach = footer.getByRole("button", { name: "이 창 열기" });
  await expect.element(attach).toBeVisible();
  await expect.element(footer.getByRole("button").first()).toHaveTextContent("이 창 열기");
  await expect.element(plain).not.toBeInTheDocument();
  await captureBoard("fleet-selection-pane");
  await attach.click();
  expect(state.openTerminal).toHaveBeenLastCalledWith({
    target: { alias: "gpu-01", mode: "attach", pane: "$1|1|2|%3" },
    title: "train_lm · 0.1",
  });

  await screen.getByRole("button", { name: "review 답변 대기" }).click();
  await expect.element(footer.getByRole("button").first()).toHaveTextContent("이 창 열기");
  await expect.element(footer.getByRole("button", { name: "채팅으로 이어받기" })).toBeVisible();
  await expect.element(plain).not.toBeInTheDocument();
  await footer.getByRole("button", { name: "이 창 열기" }).click();
  expect(state.openTerminal).toHaveBeenLastCalledWith({
    target: { alias: "gpu-01", mode: "attach", pane: "$2|1|2|%4" },
    title: "review · 0.0",
  });

  await screen.getByRole("button", { name: "job 실험 중" }).click();
  await plain.click();
  expect(state.openTerminal).toHaveBeenLastCalledWith({
    target: { alias: "gpu-01", mode: "shell" },
    title: "gpu-01 · 터미널",
  });
});

it("shows an unchecked SSH config host by its full name, and drafts its chat on this device", async () => {
  using _locale = researchLocaleScope("ko");
  state.openServerChat.mockClear();
  await page.viewport(1200, 800);
  const label = "hpc-login-node-seoul-01";
  await using screen = await render(<Harness servers={topology({ id: label, ntpo: false })} />);
  const server = screen.getByRole("button", { name: `${label} 연결 확인`, exact: true });
  await expect.element(server).toBeVisible();
  await expect.element(screen.getByText(/쉬는/)).not.toBeInTheDocument();
  await vi.waitFor(() =>
    expect(edges(screen.container, "[stroke-dasharray]")).toEqual([
      `hub>in:${configHostId(label)}`,
    ]),
  );

  await server.click();
  await screen.getByRole("button", { name: "Antigravity 대화" }).click();
  expect(state.openServerChat).toHaveBeenCalledExactlyOnceWith({
    environmentId: "desk",
    driver: "antigravity",
    initialPrompt: `SSH 서버 ${label}에 접속해서 작업해 주세요.\n`,
  });
});

it("offers to connect an agent only once a server has said it has none", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(1200, 800);
  await using screen = await render(
    <Harness servers={topology({ id: "bare" }, { id: "loading" })} />,
  );
  const footer = screen.getByRole("group", { name: "선택한 서버" });
  await screen.getByRole("button", { name: "bare 대기" }).click();
  await expect.element(footer.getByRole("link", { name: "에이전트 연결" })).toBeVisible();
  expect(footer.getByRole("button", { name: /대화$/ }).query()).toBeNull();
  await captureBoard("fleet-selection-no-agent");

  await screen.getByRole("button", { name: "loading 대기" }).click();
  await expect.element(footer.getByRole("button", { name: "터미널" })).toBeVisible();
  expect(footer.getByRole("button", { name: /대화$/ }).query()).toBeNull();
  expect(footer.getByRole("link").query()).toBeNull();
});

it("says when a chat could not be opened", async () => {
  using _locale = researchLocaleScope("ko");
  state.openServerChat.mockResolvedValueOnce(false);
  await page.viewport(1200, 800);
  await using screen = await render(<Harness servers={topology({ id: "gpu-01" })} />);
  await screen.getByRole("button", { name: "gpu-01 대기" }).click();
  await screen.getByRole("button", { name: "Claude 대화" }).click();
  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("대화를 열지 못했어요. 서버 연결을 확인하고 다시 시도해 주세요.");
});

it("lists SSH tasks for a server without ntpo threads instead of calling it empty", async () => {
  using _locale = researchLocaleScope("ko");
  const [, busy, idle] = topology({ id: "gpu-01", panes: [pane("train_lm")] }, { id: "gpu-02" });
  if (!busy || !idle) throw new Error("Missing fixture servers");
  await using screen = await render(
    <>
      <FleetServerWork server={busy} threads={[]} ko />
      <FleetServerWork server={idle} threads={[]} ko />
    </>,
  );
  const region = screen.getByRole("region", { name: "gpu-01" });
  await expect.element(region.getByText("train_lm")).toBeVisible();
  await expect.element(region.getByText("실험 중 1")).toBeVisible();
  await expect.element(region.getByText(/작업이 없어요/)).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("region", { name: "gpu-02" }).getByText(/작업이 없어요/))
    .toBeVisible();
});

it.each([1200, 390])("follows the layout at %i px without a ResizeObserver loop", async (width) => {
  using _locale = researchLocaleScope("ko");
  const errors: string[] = [];
  const listening = new AbortController();
  using _listener = { [Symbol.dispose]: () => listening.abort() };
  window.addEventListener("error", (event) => errors.push(event.message), {
    signal: listening.signal,
  });
  await page.viewport(1200, 900);
  await using screen = await render(
    <Harness
      servers={topology(
        { id: "gpu-01", panes: [...mixed, pane("train_vit")], gpus: [90, 90] },
        { id: "gpu-02" },
        { id: "gpu-03", panes: mixed },
        { id: "gpu-04" },
        { id: "hpc-login-node-seoul-01", ntpo: false },
      )}
    />,
  );
  await vi.waitFor(() => expect(edges(screen.container)).toHaveLength(14));
  await screen.getByRole("button", { name: /^train_vit/ }).click();
  await page.viewport(width, 900);
  const canvas = screen.getByRole("region", { name: "장비 구성도" }).element();
  await vi.waitFor(() => expect(edges(screen.container)).toHaveLength(width === 1200 ? 14 : 0));
  expect(canvas.scrollWidth).toBeLessThanOrEqual(canvas.clientWidth);
  await captureBoard("fleet-live-topology-" + width);
  document.documentElement.classList.add("dark");
  await captureBoard("fleet-live-topology-dark-" + width);
  document.documentElement.classList.remove("dark");
  expect(errors).toEqual([]);
});
