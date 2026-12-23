import { RegistryContext } from "@effect/atom-react";
import type { DesktopTmuxPane, DeviceTerminalEvent, DeviceTerminalOpen } from "@ntpo/contracts";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

import { getLocalStorageItem, setLocalStorageItem } from "~/hooks/useLocalStorage";
import { researchLocaleScope } from "~/research/harness.testkit";
import { aliasesSchema, registeredAliasesKey } from "~/state/registeredSshHosts";
import { render } from "../../../test/render";
import { DeviceTerminalWorkspaces } from "./DeviceTerminalWorkspaces";
import { openTerminalsKey } from "./openTerminals";
import { terminalWorkspaceRequest } from "./terminalWorkspaceRequest";
import {
  savedTerminalWorkspacesKey,
  savedTerminalWorkspacesSchema,
} from "./terminalWorkspacesStore";

const savedLayouts = () =>
  getLocalStorageItem(savedTerminalWorkspacesKey, savedTerminalWorkspacesSchema) ?? [];

async function openWorkspaces(registry = AtomRegistry.make(), keepOpenTerminals = false) {
  if (!keepOpenTerminals) localStorage.removeItem(openTerminalsKey);
  const root = createRootRoute({
    component: () => (
      <DeviceTerminalWorkspaces>
        <Outlet />
      </DeviceTerminalWorkspaces>
    ),
  });
  const child = (path: string) =>
    createRoute({ getParentRoute: () => root, path, component: () => null });
  const router = createRouter({
    routeTree: root.addChildren([child("/"), child("/fleet"), child("/terminal/$terminalId")]),
    history: createMemoryHistory({ initialEntries: ["/terminal/workspace"] }),
    disableGlobalCatchBoundary: true,
  });
  const screen = await render(
    <RegistryContext value={registry}>
      <RouterProvider router={router} />
    </RegistryContext>,
    { router: false },
  );
  return { screen, router };
}

it("saves a new layout by itself, keeps it after its terminals close, and opens it again", async () => {
  using _locale = researchLocaleScope("ko");
  localStorage.removeItem(savedTerminalWorkspacesKey);
  setLocalStorageItem(registeredAliasesKey, ["lab-a", "lab-b"], aliasesSchema);
  const openDeviceTerminal = vi.fn().mockResolvedValue({ kind: "launched" });
  vi.stubGlobal("desktopBridge", {
    discoverSshHosts: async () =>
      ["lab-a", "lab-b"].map((alias) => ({ alias, source: "ssh-config" })),
    readTmux: vi.fn().mockResolvedValue({ kind: "list", panes: [] }),
    openDeviceTerminal,
    deviceTerminalAction: vi.fn().mockResolvedValue(true),
    onDeviceTerminal: () => () => {},
  });
  try {
    await page.viewport(1200, 800);
    const { screen, router } = await openWorkspaces();
    await using _screen = screen;
    await expect.element(screen.getByText(/아직 저장한 구성이 없어요/)).toBeVisible();
    await screen.getByRole("button", { name: "새 구성" }).click();
    await page.getByRole("checkbox", { name: "lab-b" }).click();
    await page.getByRole("button", { name: "만들고 열기" }).click();
    await expect.poll(() => openDeviceTerminal.mock.calls.length).toBe(2);
    expect(openDeviceTerminal.mock.calls.map(([input]) => input.target)).toEqual([
      { alias: "lab-a", mode: "shell" },
      { alias: "lab-b", mode: "shell" },
    ]);
    // The address names no device.
    expect(router.state.location.href).not.toMatch(/lab/);
    const [created] = savedLayouts();
    expect(created?.layout).toBe("split-2-h");

    // Splitting further saves without a save button.
    await screen.getByRole("button", { name: "창 분할 레이아웃" }).click();
    await page.getByRole("button", { name: "4분할" }).click();
    await expect.poll(() => savedLayouts()[0]?.layout).toBe("grid-2x2");
    expect(savedLayouts()).toHaveLength(1);

    for (let left = 2; left > 0; left--)
      await screen.getByRole("button", { name: "터미널 닫기" }).first().click();
    await expect.poll(() => router.state.location.pathname).toBe("/fleet");
    expect(savedLayouts()[0]?.panes.map((pane) => pane.alias)).toEqual(["lab-a", "lab-b"]);

    await router.navigate({ to: "/terminal/$terminalId", params: { terminalId: "workspace" } });
    await screen.getByRole("button", { name: "lab-a 외 1대 열기" }).click();
    await expect.poll(() => openDeviceTerminal.mock.calls.length).toBe(4);

    // Deleting a layout that is open does not save it again.
    await router.navigate({ to: "/terminal/$terminalId", params: { terminalId: "workspace" } });
    await screen.getByRole("button", { name: "lab-a 외 1대 메뉴" }).click();
    await page.getByRole("menuitem", { name: "삭제" }).click();
    await expect.element(screen.getByText(/아직 저장한 구성이 없어요/)).toBeVisible();
    expect(savedLayouts()).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
    localStorage.removeItem(savedTerminalWorkspacesKey);
    localStorage.removeItem(registeredAliasesKey);
  }
});

