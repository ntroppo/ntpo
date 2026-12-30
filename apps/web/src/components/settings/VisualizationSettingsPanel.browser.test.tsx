import "~/index.css";
import type { ChatVisualizationMode } from "@ntpo/contracts/settings";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { researchLocaleScope } from "~/research/harness.testkit";

const state = vi.hoisted(() => ({
  update: vi.fn(),
  mixed: false,
  settings: { chatVisualizationMode: "smart" },
}));

vi.mock(import("../../hooks/useSettings"), async (original) => ({
  ...(await original()),
  usePrimarySettingsAvailable: () => true,
}));
vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => true,
}));
vi.mock(import("./useScopedSettings"), async (original) => ({
  ...(await original()),
  useScopedSettings: ((select: (settings: typeof state.settings) => unknown) =>
    select(state.settings)) as never,
  useScopedSettingsMixed: () => state.mixed,
  useUpdateScopedSettings: () => state.update,
}));

import { VisualizationSettingsPanel } from "./VisualizationSettingsPanel";

function setup(mode: ChatVisualizationMode, mixed = false) {
  state.update.mockReset();
  state.mixed = mixed;
  state.settings = { chatVisualizationMode: mode };
}

it("saves the chosen style from a click or the arrow keys", async () => {
  setup("smart");
  using _locale = researchLocaleScope("en");
  await using _screen = await render(<VisualizationSettingsPanel />);
  await expect.element(page.getByRole("radio", { name: "When useful" })).toBeChecked();
  await page.getByRole("radio", { name: "Report style" }).click();
  expect(state.update).toHaveBeenLastCalledWith({ chatVisualizationMode: "report" });
  await page.getByRole("radio", { name: "When useful" }).click();
  await userEvent.keyboard("{ArrowLeft}");
  expect(state.update).toHaveBeenLastCalledWith({ chatVisualizationMode: "off" });
});

it("selects no style when the chosen environments differ", async () => {
  setup("smart", true);
  using _locale = researchLocaleScope("en");
  await using _screen = await render(<VisualizationSettingsPanel />);
  await expect.element(page.getByText("Mixed", { exact: true })).toBeVisible();
  for (const radio of page.getByRole("radio").elements())
    expect(radio.getAttribute("aria-checked")).toBe("false");
});
