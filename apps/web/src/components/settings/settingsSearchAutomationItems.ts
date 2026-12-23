import { msg } from "gt-react";
import type { SettingsSearchItem } from "./settingsSearch";

export const AUTOMATION_SETTINGS_SEARCH_ITEMS = [
  {
    id: "scheduled-tasks",
    title: msg("Scheduled tasks"),
    to: "/settings/scheduled-tasks",
  },
  {
    id: "ntpo-bot-home",
    title: msg("Runs on"),
    to: "/settings/ntpo-bot",
    targetId: "ntpo-bot",
    searchTerms: ["ntpo bot home computer environment cluster"],
  },
] as const satisfies readonly SettingsSearchItem[];