it("opens a running task asked for from the sidebar once, and returns to it when asked again", async () => {
  using _locale = researchLocaleScope("ko");
  const openDeviceTerminal = vi.fn().mockResolvedValue({ kind: "launched" });
  vi.stubGlobal("desktopBridge", {
    discoverSshHosts: async () => [],
    readTmux: vi.fn().mockResolvedValue({ kind: "list", panes: [] }),
    openDeviceTerminal,
    deviceTerminalAction: vi.fn().mockResolvedValue(true),
    onDeviceTerminal: () => () => {},
  });
  const registry = AtomRegistry.make();
  const target = { alias: "lab-a", mode: "attach", pane: "$1|1|100|%0" } as const;
  const ask = () =>
    registry.set(terminalWorkspaceRequest, {
      kind: "terminal",
      terminal: { title: "train · 0.0", target },
    });
  try {
    const { screen, router } = await openWorkspaces(registry);
    await using _screen = screen;
    ask();
    await expect.poll(() => openDeviceTerminal.mock.calls.length).toBe(1);
    expect(openDeviceTerminal.mock.calls[0]?.[0].target).toEqual(target);
    const opened = router.state.location.pathname;
    expect(opened).not.toBe("/terminal/workspace");
    await router.navigate({ to: "/fleet" });
    ask();
    await expect.poll(() => router.state.location.pathname).toBe(opened);
    expect(openDeviceTerminal).toHaveBeenCalledOnce();
  } finally {
    registry.dispose();
    vi.unstubAllGlobals();
  }
});

