import { captureBoard } from "~/research/shell/researchBoard.testkit";
import { registeredAliasesKey } from "~/state/registeredSshHosts";
import { AtomRegistry } from "effect/reactivity";
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { SidebarDevices } from "../sidebar/SidebarDevices";
import { fleetView } from "./fleetDevices";
import { buildFleet } from "@ntpo/client-runtime/state/fleet";
import { scopedThreadKey, scopeThreadRef } from "@ntpo/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@ntpo/contracts";
import {
  createRootRoute,
  createRoute,
  createRouter,
  createMemoryHistory,
  RouterProvider,
} from "@tanstack/react-router";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import "~/index.css";
import { render, stubGlobal } from "../../../test/render";
import { useDeviceActions } from "./deviceTasks";
import { researchLocaleScope } from "~/research/harness.testkit";
import { chosenWorkspaceView } from "~/research/shell/workspaceView";
import { presentFleetConnection } from "./fleetConnection";
import { FleetExperiments } from "./FleetExperiments";

const state = vi.hoisted(() => ({
  projects: [
    { id: "p0", title: "이미지 분류", environmentId: "desk" },
    { id: "p1", title: "응답 지연", environmentId: "b" },
    { id: "p2", title: "검색 품질", environmentId: "desk" },
  ],
  read: vi.fn(),
  addSsh: vi.fn(),
  openServerChat: vi.fn(async () => true),
  manage: vi.fn(),
  hosts: [
    { environmentId: "desk", label: "lab-desktop", sshAliases: [] },
    { environmentId: "a", label: "GPU 서버 01", sshAliases: ["gpu-east", "gpu-alt"] },
    { environmentId: "b", label: "GPU 서버 02", sshAliases: ["gpu-west"] },
    { environmentId: "c", label: "분석 서버", sshAliases: ["analytics"], connected: false },
  ],
}));
vi.mock("~/hooks/useOpenServerChat", async (original) => ({
  ...(await original<typeof import("~/hooks/useOpenServerChat")>()),
  useOpenServerChat: () => ({ openServerChat: state.openServerChat, opening: false }),
}));
vi.mock("~/state/server", async (original) =>
  (await import("~/components/connectedAgents.testkit")).serverStateWithAgents(
    await original<typeof import("~/state/server")>(),
    (id) =>
      id === "b"
        ? ["claudeAgent", "codex", "grok", "cursor", "pi"]
        : ["antigravity", "claudeAgent", "codex"],
  ),
);
vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  useProjects: () => state.projects,
}));
vi.mock("~/state/environments", async (original) => ({
  ...(await original<typeof import("~/state/environments")>()),
  usePrimaryEnvironmentId: () => "desk",
}));
vi.mock("~/state/fleet", async () => {
  const { Atom } = await import("effect/reactivity");
  const connected = state.hosts.filter((h) => h.connected !== false);
  return {
    fleetPageEnvironmentsAtom: Atom.make(state.hosts),
    fleetEnvironmentsAtom: Atom.make(connected),
    useFleetSummary: () => ({
      machines: connected.map((h) => ({ ...h, running: 0, attention: 0 })),
    }),
  };
});
vi.mock("~/state/fleetHostMetrics", async () => {
  const { Atom } = await import("effect/reactivity");
  return { fleetHostReportsAtom: Atom.make({ reports: new Map(), sources: [] }) };
});
vi.mock("~/research/environmentClient", () => ({
  researchPermissionsAtom: vi.fn(),
  environmentResearchClient: () => ({ studyStateGet: state.read }),
}));

