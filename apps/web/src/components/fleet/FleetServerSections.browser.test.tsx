import "~/index.css";
import { buildFleet, type FleetThread } from "@ntpo/client-runtime/state/fleet";
import { scopeThreadRef } from "@ntpo/client-runtime/environment";
import { EnvironmentId, ThreadId, type DesktopTmuxPane } from "@ntpo/contracts";
import { RegistryContext } from "@effect/atom-react";
import { AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { researchLocaleScope } from "~/research/harness.testkit";
import { captureBoard } from "~/research/shell/researchBoard.testkit";
import { render, stubGlobal, type Screen } from "../../../test/render";
import { DeviceTerminalContext } from "./deviceTerminalTabs";
import { presentFleetConnection } from "./fleetConnection";
import { FleetConnectionMenu } from "./FleetConnectionMenu";
import { FleetExperiments } from "./FleetExperiments";

const state = vi.hoisted(() => ({
  projects: [] as { id: string; title: string; environmentId: string }[],
  openServerChat: vi.fn(async (_input: unknown) => true),
  hosts: [
    { environmentId: "gamma", label: "gamma", sshAliases: ["gamma"] },
    { environmentId: "beta", label: "beta", sshAliases: ["beta"] },
    { environmentId: "omega", label: "omega", sshAliases: [], connected: false },
    { environmentId: "zeta", label: "zeta", sshAliases: [] },
    { environmentId: "alpha", label: "alpha", sshAliases: ["alpha"] },
    { environmentId: "quiet", label: "quiet", sshAliases: [] },
  ],
}));
vi.mock("~/hooks/useOpenServerChat", async (original) => ({
  ...(await original<typeof import("~/hooks/useOpenServerChat")>()),
  useOpenServerChat: () => ({ openServerChat: state.openServerChat, opening: false }),
}));
vi.mock("~/state/server", async (original) =>
  (await import("~/components/connectedAgents.testkit")).serverStateWithAgents(
    await original<typeof import("~/state/server")>(),
    () => ["antigravity", "claudeAgent", "codex"],
  ),
);
vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  useProjects: () => state.projects,
}));
vi.mock("~/state/environments", async (original) => ({
  ...(await original<typeof import("~/state/environments")>()),
  usePrimaryEnvironmentId: () => "zeta",
}));
vi.mock("~/state/fleet", async () => {
  const { Atom } = await import("effect/reactivity");
  return { fleetPageEnvironmentsAtom: Atom.make(state.hosts) };
});
vi.mock("~/state/fleetHostMetrics", async () => {
  const { Atom } = await import("effect/reactivity");
  return { fleetHostReportsAtom: Atom.make({ reports: new Map(), sources: [] }) };
});
vi.mock("~/research/environmentClient", () => ({
  researchPermissionsAtom: vi.fn(),
  environmentResearchClient: () => ({
    studyStateGet: async ({ projectId }: { projectId: string }) => ({
      ok: true,
      value: {
        study: { studyId: projectId, threadId: "study-" + projectId, hypothesis: "" },
        questions: [
          { id: projectId, kind: "plan_approval", status: "open", question: `계획 ${projectId}` },
        ],
        targets: [],
        runs: [],
      },
    }),
  }),
}));

const pane = (name: string, command: string, over: Partial<DesktopTmuxPane> = {}) => ({
  key: `$${name}|1|2|%1`,
  session: name,
  name,
  command,
  window: 0,
  index: 0,
  dead: false,
  attached: 0,
  ...over,
});

/** The fleet on a desktop. `panes` is what each alias lists now; a test may change it. */
function setup({
  panes = {},
  threads = [],
  decisions = 0,
}: {
  readonly panes?: Record<string, DesktopTmuxPane[]>;
  readonly threads?: ReadonlyArray<FleetThread>;
  readonly decisions?: number;
} = {}) {
  vi.clearAllMocks();
  state.projects = Array.from({ length: decisions }, (_, index) => ({
    id: `p${index}`,
    title: `연구 ${index}`,
    environmentId: "zeta",
  }));
  const fleet = buildFleet({
    primaryEnvironmentId: EnvironmentId.make("zeta"),
    environments: state.hosts.map((host) => ({
      ...host,
      environmentId: EnvironmentId.make(host.environmentId),
    })),
    shells: [],
    remote: [],
  });
  const snapshot = { ...fleet, threads };
  const connections = new Map(
    fleet.machines.map((machine) => [
      machine.id,
      presentFleetConnection({ phase: machine.answering ? "connected" : "offline", error: null }),
    ]),
  );
  const open = vi.fn();
  const bridge = {
    discoverSshHosts: async () =>
      ["alpha", "beta", "gamma"].map((alias) => ({ alias, source: "ssh-config" })),
    readTmux: vi.fn(async ({ alias }: { alias: string }) => ({
      kind: "list",
      panes: panes[alias] ?? [],
    })),
    openDeviceTerminal: vi.fn(),
    deviceTerminalAction: vi.fn(),
    onDeviceTerminal: vi.fn(),
  };
  const ui = (
    <RegistryContext value={AtomRegistry.make()}>
      <DeviceTerminalContext
        value={{
          tabs: [],
          strip: [],
          activeId: undefined,
          open,
          closeTab: vi.fn(),
          disconnect: vi.fn(),
        }}
      >
        <main className="mx-auto max-w-6xl bg-background p-6 text-foreground">
          <FleetExperiments
            snapshot={snapshot}
            connections={connections}
            onManage={() => {}}
            onAddSsh={() => {}}
          />
        </main>
      </DeviceTerminalContext>
    </RegistryContext>
  );
  return { ui, bridge, open, machineId: (label: string) => machineIdOf(fleet, label) };
}
const machineIdOf = (fleet: ReturnType<typeof buildFleet>, label: string) =>
  fleet.machines.find((machine) => machine.label === label)?.id ?? "";

