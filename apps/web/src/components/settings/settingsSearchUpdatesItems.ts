import { msg } from "gt-react";
import type { SettingsSearchItem } from "./settingsSearch";
export const UPDATES_SETTINGS_SEARCH_ITEMS = [
  {
    id: "provider-update-checks",
    title: msg("Provider update checks"),
    to: "/settings/models",
    searchTerms: ["installed cli versions newer available codex claude cursor grok opencode"],
    scope: "environment-defaults",
  },
  {
    id: "continue-threads-after-server-update",
    title: msg("Continue threads after restarts"),
    to: "/settings/general",
    scope: "project-defaults",
    searchTerms: [
      "resume running active interrupted work restart reboot machine crash desktop update automatically",
    ],
  },
  {
    id: "keep-awake-while-agents-work",
    title: msg("Keep awake while agents work"),
    to: "/settings/general",
    scope: "environment-defaults",
    searchTerms: ["stay awake sleep idle power caffeinate active runs"],
  },
  {
    id: "background-activity",
    title: msg("Background activity"),
    to: "/settings/general",
    scope: "environment-defaults",
    searchTerms: [
      "balanced performance battery saver advanced git fetch provider health refresh host power monitor idle policy",
    ],
  },
  {
    id: "agent-memory-limit",
    title: msg("Agent memory limit"),
    to: "/settings/models",
    scope: "environment-defaults",
    searchTerms: ["macos memory ram oom process kill automatic gib"],
  },
] as const satisfies ReadonlyArray<SettingsSearchItem>;
