import { DEFAULT_CLIENT_SETTINGS } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { __setClientSettingsForTests } from "../../hooks/useSettings";
import { I18nProvider } from "../../i18n/I18nProvider";
import { startI18n, whenLocaleReady } from "../../i18n/runtime";
import { SidebarProvider } from "../ui/sidebar";
import { SettingsSidebarNav } from "./SettingsSidebarNav";

vi.mock("./useAvailableSettingsSearchItems", () => ({ useAvailableSettingsSearchItems: () => [] }));
vi.mock("../sidebar/SidebarChrome", () => ({ SidebarUtilityMenu: () => null }));

it.each([
  ["en", "General"],
  ["ko", "일반"],
])(
  "selects only the General section on the licenses page with language %s",
  async (language, label) => {
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, language });
    startI18n();
    await whenLocaleReady();
    await using _screen = await render(
      <I18nProvider>
        <SidebarProvider defaultOpen>
          <SettingsSidebarNav pathname="/settings/open-source-licenses" />
        </SidebarProvider>
      </I18nProvider>,
      { router: "/settings/open-source-licenses" },
    );

    await expect
      .element(page.getByRole("button", { name: label, exact: true }))
      .toHaveAttribute("aria-current", "page");
    const current = Array.from(document.querySelectorAll('[aria-current="page"]'));
    expect(current.map((element) => element.getAttribute("data-settings-section"))).toEqual([
      "/settings/general",
    ]);
  },
);
