import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { OpenWorkspaces } from "../../research/shell/OpenWorkspaces";
import { DeviceTerminalWorkspaces } from "./DeviceTerminalWorkspaces";
import { setResearchLocale, getResearchLocale } from "../../research/i18n";
import { expect, it, vi } from "vite-plus/test";
import "~/index.css";
import { render, stubGlobal } from "../../../test/render";
import type { DeviceTerminalEvent } from "@ntpo/contracts";
import { page, userEvent } from "vite-plus/test/browser";
import { captureBoard } from "../../research/shell/researchBoard.testkit";
import { ConfiguredSshHost, FleetTmux } from "./FleetTmux";

it("opens retained logs for an exited pane, clears them on host change and handles stale panes", async () => {
  const pane = {
    session: "$60",
    key: "$60|1|23458|%68",
    name: "gpu",
    window: 0,
    index: 0,
    command: "qsub",
    attached: 1,
    dead: true,
  };
  const screenText = "private-output";
  const readTmux = vi
    .fn()
    .mockResolvedValueOnce({ kind: "list", panes: [pane] })
    .mockResolvedValueOnce({ kind: "screen", screen: screenText })
    .mockResolvedValueOnce({ kind: "list", panes: [pane] })
    .mockResolvedValueOnce({ kind: "error", code: "stale" });
  vi.stubGlobal("desktopBridge", {
    discoverSshHosts: async () =>
      ["lab-a", "lab-b"].map((alias) => ({ alias, source: "ssh-config" })),
    readTmux,
  });
  try {
    await using screen = await render(<FleetTmux ko aliases={["lab-a", "lab-b"]} />);
    const button = (name: RegExp) => screen.getByRole("button", { name });
    await expect.element(button(/기기 연결/)).toBeVisible();
    expect(readTmux).not.toHaveBeenCalled();
    await button(/기기 연결/).click();
    expect(readTmux).toHaveBeenCalledWith({ alias: "lab-a" });
    await button(/gpu/).click();
    expect(readTmux).toHaveBeenLastCalledWith({ alias: "lab-a", pane: pane.key });
    await expect.element(screen.getByText(/private-output/)).toBeVisible();
    await screen.getByRole("combobox", { name: "SSH 서버" }).click();
    await page.getByRole("option", { name: "lab-b" }).click();
    await expect.element(screen.getByText(/private-output/)).not.toBeInTheDocument();
    await button(/기기 연결/).click();
    expect(readTmux).toHaveBeenLastCalledWith({ alias: "lab-b" });
    await button(/gpu/).click();
    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("창이 바뀌었어요. 목록을 다시 불러와 주세요.");
    await expect.element(button(/gpu/)).not.toBeInTheDocument();
  } finally {
    vi.unstubAllGlobals();
  }
});

async function openFleet(alias: string, path = "/fleet", configured = false) {
  const root = createRootRoute({
    component: () => (
      <DeviceTerminalWorkspaces>
        {!configured && <Link to="/fleet">Devices</Link>}
        <Outlet />
      </DeviceTerminalWorkspaces>
    ),
  });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/",
        component: () => <OpenWorkspaces home />,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/terminal/$terminalId",
        component: () => null,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/fleet",
        component: () =>
          configured ? (
            <div className="dark min-h-screen bg-background p-4 text-foreground sm:p-8">
              <ConfiguredSshHost alias={alias} ko onAddSsh={vi.fn()} />
            </div>
          ) : (
            <>
              <OpenWorkspaces />
              <FleetTmux ko aliases={[alias]} />
            </>
          ),
      }),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
    disableGlobalCatchBoundary: true,
  });
  const locale = getResearchLocale();
  setResearchLocale("ko");
  const screen = await render(<RouterProvider router={router} />, { router: false });
  return {
    ...screen,
    router,
    async [Symbol.asyncDispose]() {
      await screen[Symbol.asyncDispose]();
      setResearchLocale(locale);
    },
  };
}