const thread = (machineId: string, title: string, state: FleetThread["state"]): FleetThread => ({
  key: title,
  machineId,
  ref: scopeThreadRef(EnvironmentId.make("beta"), ThreadId.make(title)),
  title,
  agentKey: "claude",
  agentLabel: "Claude",
  agentDriver: null,
  state,
  createdAt: null,
  reportedBy: null,
  subagents: [],
});

/** Servers in the order the page shows them, without the tray and the decisions. */
const serverOrder = (screen: Screen) => {
  const names = new Set(state.hosts.map((host) => host.label));
  return screen
    .getByRole("region")
    .elements()
    .flatMap((element) => (names.has(element.ariaLabel ?? "") ? [element.ariaLabel] : []));
};
async function readServers(screen: Screen, ...names: string[]) {
  for (const name of names) {
    const section = screen.getByRole("region", { name });
    await section.getByRole("button", { name: "작업 보기" }).click();
    await expect
      .element(section.getByRole("button", { name: "작업 보기" }))
      .not.toBeInTheDocument();
  }
}

it("puts at most five waiting items above the servers and lists all of them behind the same count", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(1100, 900);
  const { ui, bridge } = setup({
    decisions: 5,
    panes: { beta: [pane("review", "claude", { agentState: "waiting_input" })] },
  });
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(ui);
  const tray = screen.getByRole("region", { name: "확인 필요", exact: true });
  await expect.element(tray.getByText("계획 p4")).toBeVisible();
  await readServers(screen, "beta");

  await expect.element(tray.getByRole("heading")).toHaveTextContent("확인 필요 6");
  await expect.element(screen.getByRole("button", { name: "확인 필요 6" })).toBeVisible();
  expect(tray.getByRole("listitem").elements()).toHaveLength(5);
  const first = screen.getByRole("region", { name: "beta" }).element();
  expect(
    tray.element().compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  await captureBoard("fleet-tray");

  await tray.getByRole("button", { name: "모두 보기" }).click();
  await expect.element(tray).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: "확인 필요 6" }))
    .toHaveAttribute("aria-pressed", "true");
  const decisions = screen.getByRole("region", { name: "결정 대기" });
  expect(decisions.getByRole("listitem").elements()).toHaveLength(5);
  await expect
    .element(screen.getByRole("region", { name: "beta" }).getByText("review", { exact: true }))
    .toBeVisible();
  expect(serverOrder(screen)).toEqual(["beta"]);
});

it("shows no tray when nothing waits", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(1100, 900);
  const { ui, bridge } = setup({
    panes: { beta: [pane("train", "qsub", { agentState: "running" })] },
  });
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(ui);
  await readServers(screen, "beta");
  await expect.element(screen.getByRole("button", { name: "작업 중 1" })).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "확인 필요", exact: true }))
    .toBeVisible();
  expect(screen.getByRole("region", { name: "확인 필요", exact: true }).query()).toBeNull();
});

it("opens the exact thread or pane from the tray", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(1100, 900);
  const { machineId } = setup();
  const vim = pane("deploy", "vim", { agentState: "needs_approval" });
  const { ui, bridge, open } = setup({
    threads: [thread(machineId("beta"), "권한 질문", "attention")],
    panes: { alpha: [vim, pane("sweep", "", { jobState: "unknown" })] },
  });
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(ui);
  await readServers(screen, "alpha");
  const tray = screen.getByRole("region", { name: "확인 필요", exact: true });
  await tray.getByRole("button", { name: "deploy 터미널 열기" }).click();
  expect(open).toHaveBeenCalledExactlyOnceWith({
    target: { alias: "alpha", mode: "attach", pane: vim.key },
    title: "deploy · 0.0",
  });
  // A background job has no window to attach to, so the tray leads to its row and log.
  await expect.element(tray.getByRole("button", { name: "sweep 목록에서 보기" })).toBeVisible();
  expect(tray.getByRole("button", { name: "sweep 터미널 열기" }).query()).toBeNull();
  await tray.getByRole("link", { name: "권한 질문 답변 확인" }).click();
  expect(screen.router?.state.location.pathname).toBe("/beta/권한 질문");
});

