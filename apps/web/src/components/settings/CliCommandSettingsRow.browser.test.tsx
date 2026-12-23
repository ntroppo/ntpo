import type { ToastManagerAddOptions } from "@base-ui/react/toast";
import type { DesktopCliCommandState } from "@ntpo/contracts";
import { GTProvider } from "gt-react";
import zh from "../../i18n/translations/zh.json";
import { expect, it, vi } from "vite-plus/test";
import { render, stubGlobal } from "../../../test/render";
import type { ThreadToastData } from "../ui/toast";
import { SETTINGS_SEARCH_ITEMS, searchableSetting } from "./settingsSearch";

type CapturedToast = ToastManagerAddOptions<ThreadToastData>;
const toasts: CapturedToast[] = [];
vi.mock(import("../ui/toast"), async (original) => {
  const actual = await original();
  const toastManager: typeof actual.toastManager = {
    ...actual.toastManager,
    add: (options) => {
      toasts.push(options as CapturedToast);
      return "toast-test-1";
    },
  };
  return { ...actual, toastManager };
});

import { CliCommandSettingsRow } from "./CliCommandSettingsRow";

it.each([false, true])(
  "blocks a shadowed install but permits removal (#27286), installed=%s",
  async (installed) => {
    const state: DesktopCliCommandState = {
      supported: true,
      installedPath: installed ? "/home/test/.local/bin/ntpo" : null,
      onPath: false,
      launcherPath: "/home/test/.ntpo/bin/ntpo",
      shadowedBy: "/usr/local/bin/ntpo",
    };
    const uninstall = vi.fn(async () => state);
    using _bridge = stubGlobal("desktopBridge", {
      cliCommand: {
        getState: vi.fn(async () => state),
        install: vi.fn(async () => state),
        uninstall,
      },
      getLocalEnvironmentEnabled: () => true,
      getLocalEnvironmentBootstraps: () => [],
    });
    await using screen = await render(<CliCommandSettingsRow />);
    const button = screen.getByRole("button", { name: installed ? "Remove" : "Install" });
    if (installed) {
      await expect.element(button).toBeEnabled();
      await button.click();
      expect(uninstall).toHaveBeenCalledOnce();
    } else {
      await expect.element(button).toBeDisabled();
    }
  },
);

it("labels the desktop CLI row and its registry entry by the ntpo command", () => {
  expect(searchableSetting("cli-command").title).toBe("ntpo command");
  const entry = SETTINGS_SEARCH_ITEMS.find((item) => item.id === "cli-command");
  expect(entry?.title).toBe("ntpo command");
  expect(entry?.searchTerms?.join(" ")).toMatch(/\bntpo\b/);
  expect(entry?.searchTerms?.join(" ")).not.toMatch(/ntpo/);
});

it("names the ntpo command, not the old CLI, in the install failure toast", async () => {
  const state: DesktopCliCommandState = {
    supported: true,
    installedPath: null,
    onPath: false,
    launcherPath: "/home/test/.ntpo/bin/ntpo",
  };
  using _bridge = stubGlobal("desktopBridge", {
    cliCommand: {
      getState: async () => state,
      install: async () => {
        throw new Error("Could not set up the ntpo command launcher.");
      },
      uninstall: async () => state,
    },
  });
  await using screen = await render(<CliCommandSettingsRow />);
  await screen.getByRole("button", { name: "Install", exact: true }).click();
  await vi.waitFor(() => expect(toasts).toHaveLength(1));
  expect(toasts[0]).toMatchObject({
    type: "error",
    title: "Could not install the ntpo command",
    description: "Could not set up the ntpo command launcher.",
  });
  expect(`${toasts[0]?.title} ${toasts[0]?.description ?? ""}`).not.toMatch(/\bntpo\b/i);
});

it("localizes the CLI setting and preserves the installation path", async () => {
  const path = "/Users/example/测试 bin/ntpo";
  const state: DesktopCliCommandState = {
    supported: true,
    installedPath: null,
    onPath: false,
    launcherPath: path,
  };
  using _bridge = stubGlobal("desktopBridge", {
    cliCommand: {
      getState: async () => state,
      install: async () => ({ ...state, installedPath: path, onPath: true }),
      uninstall: async () => state,
    },
  });
  await using screen = await render(
    <GTProvider locale="zh" translations={{ zh }}>
      <CliCommandSettingsRow />
    </GTProvider>,
  );
  await expect.element(screen.getByText("ntpo 命令", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("在任意终端运行 ntpo 命令。")).toBeVisible();
  await screen.getByRole("button", { name: "安装", exact: true }).click();
  await expect.element(screen.getByText(`已安装到 ${path}。打开新终端即可使用。`)).toBeVisible();
  await screen.getByRole("button", { name: "移除", exact: true }).click();
  await expect.element(screen.getByRole("button", { name: "安装", exact: true })).toBeVisible();
});
