import { render } from "../../../test/render";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

const state = vi.hoisted(() => ({
  update: vi.fn(),
  value: 8 as number | null,
  platforms: ["darwin"] as string[],
}));

vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useOptionalSettingsScope: (() => ({
    connectedEnvironments: state.platforms.map((os) => ({
      serverConfig: { environment: { platform: { os } } },
    })),
  })) as never,
}));
vi.mock(import("./useScopedSettings"), async (original) => ({
  ...(await original()),
  useScopedSettings: ((select: (settings: { agentMemoryLimitGiB: number | null }) => unknown) =>
    select({ agentMemoryLimitGiB: state.value })) as never,
  useScopedSettingsWriteAllowed: () => true,
  useUpdateScopedSettings: () => state.update,
}));
vi.mock(import("./ScopedSwitch"), () => ({
  ScopedSwitch: (({
    checked,
    onCheckedChange,
  }: {
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
  }) => <button onClick={() => onCheckedChange(!checked)}>Automatic</button>) as never,
}));
vi.mock(import("./settingsLayout"), async (original) => ({
  ...(await original()),
  SettingsRow: ({ description, control }) => (
    <div>
      <p>{description}</p>
      {control}
    </div>
  ),
  SettingResetButton: () => <></>,
}));

import { AgentMemoryLimitSetting, resolveAgentMemoryPlatformMode } from "./AgentMemoryLimitSetting";

describe("resolveAgentMemoryPlatformMode", () => {
  it("classifies single and mixed OS scopes accurately", () => {
    expect(resolveAgentMemoryPlatformMode(["darwin"])).toBe("macos");
    expect(resolveAgentMemoryPlatformMode(["linux"])).toBe("automatic");
    expect(resolveAgentMemoryPlatformMode(["win32"])).toBe("windows");
    expect(resolveAgentMemoryPlatformMode(["linux", "win32"])).toBe("automatic_except_windows");
    expect(resolveAgentMemoryPlatformMode(["darwin", "win32"])).toBe("mixed_with_macos");
    expect(resolveAgentMemoryPlatformMode([])).toBe("macos");
  });
});

describe("agent memory limit", () => {
  it("saves the typed limit once on blur, never the partial value", async () => {
    state.platforms = ["darwin"];
    state.update.mockReset();
    state.value = 8;
    await using _screen = await render(<AgentMemoryLimitSetting />);
    const input = page.getByRole("spinbutton", { name: "Agent memory limit in GiB" });
    await userEvent.clear(input);
    await userEvent.type(input, "16");
    expect(state.update).not.toHaveBeenCalled();
    await userEvent.tab();
    expect(state.update).toHaveBeenCalledExactlyOnceWith(
      { agentMemoryLimitGiB: 16 },
      { onFailed: expect.any(Function) },
    );
  });

  it("restores the saved limit when an update is rejected", async () => {
    state.platforms = ["darwin"];
    state.value = 8;
    state.update.mockReset().mockImplementation((_patch, options) => options?.onFailed?.());
    await using _screen = await render(<AgentMemoryLimitSetting />);
    const input = page.getByRole("spinbutton", { name: "Agent memory limit in GiB" });
    await userEvent.clear(input);
    await userEvent.type(input, "16");
    await userEvent.tab();
    await expect.element(input).toHaveValue(8);
  });

  it("shows Auto until automatic is switched off", async () => {
    state.platforms = ["darwin"];
    state.value = null;
    state.update.mockReset();
    await using screen = await render(<AgentMemoryLimitSetting />);
    const input = page.getByRole("spinbutton", { name: "Agent memory limit in GiB" });
    await expect.element(input).toHaveValue(null);
    await expect.element(input).toHaveAttribute("placeholder", "Auto");
    await expect.element(input).toBeDisabled();
    await userEvent.click(page.getByRole("button", { name: "Automatic" }));
    expect(state.update).toHaveBeenCalledExactlyOnceWith({ agentMemoryLimitGiB: 16 });
    state.value = 16;
    await screen.rerender(<AgentMemoryLimitSetting />);
    await expect.element(input).toHaveValue(16);
    await expect.element(input).toBeEnabled();
  });

  it("hides the numeric control on Windows and explains lack of support", async () => {
    state.platforms = ["win32"];
    await using screen = await render(<AgentMemoryLimitSetting />);
    expect(
      screen.getByRole("spinbutton", { name: "Agent memory limit in GiB" }).query(),
    ).toBeNull();
    await expect.element(screen.getByText("Not supported", { exact: true })).toBeVisible();
  });

  it("hides the numeric control where the limit is automatic, without naming another system", async () => {
    state.platforms = ["linux"];
    await using screen = await render(<AgentMemoryLimitSetting />);
    expect(
      screen.getByRole("spinbutton", { name: "Agent memory limit in GiB" }).query(),
    ).toBeNull();
    await expect.element(screen.getByText("Automatic", { exact: true })).toBeVisible();
    expect(screen.container.textContent).not.toMatch(/Linux|systemd/u);
  });

  it("keeps the control editable with a macOS badge in mixed scopes", async () => {
    state.platforms = ["darwin", "win32"];
    state.value = 16;
    await using screen = await render(<AgentMemoryLimitSetting />);
    await expect.element(screen.getByText("macOS only")).toBeVisible();
    await expect
      .element(page.getByRole("spinbutton", { name: "Agent memory limit in GiB" }))
      .toBeVisible();
  });
});
