import "~/index.css";
import { buildFleet } from "@ntpo/client-runtime/state/fleet";
import { EnvironmentId } from "@ntpo/contracts";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { RegistryContext } from "@effect/atom-react";
import { AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { researchLocaleScope } from "~/research/harness.testkit";
import { presentFleetConnection } from "./fleetConnection";
import { captureBoard } from "~/research/shell/researchBoard.testkit";
import { DeviceTerminalContext } from "./deviceTerminalTabs";
import { FleetExperiments } from "./FleetExperiments";

const state = vi.hoisted(() => ({
  openServerChat: vi.fn(async () => true),
  hosts: [{ environmentId: "gpu-01", label: "gpu-01", sshAliases: ["gpu-01"] }],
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
  useProjects: () => [],
}));
vi.mock("~/state/environments", async (original) => ({
  ...(await original<typeof import("~/state/environments")>()),
  usePrimaryEnvironmentId: () => EnvironmentId.make("gpu-01"),
}));
vi.mock("~/state/fleet", async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    fleetPageEnvironmentsAtom: Atom.make(state.hosts),
    fleetEnvironmentsAtom: Atom.make(state.hosts),
    useFleetSummary: () => ({ machines: [] }),
  };
});
vi.mock("~/state/fleetHostMetrics", async () => {
  const { Atom } = await import("effect/reactivity");
  return { fleetHostReportsAtom: Atom.make({ reports: new Map(), sources: [] }) };
});
vi.mock("~/research/environmentClient", () => ({
  researchPermissionsAtom: vi.fn(),
  environmentResearchClient: () => ({ studyStateGet: vi.fn() }),
}));

function launch() {
  const snapshot = buildFleet({
    primaryEnvironmentId: EnvironmentId.make("gpu-01"),
    environments: state.hosts.map((h) => ({
      ...h,
      environmentId: EnvironmentId.make(h.environmentId),
    })),
    shells: [],
    remote: [],
  });
  const connections = new Map(
    snapshot.machines.map((m) => [
      m.id,
      presentFleetConnection({ phase: "connected", error: null }),
    ]),
  );
  const root = createRootRoute();
  return createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/fleet",
        component: () => (
          <FleetExperiments
            snapshot={snapshot}
            connections={connections}
            onManage={() => {}}
            onAddSsh={() => {}}
          />
        ),
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/fleet"] }),
  });
}

it("starts a chat with the chosen provider on the connected server", async () => {
  using _locale = researchLocaleScope("en");
  state.openServerChat.mockClear();
  await using screen = await render(<RouterProvider router={launch()} />, { router: false });
  await screen.getByRole("button", { name: "Start Antigravity chat on gpu-01" }).click();
  expect(state.openServerChat).toHaveBeenLastCalledWith({
    environmentId: "gpu-01",
    driver: "antigravity",
  });
  for (const [name, driver] of [
    ["Claude", "claudeAgent"],
    ["Codex", "codex"],
  ]) {
    await screen.getByRole("button", { name: "Choose agent on gpu-01" }).click();
    await page.getByRole("menuitem", { name: `${name} chat` }).click();
    expect(state.openServerChat).toHaveBeenLastCalledWith({ environmentId: "gpu-01", driver });
    await expect
      .element(screen.getByRole("button", { name: `Start ${name} chat on gpu-01` }))
      .toBeVisible();
  }
  expect(state.openServerChat).toHaveBeenCalledTimes(3);
});

