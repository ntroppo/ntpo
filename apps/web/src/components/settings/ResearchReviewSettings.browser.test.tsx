import "~/index.css";
import { EnvironmentId } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { ALL_ALLOWED, createFakeResearch, ok } from "~/research/fixtures.testkit";
import { researchLocaleScope } from "~/research/harness.testkit";

const state = vi.hoisted(() => ({
  update: vi.fn(),
  settings: {
    researchReviewModelSelection: null as { instanceId: string; model: string } | null,
    researchReviewStart: "manual",
    researchReviewHidesConclusion: true,
  },
}));

vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useSettingsScope: (() => ({
    environment: { environmentId: EnvironmentId.make("env-1") },
    targets: [],
  })) as never,
}));
vi.mock(import("./useScopedSettings"), async (original) => ({
  ...(await original()),
  useScopedSettings: ((select?: (settings: typeof state.settings) => unknown) =>
    select ? select(state.settings) : state.settings) as never,
  useScopedSettingsMixed: () => false,
  useScopedSettingsWriteAllowed: () => true,
  useUpdateScopedSettings: () => state.update,
}));
vi.mock(import("./settingsLayout"), async (original) => ({
  ...(await original()),
  SettingsRow: ({ title, description, control, resetAction }) => (
    <div>
      <span>{title}</span>
      <p>{description}</p>
      {resetAction}
      {control}
    </div>
  ),
}));
vi.mock(import("~/research/context"), async (original) => {
  const context = await original();
  return {
    ...context,
    ResearchEnvironmentProvider: ({ children }) => (
      <context.ResearchProvider
        calls={
          createFakeResearch({
            masterModels: () =>
              ok([
                { instanceId: "claude", model: "opus-x", label: "Claude", destination: "claude" },
                { instanceId: "codex", model: "gpt-x", label: "Codex", destination: "codex" },
              ] as never),
          }).calls
        }
        permissions={ALL_ALLOWED}
      >
        {children}
      </context.ResearchProvider>
    ),
  };
});

import { ResearchReviewSettings } from "./ResearchReviewSettings";

function setup(selection: { instanceId: string; model: string } | null = null) {
  state.update.mockReset();
  state.settings = { ...state.settings, researchReviewModelSelection: selection };
}

it("saves the chosen review model and when reviews start", async () => {
  setup();
  using _locale = researchLocaleScope("en");
  await using _screen = await render(<ResearchReviewSettings />);
  const model = page.getByRole("combobox", { name: "Review model" });
  await expect.element(model).toHaveTextContent("opus-x");
  await model.click();
  await page.getByRole("option", { name: "gpt-x" }).click();
  expect(state.update).toHaveBeenLastCalledWith({
    researchReviewModelSelection: { instanceId: "codex", model: "gpt-x" },
  });

  await page.getByRole("combobox", { name: "Start experiment reviews" }).click();
  await page.getByRole("option", { name: /^Choose for each study/ }).click();
  expect(state.update).toHaveBeenLastCalledWith({ researchReviewStart: "per_study" });
});

it("says when the saved review model can no longer be used", async () => {
  setup({ instanceId: "codex", model: "gone" });
  using _locale = researchLocaleScope("en");
  await using _screen = await render(<ResearchReviewSettings />);
  await expect.element(page.getByText("Not available now")).toBeVisible();
  await expect
    .element(page.getByRole("combobox", { name: "Review model" }))
    .toHaveTextContent("gone");
});
