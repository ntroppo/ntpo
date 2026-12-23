import { RegistryProvider } from "@effect/atom-react";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { AppearanceSettingsPanel } from "./AppearanceSettingsPanel";
import "../../index.css";

vi.mock("./SettingsScopeContext", () => ({
  useOptionalSettingsScope: () => null,
  useSettingsScope: () => ({
    target: null,
    targets: [],
    environments: [],
    scope: { kind: "all", label: "All environments", members: [], environmentIds: [] },
  }),
}));

vi.mock("../../state/use-atom-command", () => ({
  useAtomCommand: () => vi.fn(),
}));

vi.mock("../../hooks/useTheme", () => ({
  useTheme: () => ({
    appearanceMode: "system",
    refreshTheme: vi.fn(),
    resolvedTheme: "light",
    setAppearanceMode: vi.fn(),
    setTheme: vi.fn(),
    setThemeHalf: vi.fn(),
    theme: "system",
    themeHalves: null,
  }),
}));

vi.mock("../../hooks/useCustomThemes", () => ({ useCustomThemes: () => [] }));
vi.mock("./ThemeSettings", () => ({ ThemeLibrary: () => null }));
vi.mock("./TypographySettings", () => ({ TypographySection: () => null }));
vi.mock("./settingsLayout", () => ({
  SettingsPageContainer: ({ children }: { children: import("react").ReactNode }) => <>{children}</>,
  SettingsSection: ({ children }: { children: import("react").ReactNode }) => <>{children}</>,
  SettingsRow: ({
    title,
    description,
    control,
    resetAction,
  }: {
    title: string;
    description?: string;
    control: import("react").ReactNode;
    resetAction?: import("react").ReactNode;
  }) => (
    <div>
      <h3>{title}</h3>
      <p>{description}</p>
      {control}
      {resetAction}
    </div>
  ),
  SettingResetButton: ({ label, onClick }: { label: string; onClick: () => void }) => (
    <button type="button" aria-label={`Reset ${label}`} onClick={onClick} />
  ),
}));

it("renders core appearance controls and omits retired glass, backdrop and motion controls", async () => {
  await using screen = await render(
    <RegistryProvider>
      <AppearanceSettingsPanel />
    </RegistryProvider>,
  );

  await expect.element(screen.getByRole("heading", { name: "Contrast" })).toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "Diff colors" })).toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "Chat width" })).toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "Render math" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "Style" }).query()).toBeNull();
  expect(screen.getByRole("heading", { name: "Background" }).query()).toBeNull();
  expect(screen.getByRole("heading", { name: "Glass opacity" }).query()).toBeNull();
  expect(screen.getByRole("heading", { name: "Panel animations" }).query()).toBeNull();
});
