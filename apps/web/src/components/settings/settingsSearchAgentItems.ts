import { msg } from "gt-react";
import type { SettingsSearchItem } from "./settingsSearch";

export const AGENT_SETTINGS_SEARCH_ITEMS = [
  {
    id: "mcp-servers",
    title: msg("MCP servers"),
    to: "/settings/integrations",
    scope: "environment-defaults",
    searchTerms: ["global mcp servers tools command stdio http headers environment"],
  },
  {
    id: "ntpo-skills",
    title: msg("ntpo skills"),
    to: "/settings/integrations",
    scope: "environment-defaults",
    searchTerms: ["global skills ntpo skill folder SKILL.md rescan remove disable"],
  },
  {
    id: "agent-workspace-access",
    title: msg("Agent workspace access"),
    to: "/settings/integrations",
    scope: "project-defaults",
    searchTerms: ["mcp files filesystem read write off project policy workspace"],
  },
  {
    id: "agent-terminal-access",
    title: msg("Agent terminal access"),
    to: "/settings/integrations",
    scope: "project-defaults",
    searchTerms: ["mcp shell terminal pty read operate off project policy sandbox"],
  },
  {
    id: "agent-tool-listing",
    title: msg("ntpo tools agents see"),
    to: "/settings/integrations",
    scope: "environment-defaults",
    searchTerms: [
      "agent tool listing core all full mcp tools list describe call prompt context size",
    ],
  },
  {
    id: "ntpo-discipline-skill",
    title: msg("Development discipline"),
    to: "/settings/integrations",
    scope: "project-defaults",
    searchTerms: ["ntpo discipline skill built in code changes guidance inherit on off"],
  },
  {
    id: "ntpo-docs-skill",
    title: msg("ntpo Docs"),
    to: "/settings/integrations",
    scope: "project-defaults",
    searchTerms: [
      "ntpo docs skill built in user guides documentation answer questions inherit on off",
    ],
  },
] as const satisfies ReadonlyArray<SettingsSearchItem>;
