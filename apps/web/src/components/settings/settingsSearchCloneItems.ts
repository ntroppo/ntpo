import { msg } from "gt-react";
import type { SettingsSearchItem } from "./settingsSearch";

export const CLONE_SETTINGS_SEARCH_ITEMS = [
  {
    id: "add-project-starts-in",
    title: msg("Add project starts in"),
    to: "/settings/workspace",
    scope: "environment-defaults",
    searchTerms: ["base directory folder browser path home"],
  },
] as const satisfies ReadonlyArray<SettingsSearchItem>;