/** `name` with its count, such as "확인 필요 2"; a filter that would list nothing has no count. */
async function selectFilter(name: string) {
  const select = page.getByRole("combobox", { name: "작업 필터" });
  if (select.query()) {
    await select.click();
    await page.getByRole("option", { name, exact: true }).click();
  } else {
    await page.getByRole("button", { name, exact: true }).click();
  }
}
function launch(start = "/fleet") {
  const snapshot = buildFleet({
    primaryEnvironmentId: EnvironmentId.make("desk"),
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
      presentFleetConnection({ phase: m.answering ? "connected" : "offline", error: null }),
    ]),
  );
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/",
        component: SidebarDevices,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/fleet",
        component: function Tasks() {
          const view = useAtomValue(fleetView);
          return (
            <FleetExperiments
              initialAlias={view.alias}
              snapshot={snapshot}
              connections={connections}
              onManage={state.manage}
              onAddSsh={state.addSsh}
            />
          );
        },
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/$environmentId/$threadId",
        component: () => <div>연구 보고서</div>,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: [start] }),
    disableGlobalCatchBoundary: true,
  });
  return router;
}
function study(id: string, alias: string | null, sshPort: number | null = null) {
  const review = id === "p2";
  return {
    ok: true,
    value: {
      study: {
        threadId: "thread-" + id,
        hypothesis:
          id === "p0"
            ? "학습 데이터에 야간 사진을 추가하면 분류 정확도가 높아질까?"
            : id === "p1"
              ? "캐시를 공유하면 첫 응답까지 걸리는 시간이 줄어들까?"
              : "검색 결과를 다시 정렬하면 상위 문서의 관련성이 높아질까?",
      },
      questions: review ? [{ kind: "next_step", status: "open" }] : [],
      targets: alias ? [{ targetId: "gpu", mode: "ssh", sshHost: alias, sshPort }] : [],
      runs: [
        {
          runId: "run-" + id,
          stdoutTail: "metric=18",
          conditionLabel:
            id === "p0" ? "야간 사진 20%" : id === "p1" ? "공유 캐시 사용" : "상위 10개 문서",
          targetId: "gpu",
          targetMode: alias ? "ssh" : "local",
          status: review ? "completed" : "running",
          execution: review ? "completed" : "running",
          startedAt: 1000,
          finishedAt: review ? 1200 : null,
        },
      ],
    },
  };
}

it("opens a remote run on its originating project's report and filters the fleet", async () => {
  using _locale = researchLocaleScope("ko");
  state.read.mockImplementation(async ({ projectId: id }) =>
    study(id, id === "p0" ? "gpu-east" : id === "p2" ? "gpu-west" : null),
  );
  const router = launch();
  await using screen = await render(<RouterProvider router={router} />);
  const east = screen.getByRole("region", { name: "GPU 서버 01" });
  const west = screen.getByRole("region", { name: "GPU 서버 02" });
  await expect.element(east.getByText("이미지 분류")).toBeVisible();
  await expect.element(west.getByText("응답 지연")).toBeVisible();
  await expect.element(west.getByText("결과 보고", { exact: true })).toBeVisible();
  await selectFilter("확인 필요 1");
  await expect.element(screen.getByText("오프라인")).not.toBeInTheDocument();
  await expect.element(east).not.toBeInTheDocument();
  await expect.element(west.getByText("검색 품질")).toBeVisible();
  expect(screen.getByText("실행 경로와 출력").all()).toHaveLength(0);
  await selectFilter("전체");
  await expect.element(screen.getByText("오프라인")).toBeVisible();
  await expect.element(east.getByText("실행 경로와 출력")).toBeVisible();
  const runOrder = () =>
    Array.from(document.querySelectorAll("button[aria-label^='작업 열기']")).map(
      (el) => el.ariaLabel,
    );
  const beforeRefresh = runOrder();
  await screen.getByRole("button", { name: "새로고침" }).click();
  await expect.element(screen.getByRole("button", { name: "새로고침" })).toBeEnabled();
  expect(runOrder()).toEqual(beforeRefresh);
  await selectFilter("작업 중 2");
  await expect.element(east.getByText("이미지 분류")).toBeVisible();
  await selectFilter("전체");
  await west.getByText("실행 경로와 출력").first().click();
  await expect.element(west.getByText("stdout · metric=18").first()).toBeVisible();
  const search = screen.getByRole("searchbox");
  await search.fill("no-such-host");
  await screen.getByRole("button", { name: "필터 초기화" }).click();
  await search.fill("gpu-east");
  await expect.element(west).not.toBeInTheDocument();
  await east.getByRole("button", { name: /작업 열기 이미지 분류/ }).click();
  await expect.element(screen.getByText("연구 보고서")).toBeVisible();
  expect(router.state.location.pathname).toBe("/desk/thread-p0");
  expect(
    chosenWorkspaceView(
      scopedThreadKey(scopeThreadRef(EnvironmentId.make("desk"), ThreadId.make("thread-p0"))),
    ),
  ).toBe("report");
});

