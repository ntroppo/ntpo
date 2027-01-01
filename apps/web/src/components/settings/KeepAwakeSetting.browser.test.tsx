import { DEFAULT_SERVER_SETTINGS } from "@ntpo/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  update: vi.fn(),
  settings: {},
  capabilities: {} as object,
}));

vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useSettingsScope: (() => ({
    targets: [],
    connectedEnvironments: [
      { environmentId: "env", serverConfig: { environment: { capabilities: state.capabilities } } },
    ],
  })) as never,
}));
vi.mock(import("./useScopedSettings"), async (original) => ({
  ...(await original()),
  useScopedSettings: (() => state.settings) as never,
  useScopedSettingsMixed: () => false,
  useUpdateScopedSettings: () => state.update,
}));
vi.mock(import("./settingsLayout"), async (original) => ({
  ...(await original()),
  SettingsRow: ({ control, status }) => (
    <div>
      {control}
      <p>{status}</p>
    </div>
  ),
}));

import { KeepAwakeSetting } from "./KeepAwakeSetting";

function setup(settings: Partial<typeof DEFAULT_SERVER_SETTINGS> = {}, keepAwakeModes = true) {
  state.update.mockReset();
  state.settings = { ...DEFAULT_SERVER_SETTINGS, ...settings };
  state.capabilities = {
    keepAwakeWhileAgentsWork: true,
    ...(keepAwakeModes && { keepAwakeModes }),
  };
}
const choice = (name: string) => page.getByRole("button", { name, exact: true });
const screenSwitch = page.getByRole("switch", { name: "Keep the screen on too" });

describe("keep awake setting", () => {
  it("starts at while working and writes Always", async () => {
    setup();
    await using _screen = await render(<KeepAwakeSetting />);
    await expect.element(choice("While working")).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(choice("Always"));
    expect(state.update).toHaveBeenCalledExactlyOnceWith({
      keepAwakeWhileAgentsWork: true,
      keepAwakeAlways: true,
    });
  });

  it("keeps the current choice when it is pressed again", async () => {
    setup({ keepAwakeAlways: true });
    await using _screen = await render(<KeepAwakeSetting />);
    await userEvent.click(choice("Always"));
    await expect.element(choice("Always")).toHaveAttribute("aria-pressed", "true");
    expect(state.update).not.toHaveBeenCalled();
  });

  it("locks the screen choice while the computer may sleep", async () => {
    setup({ keepAwakeWhileAgentsWork: false });
    await using _screen = await render(<KeepAwakeSetting />);
    await expect.element(screenSwitch).toHaveAttribute("aria-disabled", "true");
  });

  it("writes the screen choice while the computer is kept awake", async () => {
    setup();
    await using _screen = await render(<KeepAwakeSetting />);
    (screenSwitch.element() as HTMLElement).focus();
    await userEvent.keyboard(" ");
    expect(state.update).toHaveBeenCalledExactlyOnceWith({ keepDisplayAwake: true });
  });

  it("an older server still takes off and while working, without the new keys", async () => {
    setup({}, false);
    await using _screen = await render(<KeepAwakeSetting />);
    await expect.element(choice("Always")).toBeDisabled();
    await expect.element(page.getByText(/Update ntpo on the selected servers/)).toBeVisible();
    await userEvent.click(choice("Off"));
    expect(state.update).toHaveBeenCalledExactlyOnceWith({ keepAwakeWhileAgentsWork: false });
  });
});