function terminalBridge() {
  const openDeviceTerminal = vi.fn().mockResolvedValue({ kind: "launched" });
  const deviceTerminalAction = vi.fn().mockResolvedValue(true);
  const listeners = new Set<(event: DeviceTerminalEvent) => void>();
  return {
    openDeviceTerminal,
    deviceTerminalAction,
    onDeviceTerminal: (listener: (event: DeviceTerminalEvent) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit(event: DeviceTerminalEvent) {
      for (const listener of listeners) listener(event);
    },
  };
}

it("opens the selected pane in an interactive terminal, routes input and detaches without closing tmux", async () => {
  const pane = {
    session: "$7",
    key: "$7|1|23458|%68",
    name: "gpu",
    window: 0,
    index: 0,
    command: "qsub",
    attached: 1,
    dead: false,
  };
  const readTmux = vi.fn().mockResolvedValue({ kind: "list", panes: [pane] });
  const bridge = terminalBridge();
  vi.stubGlobal("desktopBridge", { readTmux, ...bridge });
  try {
    await using screen = await openFleet("lab");
    await screen.getByRole("button", { name: "기기 연결" }).click();
    const open = screen.getByRole("button", { name: /gpu.*터미널 열기/ });
    await expect
      .element(screen.getByRole("button", { name: /최근 출력|Recent output/ }))
      .not.toBeInTheDocument();
    await open.click();
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    const tab = screen.getByRole("link", { name: "lab · gpu · 0.0" });
    const terminal = screen.getByRole("region", { name: "lab · gpu · 0.0" });
    await expect.element(tab).toHaveAttribute("data-workspace-link", "current");
    expect(screen.router.state.location.href).not.toMatch(/lab|gpu|%68/);
    await expect.poll(() => bridge.openDeviceTerminal.mock.calls.length).toBe(1);
    const { id, target } = bridge.openDeviceTerminal.mock.calls[0]![0];
    expect(target).toEqual({ alias: "lab", mode: "attach", pane: pane.key });
    expect(readTmux).toHaveBeenCalledTimes(1);
    bridge.emit({ id: "other", type: "output", data: "other session" });
    expect(bridge.deviceTerminalAction).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "ack" }),
    );
    bridge.emit({ id, type: "output", data: "$ " });
    expect(bridge.deviceTerminalAction).toHaveBeenCalledWith({ type: "ack", id });
    await expect.element(terminal.getByRole("textbox")).toHaveFocus();
    await userEvent.keyboard("x{Escape}");
    await expect.element(terminal).toBeVisible();
    expect(bridge.deviceTerminalAction).toHaveBeenCalledWith({ id, type: "input", data: "x" });
    expect(bridge.deviceTerminalAction).toHaveBeenCalledWith({ id, type: "input", data: "\x1b" });
    await screen.getByRole("link", { name: "새 대화" }).click();
    await expect.element(tab).toHaveAttribute("data-workspace-link", "other");
    await expect.element(terminal).not.toBeInTheDocument();
    bridge.emit({ id, type: "output", data: "background" });
    expect(bridge.deviceTerminalAction).toHaveBeenLastCalledWith({ id, type: "ack" });
    await tab.click();
    await expect.element(terminal.getByRole("textbox")).toHaveFocus();
    await screen.getByRole("link", { name: "Devices", exact: true }).click();
    await open.click();
    await expect.element(terminal.getByRole("textbox")).toHaveFocus();
    expect(bridge.openDeviceTerminal).toHaveBeenCalledTimes(1);
    await screen.getByRole("button", { name: "탭 닫기 lab · gpu · 0.0" }).click();
    await expect
      .poll(() => bridge.deviceTerminalAction.mock.calls.at(-1)?.[0])
      .toEqual({ type: "close", id });
    await expect.element(open).toBeVisible();
    await open.click();
    await expect.poll(() => bridge.openDeviceTerminal.mock.calls.length).toBe(2);
    const next = bridge.openDeviceTerminal.mock.calls[1]![0];
    bridge.emit({ id: next.id, type: "exit", code: 45 });
    await expect.element(terminal.getByText("이 tmux 창은 이제 없어요.")).toBeVisible();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("uses the connected alias for new tasks, refreshes on return, and never captures a screen automatically", async () => {
  const readTmux = vi.fn().mockResolvedValue({
    kind: "list",
    multiplexer: false,
    panes: [
      {
        key: "job-20261216-120000-aabbccdd",
        name: "long-job",
        jobState: "running",
        attached: 0,
        dead: false,
      },
    ],
  });
  const bridge = terminalBridge();
  vi.stubGlobal("desktopBridge", { readTmux, ...bridge });
  try {
    await using screen = await openFleet("worker");
    const button = (name: string) => screen.getByRole("button", { name, exact: true });
    await button("기기 연결").click();
    await expect.element(button("long-job 백그라운드 실험 중")).toBeVisible();
    for (const [action, mode, title] of [
      ["새 작업 실행", "task", "새 작업"],
      ["터미널 열기", "shell", "터미널"],
    ] as const) {
      await button(action).click();
      await expect
        .poll(() => bridge.openDeviceTerminal.mock.calls.at(-1)?.[0].target)
        .toEqual({ alias: "worker", mode });
      await button("탭 닫기 worker · " + title).click();
      await expect.element(button("작업 새로고침")).toBeEnabled();
    }
    expect(readTmux.mock.calls).toEqual([
      [{ alias: "worker" }],
      [{ alias: "worker" }],
      [{ alias: "worker" }],
    ]);
    await button("연결 해제").click();
    await expect.element(button("long-job 백그라운드 실험 중")).not.toBeInTheDocument();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("keeps separate shells alive and rejects stale terminal URLs without opening SSH", async () => {
  const bridge = terminalBridge();
  const readTmux = vi.fn().mockResolvedValue({ kind: "list", panes: [] });
  vi.stubGlobal("desktopBridge", { ...bridge, readTmux });
  try {
    await using screen = await openFleet("host", "/terminal/expired");
    await screen.getByRole("button", { name: "기기 연결" }).click();
    expect(bridge.openDeviceTerminal).not.toHaveBeenCalled();
    for (let i = 1; i <= 2; i++) {
      await screen.getByRole("button", { name: "터미널 열기" }).click();
      await expect.poll(() => bridge.openDeviceTerminal.mock.calls.length).toBe(i);
      if (i === 1) await screen.getByRole("link", { name: "Devices", exact: true }).click();
    }
    const [first, second] = bridge.openDeviceTerminal.mock.calls.map(([arg]) => arg.id);
    expect(first).not.toBe(second);
    await screen.getByRole("button", { name: "탭 닫기 host · 터미널 (2)" }).click();
    await expect
      .element(screen.getByRole("link", { name: "host · 터미널", exact: true }))
      .toHaveAttribute("data-workspace-link", "current");
    expect(bridge.deviceTerminalAction).toHaveBeenCalledWith({ type: "close", id: second });
    expect(bridge.deviceTerminalAction).not.toHaveBeenCalledWith({ type: "close", id: first });
    await expect.element(screen.getByRole("textbox")).toHaveFocus();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("links a running pane to a project without reading its screen or opening a terminal", async () => {
  const pane = {
    key: "$7|1|23458|%68",
    session: "$7",
    name: "live-job",
    window: 0,
    index: 0,
    command: "python",
    attached: 1,
    dead: false,
  };
  const readTmux = vi.fn().mockResolvedValue({
    kind: "list",
    panes: [pane, { ...pane, index: 1, key: "$7|1|23458|%69" }],
  });
  const pin = vi.fn().mockResolvedValue(true);
  const bridge = terminalBridge();
  vi.stubGlobal("desktopBridge", { readTmux, ...bridge });
  vi.stubGlobal("ntpoLoops", { pins: async () => [{ title: "Study", token: "project" }], pin });
  try {
    await using screen = await openFleet("pin-host");
    await screen.getByRole("button", { name: "기기 연결" }).click();
    await screen.getByRole("button", { name: "실행 프로젝트에 연결" }).click();
    await screen.getByRole("combobox", { name: "연결할 창" }).click();
    await page.getByRole("option", { name: /live-job.*0\.1/ }).click();
    await screen.getByRole("button", { name: "관측 연결" }).click();
    await expect.element(screen.getByText("저장됨")).toBeVisible();
    expect(pin).toHaveBeenCalledWith("project", "pin-host", "$7|1|23458|%69");
    expect(readTmux).toHaveBeenCalledExactlyOnceWith({ alias: "pin-host" });
    expect(bridge.openDeviceTerminal).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("groups panes by session and directly attaches the chosen window without reading its screen", async () => {
  const alias = "lab-worker-01";
  const panes = [
    ["train_02", "run_batch"],
    ["gpu", "qsub"],
    ["bench_trial_123456", "ssh"],
    ["dev", "claude"],
    ["dev", "codex"],
  ].map(([name, command], i) => {
    const session = "$" + Math.min(4, i + 1);
    return {
      name,
      command,
      key: session + "|1|23458|%" + i,
      session,
      window: i === 4 ? 1 : 0,
      index: 0,
      dead: false,
      attached: i >= 3 ? 2 : 0,
    };
  });
  const readTmux = vi.fn().mockResolvedValue({ kind: "list", panes });
  const bridge = terminalBridge();
  vi.stubGlobal("desktopBridge", { ...bridge, readTmux });
  const dark = document.documentElement.classList.contains("dark");
  try {
    document.documentElement.classList.add("dark");
    await page.viewport(1150, 400);
    await using screen = await openFleet(alias, "/fleet", true);
    const button = (name: RegExp) => screen.getByRole("button", { name });
    await button(/기기 연결/).click();
    await expect.element(screen.getByText("세션 4개 · 창 5개")).toBeVisible();
    await expect.element(screen.getByRole("heading", { name: "dev" })).toBeVisible();
    expect(screen.getByText("접속 2").query()).toBeNull();
    expect(screen.getByText("미접속").query()).toBeNull();
    expect(readTmux).toHaveBeenCalledExactlyOnceWith({ alias });
    await expect.element(button(/미리보기|이 창에 접속/)).not.toBeInTheDocument();
    await captureBoard("tmux-direct");
    await page.viewport(390, 550);
    await expect.element(button(/dev.*0\.0.*claude.*터미널 열기/)).toBeVisible();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
    await captureBoard("tmux-direct-narrow");
    await button(/dev.*1\.0.*codex.*터미널 열기/).click();
    await expect.poll(() => bridge.openDeviceTerminal.mock.calls.length).toBe(1);
    expect(bridge.openDeviceTerminal.mock.calls[0]![0].target).toEqual({
      alias,
      mode: "attach",
      pane: panes[4]!.key,
    });
    expect(readTmux).toHaveBeenCalledExactlyOnceWith({ alias });
  } finally {
    vi.unstubAllGlobals();
    document.documentElement.classList.toggle("dark", dark);
    await page.viewport(1280, 720);
  }
});

it("does not reopen a dismissed log when its read completes later", async () => {
  const deferred = Promise.withResolvers<{ kind: "screen"; screen: string }>();
  const pane = {
    key: "$2|23|43|%2",
    session: "$2",
    name: "delayed",
    command: "sh",
    dead: true,
    attached: 0,
    window: 0,
    index: 0,
  };
  const readTmux = vi
    .fn()
    .mockResolvedValueOnce({ kind: "list", panes: [pane] })
    .mockReturnValueOnce(deferred.promise);
  vi.stubGlobal("desktopBridge", { readTmux });
  try {
    await using screen = await render(<FleetTmux ko aliases={["slow"]} />);
    const button = (name: RegExp) => screen.getByRole("button", { name });
    await button(/기기 연결/).click();
    await button(/delayed.*로그 보기/).click();
    await button(/^닫기$/).click();
    deferred.resolve({ kind: "screen", screen: "late output" });
    await expect.element(button(/작업 새로고침/)).toBeEnabled();
    await expect.element(screen.getByText("late output")).not.toBeInTheDocument();
    await expect.element(screen.getByRole("region", { name: "작업 로그" })).not.toBeInTheDocument();
  } finally {
    vi.unstubAllGlobals();
  }
});

const session = (id: number, name: string, command: string, over: object = {}) => ({
  key: `$${id}|1|23458|%${id}`,
  session: `$${id}`,
  name,
  window: 0,
  index: 0,
  command,
  attached: 0,
  dead: false,
  ...over,
});
const list = (...panes: object[]) => ({ kind: "list", panes });

it("deletes a tmux session only after a confirmation that names what still runs in it", async () => {
  const work = session(1, "work", "bash", { agentState: "idle" });
  const agent = session(1, "work", "claude", { key: "$1|1|23458|%9", window: 1 });
  const other = session(2, "other", "bash", { agentState: "idle" });
  const readTmux = vi
    .fn()
    .mockResolvedValueOnce(list(work, other))
    .mockResolvedValueOnce(list(work, agent, other))
    .mockResolvedValueOnce(list(work, agent, other))
    .mockResolvedValue(list(other));
  const closeTmuxSession = vi.fn().mockResolvedValue({ kind: "closed" });
  using _bridge = stubGlobal("desktopBridge", { readTmux, closeTmuxSession });
  await page.viewport(900, 600);
  await using screen = await render(<FleetTmux ko aliases={["lab-delete"]} />);
  await screen.getByRole("button", { name: "기기 연결" }).click();
  const trash = screen.getByRole("button", { name: "work 세션 삭제" });
  const dialog = page.getByRole("alertdialog", { name: "work 세션을 삭제할까요?" });

  // The agent started after the list was read, so asking reads the device again.
  await trash.click();
  await expect.element(dialog.getByText("실행 중인 claude도 함께 종료돼요.")).toBeVisible();
  await captureBoard("tmux-delete-confirm");
  await dialog.getByRole("button", { name: "취소" }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(closeTmuxSession).not.toHaveBeenCalled();

  await trash.click();
  await dialog.getByRole("button", { name: "삭제" }).click();
  expect(closeTmuxSession).toHaveBeenCalledExactlyOnceWith({
    alias: "lab-delete",
    pane: expect.stringMatching(/^\$1\|1\|23458\|%/),
  });
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(trash).not.toBeInTheDocument();
  await expect.element(screen.getByRole("heading", { name: "other" })).toBeVisible();
});

it("keeps the session and says why when it could not be deleted", async () => {
  const idle = session(3, "notes", "bash", { agentState: "idle" });
  const readTmux = vi.fn().mockResolvedValue(list(idle));
  const closeTmuxSession = vi
    .fn()
    .mockResolvedValueOnce({ kind: "error", code: "stale" })
    .mockRejectedValueOnce(new Error("offline"));
  using _bridge = stubGlobal("desktopBridge", { readTmux, closeTmuxSession });
  await using screen = await render(<FleetTmux ko aliases={["lab-delete-failed"]} />);
  await screen.getByRole("button", { name: "기기 연결" }).click();
  await screen.getByRole("button", { name: "notes 세션 삭제" }).click();
  const dialog = page.getByRole("alertdialog", { name: "notes 세션을 삭제할까요?" });
  await expect.element(dialog.getByText(/함께 종료돼요/)).not.toBeInTheDocument();
  await dialog.getByRole("button", { name: "삭제" }).click();
  await expect
    .element(dialog.getByRole("alert"))
    .toHaveTextContent("세션이 바뀌어서 삭제하지 않았어요.");
  await dialog.getByRole("button", { name: "삭제" }).click();
  await expect
    .element(dialog.getByRole("alert"))
    .toHaveTextContent("연결이 끊겨서 삭제됐는지 확인하지 못했어요.");
  await expect.element(screen.getByText("notes", { exact: true }).first()).toBeInTheDocument();
});

it("offers no deletion in an app that cannot do it", async () => {
  const readTmux = vi.fn().mockResolvedValue(list(session(4, "old", "bash")));
  using _bridge = stubGlobal("desktopBridge", { readTmux });
  await using screen = await render(<FleetTmux ko aliases={["lab-old-app"]} />);
  await screen.getByRole("button", { name: "기기 연결" }).click();
  await expect.element(screen.getByRole("heading", { name: "old" })).toBeVisible();
  expect(screen.getByRole("button", { name: "old 세션 삭제" }).query()).toBeNull();
});

it("offers one deletion per session in a server card's rows", async () => {
  const work = session(5, "work", "claude");
  const second = session(5, "work", "bash", { key: "$5|1|23458|%6", window: 1 });
  const readTmux = vi.fn().mockResolvedValue(list(work, second, session(6, "train", "python")));
  const closeTmuxSession = vi.fn().mockResolvedValue({ kind: "closed" });
  using _bridge = stubGlobal("desktopBridge", { readTmux, closeTmuxSession });
  await using screen = await render(
    <>
      <FleetTmux ko aliases={["lab-rows"]} />
      <FleetTmux ko secondary expandIdle aliases={["lab-rows"]} />
    </>,
  );
  await screen.getByRole("button", { name: "기기 연결" }).click();
  // One from the session card above, one from the rows.
  await expect
    .element(screen.getByRole("button", { name: "train 세션 삭제" }).last())
    .toBeVisible();
  expect(screen.getByRole("button", { name: "work 세션 삭제" }).elements()).toHaveLength(2);
  await screen.getByRole("button", { name: "train 세션 삭제" }).last().click();
  await page.getByRole("alertdialog").getByRole("button", { name: "삭제" }).click();
  expect(closeTmuxSession).toHaveBeenCalledExactlyOnceWith({
    alias: "lab-rows",
    pane: "$6|1|23458|%6",
  });
});

it("connects and disconnects in the connection list without listing sessions", async () => {
  const readTmux = vi
    .fn()
    .mockResolvedValueOnce({ kind: "error", code: "timeout" })
    .mockResolvedValue(list(session(7, "train", "python")));
  using _bridge = stubGlobal("desktopBridge", { readTmux });
  await using screen = await render(<ConfiguredSshHost alias="lab-list" ko inConnectionList />);
  await screen.getByRole("button", { name: "연결", exact: true }).click();
  await screen.getByRole("button", { name: "기기 연결" }).click();
  await expect.element(screen.getByText("연결됨")).toBeVisible();
  expect(screen.getByText("train").query()).toBeNull();
  await screen.getByRole("button", { name: "연결 해제" }).click();
  await expect.element(screen.getByRole("button", { name: "연결", exact: true })).toBeVisible();
});