it("separates identical aliases across dispatchers and port overrides, and signals partial reads", async () => {
  using _locale = researchLocaleScope("ko");
  state.read.mockImplementation(async ({ projectId: id }) =>
    id === "p2" ? { ok: false } : study(id, "gpu-east", id === "p0" ? 2222 : null),
  );
  await using screen = await render(<RouterProvider router={launch()} />);
  await expect.element(screen.getByText(/작업 상태를 다시 읽고 있어요/)).toBeVisible();
  await expect
    .element(screen.getByRole("region", { name: "gpu-east:2222" }).getByText("이미지 분류"))
    .toBeVisible();
  await expect
    .element(screen.getByRole("region", { name: "gpu-east", exact: true }).getByText("응답 지연"))
    .toBeVisible();
  await expect
    .element(
      screen
        .getByRole("region", { name: "GPU 서버 01" })
        .getByRole("button", { name: /작업 열기/ }),
    )
    .not.toBeInTheDocument();
  state.read.mockResolvedValue({ ok: true, value: { study: null } });
  await screen.getByRole("button", { name: "새로고침" }).click();
  await expect.element(screen.getByText(/작업 상태를 다시 읽고 있어요/)).not.toBeInTheDocument();
  await expect.element(screen.getByText("이미지 분류")).not.toBeInTheDocument();
});

it("shows a server with a failed project read under connection checks until recovery", async () => {
  using _locale = researchLocaleScope("ko");
  state.read.mockImplementation(async ({ projectId }) =>
    projectId === "p1" ? { ok: false } : { ok: true, value: { study: null } },
  );
  await using screen = await render(<RouterProvider router={launch()} />);
  await expect.element(screen.getByText(/작업 상태를 다시 읽고 있어요/)).toBeVisible();
  await screen.getByRole("searchbox").fill("gpu-west");
  await expect.element(screen.getByText("연결 확인 필요 1")).toBeVisible();
  await expect.element(screen.getByText(/작업 없음/)).not.toBeInTheDocument();
  state.read.mockResolvedValue({ ok: true, value: { study: null } });
  await screen.getByRole("button", { name: "새로고침" }).click();
  await expect.element(screen.getByText("작업 없음 1")).toBeVisible();
});

it("shows and filters the same running panes the summary counts across SSH aliases", async () => {
  using _locale = researchLocaleScope("ko");
  state.read.mockResolvedValue({ ok: true, value: { study: null } });
  const train = {
    key: "$1|1|42|%1",
    session: "$1",
    name: "train",
    command: "python",
    window: 0,
    index: 0,
    attached: 0,
    dead: false,
  };
  const east: (typeof train)[] = [];
  using _bridge = stubGlobal("desktopBridge", {
    discoverSshHosts: async () =>
      ["gpu-east", "gpu-alt"].map((alias) => ({ alias, source: "ssh-config" })),
    readTmux: async ({ alias }: { alias: string }) => ({
      kind: "list",
      panes: alias === "gpu-east" ? [...east] : [train],
    }),
  });
  function ReadAliases() {
    const { refresh } = useDeviceActions();
    return (
      <button
        type="button"
        onClick={() => {
          void refresh("gpu-east");
          void refresh("gpu-alt");
        }}
      >
        Read aliases
      </button>
    );
  }
  await using screen = await render(
    <RegistryContext value={AtomRegistry.make()}>
      <ReadAliases />
      <RouterProvider router={launch()} />
    </RegistryContext>,
  );
  const server = screen.getByRole("region", { name: "GPU 서버 01" });
  await expect.element(server.getByRole("button", { name: "작업 보기" })).toBeVisible();
  const read = screen.getByRole("button", { name: "Read aliases" });
  await read.click();
  await expect.element(server.getByText("실험 중 1")).toBeVisible();
  await expect.element(server.getByText("train", { exact: true })).toBeVisible();
  await selectFilter("작업 중 1");
  await expect.element(server.getByText("train", { exact: true })).toBeVisible();
  east.push({ ...train, key: "$2|1|42|%2", name: "validate" });
  await read.click();
  await expect.element(server.getByText("실험 중 2")).toBeVisible();
  await expect.element(server.getByText("validate", { exact: true })).toBeVisible();
  await expect.element(server.getByText("train", { exact: true })).toBeVisible();
  east.push(train);
  await read.click();
  await selectFilter("전체");
  await selectFilter("작업 중 2");
  expect(server.getByText("train", { exact: true }).all()).toHaveLength(1);
});

