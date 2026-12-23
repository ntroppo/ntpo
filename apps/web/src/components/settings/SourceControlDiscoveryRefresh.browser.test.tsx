import { DEFAULT_UNIFIED_SETTINGS } from "@ntpo/contracts/settings";
import { Option } from "effect";
import type { ReactNode } from "react";
import { expect, it, vi } from "vite-plus/test";
import { act, fakeTimers, render } from "../../../test/render";

const state = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("@effect/atom-react", async (original) => ({
  ...(await original<typeof import("@effect/atom-react")>()),
  useAtomValue: () => true,
}));
vi.mock("./SettingsScopeContext", () => ({
  useSettingsScope: () => ({
    scope: { environmentIds: ["env"] },
    environment: { environmentId: "env", label: "Test", connection: { phase: "connected" } },
    connectedEnvironments: [],
  }),
}));
vi.mock("../../state/query", () => ({
  useEnvironmentQuery: () => ({
    data: {
      versionControlSystems: [
        {
          kind: "git",
          label: "Git",
          status: "available",
          implemented: true,
          version: Option.none(),
        },
        {
          kind: "jj",
          label: "Jujutsu",
          status: "available",
          implemented: false,
          version: Option.none(),
        },
      ],
      sourceControlProviders: [],
    },
    isPending: false,
    error: null,
    refresh: state.refresh,
  }),
}));
vi.mock("../../state/sourceControl", () => ({
  sourceControlEnvironment: { discovery: () => ({}) },
}));
vi.mock("../../state/server", () => ({
  serverEnvironment: { updateSettings: { permissionAtom: () => null } },
}));
vi.mock("../../state/use-atom-command", () => ({ useAtomCommand: () => vi.fn() }));
vi.mock("./ProjectDefaultsSettings", () => ({ ProjectDefaultsSettings: () => null }));
vi.mock("./SourceControlWritingSettings", () => ({
  SourceControlWritingSettingsSection: () => null,
}));
vi.mock("./SourceControlHostSettings", () => ({ SourceControlHostSettings: () => null }));
vi.mock("./SourceControlAccountSettings", () => ({ SourceControlAccountSettings: () => null }));
vi.mock("./SourceControlTokenSettings", () => ({ SourceControlTokenSettings: () => null }));
vi.mock("./useScopedSettings", () => ({
  useScopedSettings: () => DEFAULT_UNIFIED_SETTINGS,
  useUpdateScopedSettings: () => vi.fn(),
}));
vi.mock("./settingsLayout", () => ({
  SettingsPageContainer: ({ children }: { children: ReactNode }) => <main>{children}</main>,
  SettingsSection: ({ children }: { children: ReactNode }) => <section>{children}</section>,
  SettingsSearchTarget: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  PolicyTooltip: () => null,
  SettingResetButton: () => null,
  useSettingsSearchTargetId: () => undefined,
}));

import { SourceControlSettingsPanel } from "./SourceControlSettings";

it("refreshes discovery on return without a periodic CLI scan", async () => {
  state.refresh.mockReset();
  using _timers = fakeTimers({ now: 1_000_000 });
  // The settings panel does not navigate in this test.
  await using _screen = await render(<SourceControlSettingsPanel />, { router: false });
  await act(() => vi.advanceTimersByTime(10_000));
  await act(() => window.dispatchEvent(new Event("focus")));
  expect(state.refresh).toHaveBeenCalledTimes(1);
  await act(() => vi.advanceTimersByTime(5 * 60_000));
  expect(state.refresh).toHaveBeenCalledTimes(1);
});

it("keeps Git settings visible and omits the Jujutsu placeholder even on hosts with jj installed", async () => {
  await using screen = await render(<SourceControlSettingsPanel />, { router: false });
  await expect.element(screen.getByText("Git", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("Jujutsu", { exact: true })).not.toBeInTheDocument();
});
