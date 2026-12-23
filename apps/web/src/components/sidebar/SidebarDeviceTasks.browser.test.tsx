import { RegistryContext } from "@effect/atom-react";
import type { DesktopTmuxPane } from "@ntpo/contracts";
import { AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";

import { researchLocaleScope } from "~/research/harness.testkit";
import { render } from "../../../test/render";
import { terminalWorkspaceRequest } from "../fleet/terminalWorkspaceRequest";
import { SidebarDeviceTasks } from "./SidebarDeviceTasks";

const pane = (name: string, command: string, more?: Partial<DesktopTmuxPane>): DesktopTmuxPane => ({
  key: `${name}|${more?.index ?? 0}`,
  session: name,
  name,
  window: 0,
  index: 0,
  command,
  attached: 0,
  dead: false,
  ...more,
});

it("lists running work, asks for its terminal, and sends a background job to the device page", async () => {
  using _locale = researchLocaleScope("ko");
  vi.stubGlobal("desktopBridge", { openDeviceTerminal: vi.fn() });
  const registry = AtomRegistry.make();
  const onShowDevice = vi.fn();
  try {
    await using screen = await render(
      <RegistryContext value={registry}>
        <SidebarDeviceTasks
          alias="lab-a"
          ko
          onShowDevice={onShowDevice}
          panes={[
            pane("shell", "bash"),
            pane("train", "python"),
            pane("train", "python", { index: 1 }),
            pane("board", "tensorboard"),
            pane("ended", "python", { dead: true }),
            pane("nightly", "", { jobState: "running" }),
          ]}
        />
      </RegistryContext>,
    );
    const button = (name: string) => screen.getByRole("button", { name, exact: true });
    // Panes of one session are told apart.
    await expect.element(button("train · 0.1 · python · 터미널 열기")).toBeVisible();
    expect(screen.getByText("shell").query()).toBeNull();
    expect(screen.getByText("ended").query()).toBeNull();
    expect(screen.getByRole("listitem").all()).toHaveLength(4);

    await button("1개 더 보기").click();
    await button("nightly · 기기에서 보기").click();
    expect(onShowDevice).toHaveBeenCalledOnce();
    expect(registry.get(terminalWorkspaceRequest)).toBeNull();
    await button("접기").click();
    expect(button("nightly · 기기에서 보기").query()).toBeNull();

    await button("board · tensorboard · 터미널 열기").click();
    expect(registry.get(terminalWorkspaceRequest)).toEqual({
      kind: "terminal",
      terminal: {
        title: "board · 0.0",
        target: { alias: "lab-a", mode: "attach", pane: "board|0" },
      },
    });
  } finally {
    registry.dispose();
    vi.unstubAllGlobals();
  }
});