it("does not count disconnected measurements as confirmed running work", async () => {
  using _locale = researchLocaleScope("ko");
  state.read.mockImplementation(async ({ projectId: id }) => {
    if (id !== "p0") return { ok: true, value: { study: null } };
    const result = study(id, "gpu-east");
    return {
      ok: true,
      value: {
        ...result.value,
        runs: result.value.runs.map((run) => ({ ...run, transportState: "disconnected" })),
      },
    };
  });
  await using screen = await render(<RouterProvider router={launch()} />);
  const east = screen.getByRole("region", { name: "GPU 서버 01" });
  await expect.element(east.getByText("상태 확인 필요")).toBeVisible();
  // No count: the run is something to check, not work in progress.
  await selectFilter("확인 필요 1");
  await expect.element(east.getByText("상태 확인 필요")).toBeVisible();
  await selectFilter("작업 중");
  await expect.element(screen.getByText("표시할 장비나 작업이 없어요.")).toBeVisible();
});

it("lists configured SSH-only hosts without starting remote sessions or duplicating saved machines", async () => {
  using _locale = researchLocaleScope("ko");
  state.read.mockResolvedValue({ ok: true, value: { study: null } });
  state.addSsh.mockClear();
  localStorage.setItem(registeredAliasesKey, JSON.stringify(["shared-gpu"]));
  const readTmux = vi.fn().mockResolvedValue({ kind: "list", panes: [] });
  vi.stubGlobal("desktopBridge", {
    discoverSshHosts: async () => [
      { alias: "shared-gpu", source: "ssh-config" },
      { alias: "gpu-east", source: "ssh-config" },
      { alias: "hidden-host", source: "known-hosts" },
    ],
    readTmux,
  });
  try {
    await using screen = await render(<RouterProvider router={launch()} />);
    const row = screen.getByRole("region", { name: "shared-gpu" });
    await expect.element(row).toBeVisible();
    expect(readTmux).not.toHaveBeenCalled();
    await selectFilter("확인 필요");
    const reset = screen.getByRole("button", { name: "필터 초기화" });
    await expect.element(reset).toBeVisible();
    expect(row.query()).toBeNull();
    expect(screen.getByRole("button", { name: "기기 연결" }).query()).toBeNull();
    await reset.click();
    await expect.element(screen.getByRole("searchbox")).toHaveFocus();
    await expect.element(row).toBeVisible();
    await expect
      .element(screen.getByRole("region", { name: "gpu-east", exact: true }))
      .not.toBeInTheDocument();
    await expect.element(screen.getByText("hidden-host")).not.toBeInTheDocument();
    await screen.getByRole("searchbox").fill("other");
    await expect.element(row).not.toBeInTheDocument();
    await screen.getByRole("searchbox").fill("shared");
    await row.getByRole("button", { name: "shared-gpu 더보기" }).click();
    await page.getByRole("menuitem", { name: "연결 설정" }).click();
    expect(state.addSsh).toHaveBeenCalledExactlyOnceWith("shared-gpu");
    expect(readTmux).not.toHaveBeenCalled();
    await row.getByRole("button", { name: "기기 연결" }).click();
    expect(readTmux).toHaveBeenCalledExactlyOnceWith({ alias: "shared-gpu" });
    await screen.getByRole("searchbox").fill("gpu-east");
    const east = screen.getByRole("region", { name: "GPU 서버 01" });
    await east.getByRole("button", { name: "작업 보기" }).click();
    expect(readTmux).toHaveBeenLastCalledWith({ alias: "gpu-east" });
  } finally {
    localStorage.removeItem(registeredAliasesKey);
    vi.unstubAllGlobals();
  }
});