it("keeps active servers in name order, this device first, while their work changes", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(1100, 1000);
  const { machineId } = setup();
  const panes: Record<string, DesktopTmuxPane[]> = {
    alpha: [pane("a", "claude", { agentState: "working" })],
    beta: [pane("b", "claude", { agentState: "working" })],
    gamma: [pane("c", "claude", { agentState: "waiting_input" })],
  };
  const { ui, bridge } = setup({
    panes,
    threads: [thread(machineId("zeta"), "이 기기 작업", "running")],
  });
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(ui);
  await readServers(screen, "gamma", "beta", "alpha");
  const order = ["zeta", "alpha", "beta", "gamma", "omega"];
  expect(serverOrder(screen)).toEqual(order);
  await captureBoard("fleet-sections");

  panes.beta = [pane("b", "claude", { agentState: "needs_approval" })];
  await screen.getByRole("button", { name: "beta 더보기" }).click();
  await page.getByRole("menuitem", { name: "새로고침" }).click();
  await expect.element(screen.getByRole("button", { name: "확인 필요 2" })).toBeVisible();
  expect(serverOrder(screen)).toEqual(order);
});

it("folds idle servers apart from the ones whose connection is unknown", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(1100, 900);
  const { ui, bridge } = setup({
    panes: {
      alpha: [pane("train", "qsub", { agentState: "running" })],
      beta: [pane("notes", "bash")],
    },
  });
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(ui);
  const idle = screen.getByRole("button", { name: /^작업 없음/ });
  // Nothing is active yet, so the idle servers are already open.
  await expect.element(idle).toHaveAttribute("aria-expanded", "true");
  await readServers(screen, "alpha", "beta");
  await expect.element(idle).toHaveAttribute("aria-expanded", "false");
  // Beta was read and holds one idle shell. Gamma was never read and omega is offline.
  await expect.element(idle).toHaveTextContent("작업 없음 3");
  await expect.element(screen.getByRole("heading", { name: "연결 확인 필요 2" })).toBeVisible();
  await expect
    .element(screen.getByRole("region", { name: "gamma" }).getByText("SSH 연결 안 됨"))
    .toBeVisible();
  await expect
    .element(screen.getByRole("region", { name: "omega" }).getByText("오프라인"))
    .toBeVisible();
  await expect.element(screen.getByRole("region", { name: "beta" })).not.toBeInTheDocument();
  expect(serverOrder(screen)).toEqual(["alpha", "gamma", "omega"]);

  await idle.click();
  await expect.element(screen.getByRole("region", { name: "beta" })).toBeVisible();
  expect(serverOrder(screen)).toEqual(["alpha", "gamma", "omega", "zeta", "beta", "quiet"]);
  await captureBoard("fleet-idle-open");
  await idle.click();
  await expect.element(screen.getByRole("region", { name: "quiet" })).not.toBeInTheDocument();
  await screen.getByRole("searchbox").fill("quiet");
  await expect.element(screen.getByRole("region", { name: "quiet" })).toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "작업 없음 1" })).toBeVisible();
});

it("names icon buttons, explains them on keyboard focus and starts their action", async () => {
  using _locale = researchLocaleScope("ko");
  await page.viewport(1100, 900);
  const { ui, bridge, open } = setup();
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(ui);
  const section = screen.getByRole("region", { name: "alpha" });
  state.openServerChat.mockClear();
  const chat = section.getByRole("button", { name: "alpha Antigravity 대화 시작" });
  await expect.element(chat).toHaveTextContent("새 대화");
  await screen.getByRole("searchbox").fill("alpha");
  // The search, the filter, the refresh and the group's servers follow in this order.
  for (let stop = 0; stop < 8 && document.activeElement !== chat.element(); stop++)
    await userEvent.keyboard("{Tab}");
  await expect.element(chat).toHaveFocus();
  await expect.element(page.getByText("Antigravity 대화", { exact: true })).toBeVisible();
  await userEvent.keyboard("{Enter}");
  expect(state.openServerChat).toHaveBeenCalledExactlyOnceWith({
    environmentId: "alpha",
    driver: "antigravity",
  });
  await section.getByRole("button", { name: "alpha 터미널 열기" }).click();
  expect(open).toHaveBeenCalledExactlyOnceWith({
    target: { alias: "alpha", mode: "shell" },
    title: "alpha · 터미널",
  });
});

it("keeps both connection actions reachable from one keyboard-friendly menu", async () => {
  const manage = vi.fn();
  const addSsh = vi.fn();
  await using screen = await render(
    <FleetConnectionMenu ko={false} onManage={manage} onAddSsh={addSsh} />,
  );
  const more = screen.getByRole("button", { name: "More device options" });
  await more.click();
  await userEvent.keyboard("{Escape}");
  await expect.element(more).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await page.getByRole("menuitem", { name: "Connections" }).click();
  expect(manage).toHaveBeenCalledTimes(1);
  await more.click();
  await page.getByRole("menuitem", { name: "Add device" }).click();
  expect(addSsh).toHaveBeenCalledExactlyOnceWith();
});