it("says it is connecting until the host shows something", async () => {
  using _locale = researchLocaleScope("ko");
  let show: (event: DeviceTerminalEvent) => void = () => {};
  const openDeviceTerminal = vi.fn().mockResolvedValue({ kind: "launched" });
  vi.stubGlobal("desktopBridge", {
    discoverSshHosts: async () => [],
    readTmux: vi.fn().mockResolvedValue({ kind: "list", panes: [] }),
    openDeviceTerminal,
    deviceTerminalAction: vi.fn().mockResolvedValue(true),
    onDeviceTerminal: (listener: typeof show) => {
      show = listener;
      return () => {};
    },
  });
  const registry = AtomRegistry.make();
  try {
    const { screen } = await openWorkspaces(registry);
    await using _screen = screen;
    registry.set(terminalWorkspaceRequest, {
      kind: "terminal",
      terminal: { title: "터미널", target: { alias: "lab-a", mode: "shell" } },
    });
    await expect.poll(() => openDeviceTerminal.mock.calls.length).toBe(1);
    const status = screen.getByRole("status").filter({ hasText: "연결 중" });
    await expect.element(status).toBeVisible();
    show({ id: openDeviceTerminal.mock.calls[0]?.[0].id, type: "output", data: "lab-a$ " });
    await expect.element(status).not.toBeInTheDocument();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("shows a split workspace as one tab and closes all of its terminals with it", async () => {
  using _locale = researchLocaleScope("ko");
  localStorage.removeItem(savedTerminalWorkspacesKey);
  const openDeviceTerminal = vi.fn().mockResolvedValue({ kind: "launched" });
  vi.stubGlobal("desktopBridge", {
    discoverSshHosts: async () => [],
    readTmux: vi.fn().mockResolvedValue({ kind: "list", panes: [] }),
    openDeviceTerminal,
    deviceTerminalAction: vi.fn().mockResolvedValue(true),
    onDeviceTerminal: () => () => {},
  });
  setLocalStorageItem(
    savedTerminalWorkspacesKey,
    [
      {
        id: "six",
        name: "",
        layout: "grid-3x2",
        panes: ["lab-a", "lab-b", "lab-c", "lab-a", "lab-b", "lab-c"].map((alias, slot) => ({
          slot,
          alias,
          mode: "shell" as const,
          title: "터미널",
        })),
        updatedAt: 1,
      },
    ],
    savedTerminalWorkspacesSchema,
  );
  const registry = AtomRegistry.make();
  try {
    await page.viewport(1200, 800);
    const { screen, router } = await openWorkspaces(registry);
    await using _screen = screen;
    registry.set(terminalWorkspaceRequest, {
      kind: "terminal",
      terminal: { title: "터미널", target: { alias: "lab-z", mode: "shell" } },
    });
    await expect.poll(() => openDeviceTerminal.mock.calls.length).toBe(1);
    registry.set(terminalWorkspaceRequest, { kind: "open", id: "six" });
    await expect.poll(() => openDeviceTerminal.mock.calls.length).toBe(7);

    const strip = screen.getByRole("navigation", { name: "열린 작업" });
    const workspace = strip.getByRole("link", { name: "lab-a 외 2대" });
    await expect.element(workspace).toBeVisible();
    await expect.element(strip.getByRole("link", { name: "lab-z · 터미널" })).toBeVisible();
    expect(strip.getByRole("link", { name: /lab-/ }).elements()).toHaveLength(2);
    const name = workspace.element().querySelector("span")!;
    expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);

    // Any of its terminals keeps the one tab current.
    await screen.getByText("lab-c · 터미널", { exact: true }).click();
    await expect.element(workspace).toHaveAttribute("data-workspace-link", "current");

    await screen.getByRole("button", { name: "열린 작업 목록" }).click();
    expect(page.getByRole("menuitem", { name: /lab-/ }).elements()).toHaveLength(2);
    await page.getByRole("menuitem", { name: "현재 탭 닫기" }).click();
    await expect.element(workspace).not.toBeInTheDocument();
    await expect
      .element(strip.getByRole("link", { name: "lab-z · 터미널" }))
      .toHaveAttribute("data-workspace-link", "current");
    await router.navigate({ to: "/terminal/$terminalId", params: { terminalId: "workspace" } });
    await screen.getByRole("button", { name: "lab-a 외 2대 열기" }).click();
    await expect.poll(() => openDeviceTerminal.mock.calls.length).toBe(13);
  } finally {
    registry.dispose();
    vi.unstubAllGlobals();
    localStorage.removeItem(savedTerminalWorkspacesKey);
  }
});

it("returns to the tmux session a plain terminal was in, after the app restarts and after a drop", async () => {
  using _locale = researchLocaleScope("ko");
  const session = {
    key: "$1|1|100|%0",
    session: "$1",
    name: "train",
    window: 0,
    index: 0,
    command: "codex",
    attached: 1,
    dead: false,
  };
  const opened: DeviceTerminalOpen[] = [];
  let emit = (_event: DeviceTerminalEvent) => {};
  const readTmux = vi.fn(async () => ({
    kind: "list" as const,
    panes: [{ ...session, terminals: opened.flatMap((input) => (input.tab ? [input.tab] : [])) }],
  }));
  vi.stubGlobal("desktopBridge", {
    discoverSshHosts: async () => [],
    readTmux,
    openDeviceTerminal: async (input: DeviceTerminalOpen) => {
      opened.push(input);
      return { kind: "launched" };
    },
    deviceTerminalAction: vi.fn().mockResolvedValue(true),
    onDeviceTerminal: (listener: typeof emit) => {
      emit = listener;
      return () => {};
    },
  });
  const attached = { alias: "lab-a", mode: "attach", pane: session.key };
  try {
    let location = "";
    {
      const registry = AtomRegistry.make();
      const { screen, router } = await openWorkspaces(registry);
      await using _screen = screen;
      registry.set(terminalWorkspaceRequest, {
        kind: "terminal",
        terminal: { title: "터미널", target: { alias: "lab-a", mode: "shell" } },
      });
      await expect.poll(() => opened.length).toBe(1);
      // The person runs tmux inside the plain terminal.
      emit({ id: opened[0]!.id, type: "output", data: "\u001b[?1049h" });
      await expect.poll(() => localStorage.getItem(openTerminalsKey)).toContain(session.key);
      location = router.state.location.pathname.split("/").at(-1)!;
    }
    const { screen, router } = await openWorkspaces(AtomRegistry.make(), true);
    await using _screen = screen;
    // Nothing connects until the terminal is looked at.
    expect(opened).toHaveLength(1);
    await router.navigate({ to: "/terminal/$terminalId", params: { terminalId: location } });
    await expect.poll(() => opened.length).toBe(2);
    expect(opened[1]?.target).toEqual(attached);

    let now = Date.parse("2026-12-20T00:00:00.000Z");
    using _clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    emit({ id: opened[1]!.id, type: "output", data: "ready" });
    now += 60_000;
    emit({ id: opened[1]!.id, type: "exit", code: 255 });
    await expect.element(screen.getByText("다시 연결하는 중이에요")).toBeVisible();
    await expect.poll(() => opened.length).toBe(3);
    expect(opened[2]?.target).toEqual(attached);
  } finally {
    vi.unstubAllGlobals();
    localStorage.removeItem(openTerminalsKey);
  }
});

function terminalHost(panes: readonly DesktopTmuxPane[]) {
  const opened: DeviceTerminalOpen[] = [];
  const listeners = new Set<(event: DeviceTerminalEvent) => void>();
  const readTmux = vi.fn(async () => ({
    kind: "list" as const,
    panes: panes.map((pane) => ({
      ...pane,
      terminals: opened.slice(-1).flatMap((input) => (input.tab ? [input.tab] : [])),
    })),
  }));
  vi.stubGlobal("desktopBridge", {
    discoverSshHosts: async () => [],
    readTmux,
    openDeviceTerminal: async (input: DeviceTerminalOpen) => {
      opened.push(input);
      return { kind: "launched" };
    },
    deviceTerminalAction: vi.fn().mockResolvedValue(true),
    onDeviceTerminal: (listener: (event: DeviceTerminalEvent) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });
  return {
    opened,
    readTmux,
    emit: (
      event:
        | Omit<Extract<DeviceTerminalEvent, { type: "output" }>, "id">
        | Omit<Extract<DeviceTerminalEvent, { type: "exit" }>, "id">,
    ) => {
      const id = opened.at(-1)!.id;
      for (const listener of listeners) listener({ ...event, id });
    },
    [Symbol.dispose]: () => {
      vi.unstubAllGlobals();
      localStorage.removeItem(openTerminalsKey);
      localStorage.removeItem(savedTerminalWorkspacesKey);
    },
  };
}

const session = (id: number, name: string, window = 0, active = true): DesktopTmuxPane => ({
  key: `$${id}|1796900000|100|%${id}${window}`,
  session: `$${id}`,
  name,
  window,
  index: 0,
  command: "bash",
  attached: 0,
  dead: false,
  active,
});

it("reconnects a dropped plain terminal by itself, and to the tmux session entered in it", async () => {
  using _locale = researchLocaleScope("ko");
  using host = terminalHost([session(1, "train")]);
  const registry = AtomRegistry.make();
  const { screen } = await openWorkspaces(registry);
  await using _screen = screen;
  registry.set(terminalWorkspaceRequest, {
    kind: "terminal",
    terminal: { title: "터미널", target: { alias: "lab-a", mode: "shell" } },
  });
  await expect.poll(() => host.opened.length).toBe(1);
  let now = Date.parse("2026-12-20T00:00:00.000Z");
  using _clock = vi.spyOn(Date, "now").mockImplementation(() => now);

  host.emit({ type: "output", data: "lab-a$ " });
  now += 60_000;
  host.emit({ type: "exit", code: 255 });
  await expect.element(screen.getByText("다시 연결하는 중이에요")).toBeVisible();
  await expect.poll(() => host.opened.length).toBe(2);
  expect(host.opened[1]?.target).toEqual({ alias: "lab-a", mode: "shell" });

  // ssh's own error text is not a working connection, so the count goes on.
  host.emit({ type: "output", data: "ssh: connect to host lab-a: timed out" });
  host.emit({ type: "exit", code: 255 });
  await expect.element(screen.getByText(/뒤에 다시 시도해요 \(2\/8\)/)).toBeVisible();
  await screen.getByRole("button", { name: "지금 연결" }).click();
  await expect.poll(() => host.opened.length).toBe(3);

  host.emit({ type: "output", data: "lab-a$ \u001b[?1049h" });
  await expect.poll(() => localStorage.getItem(openTerminalsKey)).toContain("$1|");
  now += 60_000;
  host.emit({ type: "exit", code: 255 });
  await expect.poll(() => host.opened.length).toBe(4);
  expect(host.opened[3]?.target).toMatchObject({ mode: "attach", pane: "$1|1796900000|100|%10" });
});

it("regression: a restored tmux terminal that fails at once at launch keeps its place and reconnects", async () => {
  using _locale = researchLocaleScope("ko");
  using host = terminalHost([session(1, "train")]);
  let location = "";
  {
    const registry = AtomRegistry.make();
    const { screen, router } = await openWorkspaces(registry);
    await using _screen = screen;
    registry.set(terminalWorkspaceRequest, {
      kind: "terminal",
      terminal: { title: "터미널", target: { alias: "lab-a", mode: "shell" } },
    });
    await expect.poll(() => host.opened.length).toBe(1);
    host.emit({ type: "output", data: "lab-a$ \u001b[?1049h" });
    await expect.poll(() => localStorage.getItem(openTerminalsKey)).toContain("$1|");
    location = router.state.location.pathname.split("/").at(-1)!;
  }
  const { screen, router } = await openWorkspaces(AtomRegistry.make(), true);
  await using _screen = screen;
  await router.navigate({ to: "/terminal/$terminalId", params: { terminalId: location } });
  await expect.poll(() => host.opened.length).toBe(2);
  expect(host.opened[1]?.target).toMatchObject({ mode: "attach" });
  host.emit({ type: "output", data: "ssh: connect to host lab-a: Network is unreachable" });
  host.emit({ type: "exit", code: 255 });
  await expect.element(screen.getByText("다시 연결하는 중이에요")).toBeVisible();
  await expect.poll(() => host.opened.length).toBe(3);
  expect(localStorage.getItem(openTerminalsKey)).toContain(location);
});

it("offers to reconnect a terminal that never connected instead of trying by itself", async () => {
  using _locale = researchLocaleScope("ko");
  using host = terminalHost([]);
  const registry = AtomRegistry.make();
  const { screen } = await openWorkspaces(registry);
  await using _screen = screen;
  registry.set(terminalWorkspaceRequest, {
    kind: "terminal",
    terminal: { title: "터미널", target: { alias: "lab-a", mode: "shell" } },
  });
  await expect.poll(() => host.opened.length).toBe(1);
  host.emit({ type: "output", data: "Permission denied (publickey)." });
  host.emit({ type: "exit", code: 255 });
  await expect.element(screen.getByText("연결하지 못했어요")).toBeVisible();
  await expect.element(screen.getByText("SSH 키와 네트워크를 확인해 주세요.")).toBeVisible();
  expect(screen.getByText("다시 연결하는 중이에요").query()).toBeNull();
  await screen.getByRole("button", { name: "다시 연결" }).click();
  await expect.poll(() => host.opened.length).toBe(2);
});

it("asks which tmux session to enter when a layout opens on a device that has some", async () => {
  using _locale = researchLocaleScope("ko");
  using host = terminalHost([
    session(1, "codex", 0, false),
    session(1, "codex", 1),
    session(2, "train"),
  ]);
  setLocalStorageItem(
    savedTerminalWorkspacesKey,
    [
      {
        id: "two",
        name: "",
        layout: "split-2-h",
        panes: [0, 1].map((slot) => ({
          slot,
          alias: "lab-a",
          mode: "shell" as const,
          title: "터미널",
        })),
        updatedAt: 1,
      },
    ],
    savedTerminalWorkspacesSchema,
  );
  await page.viewport(1200, 800);
  const registry = AtomRegistry.make();
  const { screen } = await openWorkspaces(registry);
  await using _screen = screen;
  registry.set(terminalWorkspaceRequest, { kind: "open", id: "two" });
  await expect.poll(() => screen.getByRole("button", { name: /^codex/ }).elements().length).toBe(2);
  expect(host.opened).toHaveLength(0);
  await expect
    .element(screen.getByRole("button", { name: /^codex.*창 2개/ }).first())
    .toBeVisible();

  // The window the session shows now stays the one shown.
  await screen
    .getByRole("button", { name: /^codex/ })
    .first()
    .click();
  await expect.poll(() => host.opened.length).toBe(1);
  expect(host.opened[0]?.target).toMatchObject({ mode: "attach", pane: "$1|1796900000|100|%11" });
  await screen.getByRole("button", { name: "일반 터미널" }).click();
  await expect.poll(() => host.opened.length).toBe(2);
  expect(host.opened[1]?.target).toEqual({ alias: "lab-a", mode: "shell" });

  await screen.getByRole("button", { name: "lab-a tmux 고르기" }).first().click();
  await expect.element(page.getByRole("menuitem", { name: /codex.*보는 중/ })).toBeVisible();
  await page.getByRole("menuitem", { name: /train/ }).click();
  await expect.poll(() => host.opened.length).toBe(3);
  expect(host.opened[2]?.target).toMatchObject({ mode: "attach", pane: "$2|1796900000|100|%20" });
});