it("opens a configured device from the sidebar, merging its local runs and keeping foreign routes separate", async () => {
  using _locale = researchLocaleScope("ko");
  const alias = "lab-a";
  state.read.mockImplementation(async ({ projectId: id }) =>
    id === "p2" ? { ok: true, value: { study: null } } : study(id, alias),
  );
  const readTmux = vi.fn().mockResolvedValue({
    kind: "list",
    panes: [
      {
        key: "$7|1|23458|%68",
        name: "simulation",
        command: "python",
        window: 0,
        index: 0,
        dead: false,
        attached: 0,
      },
      {
        key: "$8|1|23458|%69",
        name: "scratch",
        command: "bash",
        window: 0,
        index: 0,
        dead: false,
        attached: 0,
      },
    ],
  });
  const discoverSshHosts = vi
    .fn()
    .mockResolvedValueOnce([])
    .mockResolvedValue([
      { alias, source: "ssh-config" },
      { alias, source: "ssh-config" },
      { alias: "gpu-east", source: "ssh-config" },
      { alias: "lab-b", source: "ssh-config" },
      { alias: "jetson", source: "ssh-config" },
      { alias: "past", source: "known-hosts" },
    ]);
  const registry = AtomRegistry.make();
  vi.stubGlobal("desktopBridge", { readTmux, discoverSshHosts });
  try {
    const router = launch("/");
    await using screen = await render(
      <RegistryContext value={registry}>
        <RouterProvider router={router} />
      </RegistryContext>,
    );
    await expect.element(screen.getByRole("link", { name: /lab-desktop · 연결됨/ })).toBeVisible();
    expect(screen.getByRole("link", { name: "lab-a · 연결 안 됨" }).query()).toBeNull();
    await page.viewport(980, 690);
    await screen.getByRole("button", { name: "기기 추가" }).click();
    window.dispatchEvent(new Event("focus"));
    await screen.getByRole("checkbox", { name: "lab-a" }).click();
    document.documentElement.classList.add("dark");
    try {
      await captureBoard("devices-picker");
    } finally {
      document.documentElement.classList.remove("dark");
    }
    await screen.getByRole("button", { name: "1대 등록" }).click();
    const link = screen.getByRole("link", { name: "lab-a · 연결 안 됨" });
    await expect.element(link).toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: /GPU 서버 01 · gpu-east · 연결됨/ }))
      .toBeVisible();
    expect(screen.getByRole("link").all()).toHaveLength(4);
    expect(readTmux).not.toHaveBeenCalled();
    await link.click();
    await expect.element(screen.getByRole("searchbox")).toHaveValue(alias);
    expect(router.state.location.href).toBe("/fleet");
    await expect.element(screen.getByText("이미지 분류")).toBeVisible();
    await expect.element(screen.getByText("응답 지연")).not.toBeInTheDocument();
    await expect.element(screen.getByText("simulation")).toBeVisible();
    await screen.getByRole("searchbox").fill("");
    await expect.element(screen.getByText("응답 지연")).toBeVisible();
    expect(readTmux).toHaveBeenCalledExactlyOnceWith({ alias });
    await screen.getByRole("searchbox").fill("simulation");
    await expect.element(screen.getByText("simulation")).toBeVisible();
    await expect.element(screen.getByText("scratch")).not.toBeInTheDocument();
    await screen.getByRole("searchbox").fill("");
    await selectFilter("작업 중 3");
    await expect.element(screen.getByText("simulation")).toBeVisible();
    await expect.element(screen.getByText("scratch")).not.toBeInTheDocument();
    window.dispatchEvent(new Event("online"));
    await expect.poll(() => readTmux.mock.calls.length).toBe(2);
    expect(readTmux).toHaveBeenLastCalledWith({ alias });
    // The row now says what runs there, and leaves idle shells out.
    await router.navigate({ to: "/" });
    await expect
      .element(screen.getByRole("link", { name: "lab-a · 연결됨 · 실행 1 · 대기 1" }))
      .toBeVisible();
    await screen.getByRole("button", { name: "lab-a 작업 펼치기" }).click();
    const running = screen.getByRole("list", { name: "lab-a 실행 중인 작업" });
    await expect.element(running.getByText("simulation")).toBeVisible();
    expect(running.getByRole("button").all()).toHaveLength(1);
  } finally {
    registry.dispose();
    localStorage.removeItem(registeredAliasesKey);
    vi.unstubAllGlobals();
  }
});

