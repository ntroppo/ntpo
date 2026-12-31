import { msg } from "gt-react";
import type { SettingsSearchItem } from "./settingsSearch";

export const HUB_SETTINGS_SEARCH_ITEMS = [
  {
    id: "hub-enabled",
    title: msg("This machine is the hub"),
    to: "/settings/hub",
    searchTerms: ["hub ntpoclaw home fleet parity remote link", "main machine phone pairs server"],
  },
  {
    id: "hub-cloud-holder",
    title: msg("Cloud runs"),
    to: "/settings/hub",
    searchTerms: ["cloud holder claude cloud cursor cloud hub"],
  },
  {
    id: "hub-cloud-auto-join",
    title: msg("Join new cloud machines"),
    to: "/settings/hub",
    searchTerms: ["cloud machine boat child bootstrap automatic join auto-join"],
  },
  {
    id: "hub-disposable-machines",
    title: msg("Attach disposable machines"),
    to: "/settings/hub",
    searchTerms: ["disposable machine cloud vm pen invite attach provisioner thread cap name rule"],
  },
  {
    id: "hub-relay-warning",
    title: msg("Relay traffic warning"),
    to: "/settings/hub",
    searchTerms: ["pen relay traffic bytes gigabytes warning threshold child link route"],
  },
  {
    id: "hub-devices",
    title: msg("Hub devices"),
    to: "/settings/hub",
    searchTerms: [
      "devices on this hub nodes machines",
      "devices parity verify fallback sign-in hub down remote link child hub client",
      "add device join leave remove disconnect repair relink",
      "child setup cloud machine bootstrap npm missing blocked degraded",
      "ready verified linked continue setup home request",
    ],
  },
  {
    id: "hub-nodes",
    title: msg("Add an SSH host or ntpo server"),
    to: "/settings/hub",
    searchTerms: [
      "devices on this hub nodes machines ssh hosts linked ntpo servers cloud machines phone check routes",
      "saved on this desktop import",
    ],
  },
] as const satisfies ReadonlyArray<SettingsSearchItem>;