it("puts a server's work, chats and connection controls in one card, with idle shells folded", async () => {
  using _locale = researchLocaleScope("ko");
  const alias = "gpu-01";
  const pane = (name: string, command: string, extra: object = {}) => ({
    key: `$${name}|1|2|%1`,
    session: name,
    name,
    command,
    window: 0,
    index: 0,
    dead: false,
    attached: 0,
    ...extra,
  });
  const readTmux = vi.fn().mockResolvedValue({
    kind: "list",
    panes: [
      pane("train", "qsub", { agentState: "running", preview: "epoch 3/10 loss=0.412" }),
      pane("review", "claude", { agentState: "waiting_input" }),
      pane("sweep", "", { jobState: "failed", dead: true }),
      pane("notes", "bash", { agentState: "idle" }),
      pane("scratch", "zsh", { agentState: "idle" }),
    ],
  });
  const open = vi.fn();
  const disconnect = vi.fn();
  const pin = vi.fn().mockResolvedValue(true);
  const registry = AtomRegistry.make();
  vi.stubGlobal("desktopBridge", {
    discoverSshHosts: async () => [{ alias, source: "ssh-config" }],
    readTmux,
    openDeviceTerminal: vi.fn(),
    deviceTerminalAction: vi.fn(),
    onDeviceTerminal: vi.fn(),
  });
  vi.stubGlobal("ntpoLoops", { pins: async () => [{ title: "Study", token: "project" }], pin });
  try {
    await page.viewport(1100, 800);
    await using screen = await render(
      <RegistryContext value={registry}>
        <DeviceTerminalContext
          value={{ tabs: [], strip: [], activeId: undefined, open, closeTab: vi.fn(), disconnect }}
        >
          <RouterProvider router={launch()} />
        </DeviceTerminalContext>
      </RegistryContext>,
      { router: false },
    );
    const card = screen.getByRole("region", { name: "gpu-01" });
    const choose = async (name: string) => {
      await card.getByRole("button", { name: "gpu-01 더보기" }).click();
      await page.getByRole("menuitem", { name }).click();
    };
    await card.getByRole("button", { name: "작업 보기" }).click();
    await expect.element(card.getByText("이 기기 · 실험 중 1 · 답변 대기 1")).toBeVisible();
    await expect.element(card.getByRole("button", { name: /train.*qsub 실험 중/ })).toBeVisible();
    await expect.element(card.getByText("답변 대기", { exact: true })).toBeVisible();
    await expect
      .element(card.getByRole("button", { name: "review 채팅으로 이어받기" }))
      .toBeVisible();
    await expect.element(card.getByRole("button", { name: "review 터미널 열기" })).toBeVisible();
    await expect.element(card.getByRole("button", { name: "sweep 백그라운드 실패" })).toBeVisible();
    await captureBoard("fleet-card");

    await expect.element(card.getByText("notes")).not.toBeInTheDocument();
    await card.getByRole("button", { name: "대기 세션 2개 보기" }).click();
    await expect.element(card.getByText("notes")).toBeVisible();
    await card.getByRole("button", { name: "대기 세션 숨기기" }).click();
    await expect.element(card.getByText("notes")).not.toBeInTheDocument();
    await screen.getByRole("searchbox").fill("scratch");
    await expect.element(card.getByText("scratch")).toBeVisible();
    await screen.getByRole("searchbox").fill("");

    await choose("백그라운드 작업");
    expect(open).toHaveBeenLastCalledWith({ target: { alias, mode: "task" }, title: "새 작업" });
    await card.getByRole("button", { name: "gpu-01 터미널 열기" }).click();
    expect(open).toHaveBeenLastCalledWith(
      expect.objectContaining({ target: { alias, mode: "shell" } }),
    );

    await choose("프로젝트에 연결");
    await card.getByRole("button", { name: "관측 연결" }).click();
    await expect.element(card.getByText("저장됨")).toBeVisible();
    expect(pin).toHaveBeenCalledWith("project", alias, "$train|1|2|%1");
    await captureBoard("fleet-card-pin");
    await card.getByRole("button", { name: "닫기" }).click();
    await expect.element(card.getByText("저장됨")).not.toBeInTheDocument();

    await choose("새로고침");
    await expect.poll(() => readTmux.mock.calls.length).toBe(2);
    await expect.element(card.getByRole("button", { name: /^train/ })).toBeEnabled();
    await choose("SSH 연결 해제");
    expect(disconnect).toHaveBeenCalledExactlyOnceWith(alias);
    await expect.element(card.getByText("train")).not.toBeInTheDocument();
    await expect.element(card.getByRole("button", { name: "작업 보기" })).toBeVisible();
  } finally {
    registry.dispose();
    vi.unstubAllGlobals();
  }
});