it("prioritizes actionable experiments and keeps obsolete failures in history", async () => {
  using _locale = researchLocaleScope("ko");
  state.read.mockImplementation(async ({ projectId: id }) => {
    const { value } = study(id, id === "p0" ? "gpu-east" : null);
    const run = value.runs[0]!;
    const failed = { ...run, status: "failed", execution: "failed", finishedAt: 1200 };
    if (id === "p0") return { ok: true, value: { ...value, runs: [failed] } };
    if (id === "p1")
      return {
        ok: true,
        value: {
          ...value,
          runs: [
            { ...run, status: "queued", execution: "not_started", startedAt: 1400 },
            { ...failed, runId: "previous", conditionLabel: "과거 실패" },
          ],
        },
      };
    return {
      ok: true,
      value: { ...value, runs: [], questions: [{ kind: "plan_approval", status: "hold" }] },
    };
  });
  await using screen = await render(<RouterProvider router={launch()} />);
  const east = screen.getByRole("region", { name: "GPU 서버 01" });
  await expect.element(east.getByText("실행 실패")).toBeVisible();
  await expect.element(screen.getByText("배치 대기")).toBeVisible();
  await captureBoard("fleet-runs");
  await expect.element(screen.getByText("승인 대기")).toBeVisible();
  expect(screen.getByText(/과거 실패/u).query()).toBeNull();
  await selectFilter("확인 필요 2");
  await expect.element(screen.getByText("실행 실패")).toBeVisible();
  await expect.element(screen.getByText("승인 대기")).toBeVisible();
  await expect.element(screen.getByText("배치 대기")).not.toBeInTheDocument();
});

it("separates current decisions from previous devices and keeps a blocked start actionable", async () => {
  using _locale = researchLocaleScope("ko");
  state.read.mockImplementation(async ({ projectId: id }) => {
    const { value } = study(id, id === "p0" ? "gpu-east" : null);
    const run = value.runs[0]!;
    if (id === "p0")
      return {
        ok: true,
        value: {
          ...value,
          questions: [{ kind: "plan_approval", status: "open", question: "다시 실행할까요?" }],
          runs: [{ ...run, status: "failed", execution: "failed", finishedAt: 1200 }],
        },
      };
    if (id === "p1")
      return {
        ok: true,
        value: {
          ...value,
          runs: [{ ...run, status: "never_started", execution: "not_started", finishedAt: 1200 }],
        },
      };
    return {
      ok: true,
      value: {
        ...value,
        questions: [
          { kind: "direction_change", status: "hold", question: "연구 방향을 바꿀까요?" },
        ],
      },
    };
  });
  const router = launch();
  await using screen = await render(<RouterProvider router={router} />);
  const tray = screen.getByRole("region", { name: "확인 필요", exact: true });
  await expect.element(tray.getByText("승인 대기")).toBeVisible();
  await expect.element(tray.getByText("연구 방향을 바꿀까요?")).toBeVisible();
  await expect.element(tray.getByText("시작 전 취소")).toBeVisible();
  expect(screen.getByText("실행 실패").query()).toBeNull();
  await selectFilter("확인 필요 3");
  const pending = screen.getByRole("region", { name: "결정 대기" });
  await expect.element(pending.getByText("연구 방향을 바꿀까요?")).toBeVisible();
  expect(screen.getByRole("region", { name: "GPU 서버 01" }).query()).toBeNull();
  expect(screen.getByRole("button", { name: /작업 열기/u }).all()).toHaveLength(3);
  await pending.getByRole("button", { name: "작업 열기 이미지 분류" }).click();
  await expect.element(screen.getByText("연구 보고서")).toBeVisible();
  expect(router.state.location.pathname).toBe("/desk/thread-p0");
});

it("fits the filters and server actions in a phone's width", async () => {
  using _locale = researchLocaleScope("en");
  await page.viewport(320, 700);
  state.read.mockResolvedValue({ ok: true, value: { study: null } });
  await using screen = await render(<RouterProvider router={launch()} />);
  await expect.element(screen.getByRole("combobox")).toHaveTextContent("All");
  await expect.element(screen.getByRole("region", { name: "GPU 서버 01" })).toBeVisible();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);
});

