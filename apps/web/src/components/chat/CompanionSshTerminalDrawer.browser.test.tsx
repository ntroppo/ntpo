import { EnvironmentId, ThreadId, type DeviceTerminalOpen } from "@ntpo/contracts";
import type { ReactNode } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

const environmentId = EnvironmentId.make("lab-server");
vi.mock("~/state/fleet", async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    fleetPageEnvironmentsAtom: Atom.make([
      { environmentId: "lab-server", label: "Lab server", sshAliases: ["lab-a"] },
      { environmentId: "this-computer", label: "This computer", sshAliases: [] },
    ]),
  };
});

import { researchLocaleScope } from "~/research/harness.testkit";
import { DesignCanvas } from "~/research/shell/DesignWorkspace";
import { render, stubGlobal } from "../../../test/render";
import { DeviceTerminalContext, type TerminalTarget } from "../fleet/deviceTerminalTabs";
import { CompanionSshTerminalLane, CompanionSshTerminalToggle } from "./CompanionSshTerminal";
import { CompanionSshTerminalDrawer } from "./CompanionSshTerminalDrawer";

function fakeBridge() {
  const openDeviceTerminal = vi.fn(async (_input: DeviceTerminalOpen) => ({ kind: "launched" }));
  const deviceTerminalAction = vi.fn(async (_action: { type: string }) => true);
  return { openDeviceTerminal, deviceTerminalAction, onDeviceTerminal: () => () => {} };
}

function Tabs({ open, children }: { open: (target: TerminalTarget) => void; children: ReactNode }) {
  return (
    <DeviceTerminalContext
      value={{
        tabs: [],
        strip: [],
        activeId: undefined,
        open,
        closeTab: () => {},
        disconnect: () => {},
      }}
    >
      {children}
    </DeviceTerminalContext>
  );
}

const drawer = (props: { open?: boolean; connected?: boolean; onClose?: () => void } = {}) => (
  <div className="flex h-96">
    <CompanionSshTerminalDrawer
      open
      sshAlias="lab-a"
      serverLabel="Lab server"
      connected
      onClose={() => {}}
      {...props}
    />
  </div>
);

it("points browser users to the desktop app and collapses from the header", async () => {
  using _locale = researchLocaleScope("ko");
  using _bridge = stubGlobal("desktopBridge", undefined);
  const onClose = vi.fn();
  const open = vi.fn();
  await using screen = await render(<Tabs open={open}>{drawer({ onClose })}</Tabs>);

  await expect.element(screen.getByRole("heading", { name: "Lab server · 터미널" })).toBeVisible();
  await expect.element(screen.getByRole("img", { name: "서버 연결됨" })).toBeVisible();
  await expect
    .element(screen.getByText("데스크톱 앱에서 SSH 터미널을 바로 열 수 있어요."))
    .toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "새 탭으로 열기" }))
    .not.toBeInTheDocument();
  await screen.getByRole("button", { name: "접기" }).click();
  expect(onClose).toHaveBeenCalledOnce();
});

it("opens the same server in a terminal tab", async () => {
  using _locale = researchLocaleScope("ko");
  using _bridge = stubGlobal("desktopBridge", fakeBridge());
  const open = vi.fn();
  await using screen = await render(<Tabs open={open}>{drawer()}</Tabs>);

  await screen.getByRole("button", { name: "새 탭으로 열기" }).click();
  expect(open).toHaveBeenCalledExactlyOnceWith({
    target: { alias: "lab-a", mode: "shell" },
    title: "터미널",
  });
});

it("starts SSH only while open and ends it on collapse", async () => {
  using _locale = researchLocaleScope("ko");
  const bridge = fakeBridge();
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(drawer({ open: false }));
  await expect.element(screen.getByRole("complementary")).not.toBeInTheDocument();
  expect(bridge.openDeviceTerminal).not.toHaveBeenCalled();

  await screen.rerender(drawer());
  await vi.waitFor(() => expect(bridge.openDeviceTerminal).toHaveBeenCalledOnce());
  const launched = bridge.openDeviceTerminal.mock.calls[0]![0];
  expect(launched.target).toEqual({ alias: "lab-a", mode: "shell" });

  await screen.rerender(drawer({ open: false }));
  await vi.waitFor(() =>
    expect(bridge.deviceTerminalAction).toHaveBeenCalledWith({ type: "close", id: launched.id }),
  );
});

it("reconnects after a failed connection without offering a tmux list", async () => {
  using _locale = researchLocaleScope("ko");
  const bridge = fakeBridge();
  bridge.openDeviceTerminal.mockResolvedValueOnce({ kind: "error", code: "ssh" } as never);
  using _bridge = stubGlobal("desktopBridge", bridge);
  await using screen = await render(drawer({ connected: false }));

  await expect.element(screen.getByText("SSH 키와 네트워크를 확인해 주세요.")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "tmux 고르기" })).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "다시 연결" }).click();
  await vi.waitFor(() => expect(bridge.openDeviceTerminal).toHaveBeenCalledTimes(2));
});

it("toggles per thread, beside a wide chat and over a narrow one", async () => {
  using _locale = researchLocaleScope("ko");
  using _bridge = stubGlobal("desktopBridge", undefined);
  await page.viewport(1200, 800);
  const chat = (thread: string, environment = environmentId) => {
    const threadRef = { environmentId: environment, threadId: ThreadId.make(thread) };
    return (
      <div className="flex h-dvh flex-col">
        <CompanionSshTerminalToggle threadRef={threadRef} />
        <DesignCanvas
          aside={<CompanionSshTerminalLane threadRef={threadRef} onClosed={() => {}} />}
        >
          <main className="flex-1">Chat</main>
        </DesignCanvas>
      </div>
    );
  };
  await using screen = await render(chat("one"));
  const toggle = screen.getByRole("button", { name: "터미널", exact: true });
  const panel = screen.getByRole("complementary", { name: "서버 터미널" });
  const left = (element: Element) => element.getBoundingClientRect().left;
  const right = (element: Element) => element.getBoundingClientRect().right;

  await expect.element(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect.element(toggle).toHaveAttribute("aria-pressed", "true");
  await expect.element(panel).toBeVisible();
  const main = screen.getByRole("main");
  expect(right(main.element())).toBeLessThanOrEqual(left(panel.element()));

  await page.viewport(390, 800);
  await vi.waitFor(() => {
    expect(left(panel.element())).toBe(left(main.element()));
    expect(right(panel.element())).toBe(right(main.element()));
  });

  await screen.rerender(chat("two"));
  await expect.element(panel).not.toBeInTheDocument();
  await screen.rerender(chat("one"));
  await screen.getByRole("button", { name: "접기" }).click();
  await expect.element(toggle).toHaveAttribute("aria-pressed", "false");

  await screen.rerender(chat("three", EnvironmentId.make("this-computer")));
  await expect.element(toggle).not.toBeInTheDocument();
});
