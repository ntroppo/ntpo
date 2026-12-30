import "~/index.css";
import { BUILTIN_PERMISSION_PROFILES } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  update: vi.fn(),
  policy: { enabled: false, defaultProfile: "owner" },
}));

vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useSettingsScope: (() => ({ environment: null, targets: [] })) as never,
}));
vi.mock(import("./useScopedSettings"), async (original) => ({
  ...(await original()),
  useScopedSettings: ((select: (settings: object) => unknown) =>
    select({ ntpoclaw: { ...state.policy, profiles: BUILTIN_PERMISSION_PROFILES } })) as never,
  useScopedSettingsMixed: () => false,
  useScopedSettingsWriteAllowed: () => true,
  useUpdateScopedSettings: () => state.update,
}));
vi.mock(import("./settingsLayout"), async (original) => ({
  ...(await original()),
  SettingsRow: ({ control }) => <div>{control}</div>,
}));

import { AgentAuthoritySetting } from "./AgentAuthoritySetting";

const picker = () => page.getByRole("combobox", { name: "What agents may do on their own" });

function setup(policy: { enabled: boolean; defaultProfile: string }) {
  state.update.mockReset();
  state.policy = policy;
}

it("limits agents to the chosen profile and lifts every limit again", async () => {
  setup({ enabled: false, defaultProfile: "owner" });
  await using screen = await render(<AgentAuthoritySetting />);
  await expect.element(picker()).toHaveTextContent("All permissions");
  await picker().click();
  await page.getByRole("option", { name: /^This computer only/ }).click();
  expect(state.update).toHaveBeenLastCalledWith({
    ntpoclaw: { enabled: true, defaultProfile: "worker" },
  });

  state.policy = { enabled: true, defaultProfile: "worker" };
  await screen.rerender(<AgentAuthoritySetting />);
  await expect.element(picker()).toHaveTextContent("This computer only");
  await picker().click();
  await page.getByRole("option", { name: /^All permissions/ }).click();
  expect(state.update).toHaveBeenLastCalledWith({ ntpoclaw: { enabled: false } });
});

it("names a profile it does not offer instead of claiming all permissions", async () => {
  setup({ enabled: true, defaultProfile: "merge-manager" });
  await using _screen = await render(<AgentAuthoritySetting />);
  await expect.element(picker()).toHaveTextContent("Merge manager");
});