it("starts Antigravity on the chosen connected device from the sidebar", async () => {
  using _locale = researchLocaleScope("ko");
  state.openServerChat.mockClear();
  await using screen = await render(<RouterProvider router={launch("/")} />);
  await screen.getByRole("link", { name: /GPU 서버 01 · 연결됨/ }).hover();
  await screen.getByRole("button", { name: "GPU 서버 01 Antigravity 대화 시작" }).click();
  expect(state.openServerChat).toHaveBeenCalledExactlyOnceWith({
    environmentId: "a",
    driver: "antigravity",
  });
});

it("keeps further agents of a sidebar device in a menu, so its name stays readable", async () => {
  using _locale = researchLocaleScope("ko");
  state.openServerChat.mockClear();
  await using screen = await render(<RouterProvider router={launch("/")} />);
  await screen.getByRole("link", { name: /GPU 서버 02 · 연결됨/ }).hover();
  const direct = screen.getByRole("button", { name: /^GPU 서버 02 .* 대화 시작$/ });
  await expect.element(direct.nth(2)).toBeVisible();
  expect(direct.elements()).toHaveLength(3);
  await screen.getByRole("button", { name: "GPU 서버 02 다른 에이전트" }).click();
  await page.getByRole("menuitem", { name: "Cursor 대화" }).click();
  expect(state.openServerChat).toHaveBeenCalledExactlyOnceWith({
    environmentId: "b",
    driver: "cursor",
  });
});

it("opens all machines directly from a sidebar device without an SSH alias", async () => {
  using _locale = researchLocaleScope("ko");
  state.read.mockResolvedValue({ ok: true, value: { study: null } });
  const registry = AtomRegistry.make();
  try {
    await using screen = await render(
      <RegistryContext value={registry}>
        <RouterProvider router={launch("/")} />
      </RegistryContext>,
    );
    await screen.getByRole("link", { name: /lab-desktop · 연결됨/u }).click();
    await expect.element(screen.getByRole("region", { name: "lab-desktop" })).toBeVisible();
    await expect.element(screen.getByRole("region", { name: "분석 서버" })).toBeVisible();
  } finally {
    registry.dispose();
  }
});

it("persists only the selected aliases across remounts and forgets one without connecting", async () => {
  using _locale = researchLocaleScope("ko");
  const registry = AtomRegistry.make();
  const readTmux = vi.fn();
  const discoverSshHosts = vi
    .fn()
    .mockResolvedValue(
      ["alpha", "beta", "gamma"].map((alias) => ({ alias, source: "ssh-config" })),
    );
  vi.stubGlobal("desktopBridge", { readTmux, discoverSshHosts });
  const mount = () =>
    render(
      <RegistryContext value={registry}>
        <RouterProvider router={launch("/")} />
      </RegistryContext>,
    );
  try {
    {
      await using screen = await mount();
      await screen.getByRole("button", { name: "기기 추가" }).click();
      await screen.getByRole("checkbox", { name: "alpha" }).click();
      await screen.getByRole("searchbox").fill("gam");
      await screen.getByRole("checkbox", { name: "gamma" }).click();
      await screen.getByRole("button", { name: "2대 등록" }).click();
      expect(localStorage.getItem(registeredAliasesKey)).toBe(JSON.stringify(["alpha", "gamma"]));
    }
    await using screen = await mount();
    await expect.element(screen.getByRole("link", { name: /alpha/ })).toBeVisible();
    expect(screen.getByRole("link", { name: /beta/ }).query()).toBeNull();
    await screen.getByRole("button", { name: "alpha 목록에서 빼기" }).click();
    await expect.element(screen.getByRole("link", { name: /alpha/ })).not.toBeInTheDocument();
    await expect.element(screen.getByRole("link", { name: /gamma/ })).toBeVisible();
    expect(readTmux).not.toHaveBeenCalled();
  } finally {
    registry.dispose();
    localStorage.removeItem(registeredAliasesKey);
    vi.unstubAllGlobals();
  }
});
