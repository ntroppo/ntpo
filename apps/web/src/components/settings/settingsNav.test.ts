import { describe, expect, it } from "vite-plus/test";

import { SETTINGS_NAV_GROUPS } from "./settingsNav";
import { SETTINGS_SECTION_LABELS, type SettingsPath } from "./settingsSearch";

const SIDEBAR_PAGES = (Object.keys(SETTINGS_SECTION_LABELS) as SettingsPath[]).filter(
  (path) => path !== "/settings/diagnostics",
);

describe("settings sidebar groups", () => {
  it("lists every settings page in exactly one group, so no page becomes unreachable", () => {
    const grouped = SETTINGS_NAV_GROUPS.flatMap((group) => group.paths);
    expect(grouped.toSorted()).toEqual(SIDEBAR_PAGES.toSorted());
  });
});
