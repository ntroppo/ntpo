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

export interface SettingsPageLink {
  readonly label: string;
  readonly to: SettingsPath;
  readonly hash?: string;
}

export interface SettingsPageLead {
  readonly text: string;
  readonly related?: ReadonlyArray<SettingsPageLink>;
}

export const SETTINGS_PAGE_LEADS: Readonly<Partial<Record<SettingsPath, SettingsPageLead>>> = {
  "/settings/models": {
    text: msg("Choose the model, permissions and instructions for new threads."),
    related: [{ label: msg("Providers"), to: "/settings/providers" }],
  },
  "/settings/workspace": {
    text: msg("Choose where projects open and how new worktrees start."),
    related: [{ label: msg("Archived Threads"), to: "/settings/archived" }],
  },
  "/settings/advanced": {
    text: msg("Manage Git, storage, diagnostics and legacy features."),
    related: [
      { label: msg("Source control"), to: "/settings/source-control" },
      { label: msg("Storage"), to: "/settings/storage" },
    ],
  },
  "/settings/general": {
    text: msg("Language, notifications, confirmations and app updates."),
  },
  "/settings/appearance": { text: msg("Theme, fonts, and layout of this app on this device.") },
  "/settings/keybindings": { text: msg("Keyboard shortcuts for this app.") },
  "/settings/snap-shot": { text: msg("Capture part of your screen and attach it to a thread.") },
  "/settings/providers": {
    text: msg("The coding agents ntpo runs, with their accounts and models."),
    related: [{ label: msg("Hub"), to: "/settings/hub" }],
  },
  "/settings/memory": { text: msg("What agents remember across threads, and who can read it.") },
  "/settings/integrations": {
    text: msg("Choose the external tools and ntpo tools agents can use."),
  },
  "/settings/skills": {
    text: msg("Instructions agents follow for one kind of work, such as summarizing papers."),
  },
  "/settings/source-control": {
    text: msg(
      "Git, pull requests, GitHub accounts, and the text agents write for commits and reviews.",
    ),
  },
  "/settings/projects": { text: msg("Settings for the selected project.") },
  "/settings/storage": {
    text: msg("Where worktrees live, when they are cleaned up, and artifacts and logs."),
  },
  "/settings/archived": { text: msg("Threads you archived. Restore or delete them here.") },
  "/settings/ntpo-bot": {
    text: msg(
      "ntpo bot answers your messages and starts work for you. Runs on picks the environment it lives on, which can differ from the hub.",
    ),
  },
  "/settings/decision-inbox": {
    text: msg("Questions agents left for you, each with a recommendation and a deadline."),
  },
  "/settings/scheduled-tasks": { text: msg("Prompts that run on a schedule.") },
  "/settings/hub": {
    text: msg(
      "The hub is the ntpo server your phone pairs with. It checks your other devices and holds cloud runs. Make only one environment the hub.",
    ),
    related: [
      { label: msg("Connect your phone"), to: "/settings/connections", hash: "hub-device" },
    ],
  },
  "/settings/connections": {
    text: msg(
      "How this app reaches your environments, and how phones, browsers, and agents reach this one.",
    ),
    related: [{ label: msg("Hub"), to: "/settings/hub" }],
  },
};
