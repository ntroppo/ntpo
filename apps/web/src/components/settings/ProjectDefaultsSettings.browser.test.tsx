import { DEFAULT_SERVER_SETTINGS, EnvironmentId, type ModelSelection } from "@ntpo/contracts";
import { DEFAULT_CLIENT_SETTINGS, DEFAULT_UNIFIED_SETTINGS } from "@ntpo/contracts/settings";
import type { ReactNode } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { provider } from "../../modelSelection.testkit";

const state = vi.hoisted(() => ({ targets: [] as unknown[], update: vi.fn() }));
vi.mock("./SettingsScopeContext", () => ({
  useSettingsScope: () => ({
    scope: { kind: "all", environmentIds: ["spark", "laptop"] },
    targets: state.targets,
    target: state.targets[0],
    connectedEnvironments: state.targets,
  }),
}));
vi.mock("./useScopedSettings", () => ({
  useScopedSettings: () => (state.targets[0] as { settings: unknown }).settings,
  useScopedSettingsMixed: () => false,
  useScopedSettingSource: () => "environment",
  useUpdateScopedSettings: () => state.update,
}));
vi.mock("../../hooks/useSettings", () => ({
  mergeEnvironmentSettings: (settings: object) => ({ ...DEFAULT_UNIFIED_SETTINGS, ...settings }),
  useClientSettings: () => DEFAULT_CLIENT_SETTINGS,
}));
vi.mock("../../state/environments", () => ({
  useEnvironments: () => ({
    environments: ["spark", "laptop"].map((environmentId) => ({
      environmentId,
      label: environmentId,
      serverConfig: {},
    })),
  }),
  useEnvironmentProviders: () =>
    new Map(
      ["spark", "laptop"].map((environmentId) => [
        environmentId,
        [provider({ instanceId: "codex", models: ["gpt-6-astra", "gpt-6-luna"] })],
      ]),
    ),
}));
vi.mock("../chat/ProviderModelPicker", () => ({
  ProviderModelPicker: (props: {
    model: string;
    onInstanceModelChange: (instanceId: string, model: string) => void;
  }) => (
    <button type="button" onClick={() => props.onInstanceModelChange("codex", "gpt-6-astra")}>
      Model: {props.model}
    </button>
  ),
}));
vi.mock("../chat/TraitsPicker", async (original) => ({
  ...(await original<typeof import("../chat/TraitsPicker")>()),
  TraitsPicker: () => <span>Effort</span>,
}));
vi.mock("./StandingInstructionsSettings", () => ({ StandingInstructionsSettings: () => null }));
vi.mock("./settingsLayout", () => ({
  SETTINGS_PICKER_TRIGGER_CLASSNAME: "",
  SettingResetButton: () => null,
  SettingsSection: ({ children }: { children: ReactNode }) => <section>{children}</section>,
  SettingsRow: ({ control, status }: { control?: ReactNode; status?: ReactNode }) => (
    <div>
      {status}
      {control}
    </div>
  ),
}));

import { ProjectDefaultsSettings } from "./ProjectDefaultsSettings";

const luna = { instanceId: "codex", model: "gpt-6-luna" } as ModelSelection;
const astra = { instanceId: "codex", model: "gpt-6-astra" } as ModelSelection;

function setup(spark: ModelSelection, laptop: ModelSelection) {
  state.update.mockReset();
  state.targets = Object.entries({ spark, laptop }).map(([id, defaultModelSelection]) => ({
    environmentId: EnvironmentId.make(id),
    label: id,
    projectId: null,
    settings: { ...DEFAULT_SERVER_SETTINGS, defaultModelSelection },
  }));
}

it("shows and changes this computer's model while others differ, without a notice", async () => {
  setup(luna, astra);
  await using _screen = await render(<ProjectDefaultsSettings category="general" />);
  await expect.element(page.getByText("Effort")).toBeVisible();
  await page.getByRole("button", { name: "Model: gpt-6-luna" }).click();
  expect(state.update).toHaveBeenLastCalledWith(
    { defaultModelSelection: expect.objectContaining(astra) },
    { environmentId: "spark" },
  );
  expect(page.getByText(/other computers|mixed/i).elements()).toHaveLength(0);
});
