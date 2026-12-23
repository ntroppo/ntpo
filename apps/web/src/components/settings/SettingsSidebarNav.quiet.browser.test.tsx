import { DEFAULT_CLIENT_SETTINGS } from "@ntpo/contracts/settings";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import { __setClientSettingsForTests } from "../../hooks/useSettings";
import { Sidebar, SidebarProvider } from "../ui/sidebar";
import { SETTINGS_SEARCH_ITEMS } from "./settingsSearch";
import { SettingsSidebarNav } from "./SettingsSidebarNav";

vi.mock("./useAvailableSettingsSearchItems", () => ({
  useAvailableSettingsSearchItems: () => SETTINGS_SEARCH_ITEMS,
}));
vi.mock("../sidebar/SidebarChrome", () => ({ SidebarUtilityMenu: () => null }));

const setup = (shown: string[]) =>
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    destinationRail: { order: [], hidden: [], shown },
  });

const renderNav = (pathname: string) =>
  render(
    <SidebarProvider>
      <Sidebar side="left" collapsible="offcanvas">
        <SettingsSidebarNav pathname={pathname} placement="app-sidebar" />
      </Sidebar>
    </SidebarProvider>,
    { router: pathname },
  );

const section = (to: string) =>
  document.querySelector<HTMLElement>(`[data-settings-section="${to}"]`);

it("keeps sidebar-hidden places out of the flat settings menu while showing standard pages", async () => {
  using _settings = setup([]);
  await using _screen = await renderNav("/settings/general");
  await vi.waitFor(() => expect(section("/settings/general")).not.toBeNull());
  expect(section("/settings/ntpo-bot")).toBeNull();
  expect(section("/settings/decision-inbox")).toBeNull();
  for (const path of ["beta", "storage", "scheduled-tasks"]) {
    expect(section(`/settings/${path}`)).not.toBeNull();
  }
});

it("lists decision inbox once the sidebar shows it", async () => {
  using _settings = setup(["decisions"]);
  await using _screen = await renderNav("/settings/integrations");
  await vi.waitFor(() => expect(section("/settings/decision-inbox")).not.toBeNull());
  expect(section("/settings/integrations")?.getAttribute("aria-current")).toBe("page");
});

it("opens the advanced pages together and selects only the current page", async () => {
  using _settings = setup([]);
  await using _screen = await renderNav("/settings/storage");
  await vi.waitFor(() =>
    expect(section("/settings/storage")?.getAttribute("aria-current")).toBe("page"),
  );
  expect(section("/settings/source-control")).not.toBeNull();
  expect(section("/settings/beta")).not.toBeNull();
  expect(section("/settings/advanced")).toBeNull();
});
