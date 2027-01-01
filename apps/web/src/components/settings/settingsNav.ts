import { msg } from "gt-react";

import type { SettingsPath } from "./settingsSearch";

export interface SettingsNavGroup {
  readonly label: string;
  readonly hideHeading?: boolean;
  readonly paths: ReadonlyArray<SettingsPath>;
}

export const SETTINGS_NAV_GROUPS: ReadonlyArray<SettingsNavGroup> = [
  { label: msg("General"), hideHeading: true, paths: ["/settings/general"] },
  {
    label: msg("Agents"),
    paths: [
      "/settings/models",
      "/settings/visualization",
      "/settings/skills",
      "/settings/providers",
      "/settings/memory",
      "/settings/scheduled-tasks",
      "/settings/ntpo-bot",
      "/settings/decision-inbox",
    ],
  },
  {
    label: msg("Connections"),
    paths: ["/settings/connections", "/settings/hub", "/settings/integrations"],
  },
  {
    label: msg("Workspace"),
    paths: [
      "/settings/workspace",
      "/settings/projects",
      "/settings/source-control",
      "/settings/archived",
    ],
  },
  {
    label: msg("App"),
    paths: [
      "/settings/appearance",
      "/settings/keybindings",
      "/settings/snap-shot",
      "/settings/storage",
      "/settings/advanced",
      "/settings/beta",
    ],
  },
];

/** These follow the sidebar: hidden there, hidden here too. */
export const SETTINGS_NAV_RAIL_ITEMS: Partial<Record<SettingsPath, "bot" | "decisions">> = {
  "/settings/ntpo-bot": "bot",
  "/settings/decision-inbox": "decisions",
};
