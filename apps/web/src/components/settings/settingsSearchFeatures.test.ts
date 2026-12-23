import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";
import { expect, it } from "vite-plus/test";

import { SETTINGS_SEARCH_ITEMS } from "./settingsSearch";
import { isSettingsSearchItemEnabled } from "./settingsSearchFeatures";

it("regression: the desktop update installation row stays searchable without release updates", () => {
  expect(isNtpoFeatureEnabled("releaseUpdates")).toBe(false);
  const item = SETTINGS_SEARCH_ITEMS.find(({ id }) => id === "update-install-policy");
  expect(item).toMatchObject({ desktopOnly: true });
  expect(item && isSettingsSearchItemEnabled(item)).toBe(true);
});
