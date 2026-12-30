import { msg } from "gt-react";
import type { SettingsSearchItem } from "./settingsSearch";

export const AGENT_SETTINGS_SEARCH_ITEMS = [
  {
    id: "mcp-servers",
    title: msg("Connect external tools (MCP)"),
    to: "/settings/integrations",
    scope: "environment-defaults",
    searchTerms: ["global mcp servers tools command stdio http headers environment"],
  },
  {
    id: "ntpo-skills",
    title: msg("Skills every agent can use"),
    to: "/settings/skills",
    scope: "environment-defaults",
    searchTerms: [
      "global ntpo skills folder SKILL.md github open source add install update delete remove disable 스킬 오픈소스 설치",
    ],
  },
  {
    id: "agent-workspace-access",
    title: msg("Files of other threads"),
    to: "/settings/integrations",
    scope: "project-defaults",
    searchTerms: [
      "agent workspace access mcp files filesystem read write off project policy workspace",
    ],
  },
  {
    id: "agent-terminal-access",
    title: msg("ntpo terminal"),
    to: "/settings/integrations",
    scope: "project-defaults",
    searchTerms: [
      "agent terminal access mcp shell terminal pty read operate off project policy sandbox",
    ],
  },
  {
    id: "agent-tool-listing",
    title: msg("Tool list"),
    to: "/settings/integrations",
    scope: "environment-defaults",
    searchTerms: [
      "ntpo tools agents see agent tool listing core all full mcp tools list describe call prompt context size",
    ],
  },
  {
    id: "ntpo-discipline-skill",
    title: msg("Development discipline"),
    to: "/settings/skills",
    scope: "project-defaults",
    searchTerms: ["ntpo discipline skill built in code changes guidance inherit on off"],
  },
  {
    id: "ntpo-docs-skill",
    title: msg("ntpo guide"),
    to: "/settings/skills",
    scope: "project-defaults",
    searchTerms: [
      "ntpo docs skill built in user guides documentation answer questions inherit on off",
    ],
  },
] as const satisfies ReadonlyArray<SettingsSearchItem>;
