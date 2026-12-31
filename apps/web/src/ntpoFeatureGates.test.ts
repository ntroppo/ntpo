import { DEFAULT_RESOLVED_KEYBINDINGS } from "@ntpo/shared/keybindings";
import {
  buildKeybindingCommandOptions,
  buildKeybindingRows,
} from "./components/settings/KeybindingsSettings.logic";
import {
  isNtpoFeatureEnabled,
  NTPO_FEATURES,
  setNtpoRuntimeFeatureOverride,
} from "@ntpo/shared/ntpoFeatures";
import { createMemoryHistory } from "@tanstack/react-router";
import { describe, expect, it } from "vite-plus/test";

import { SETTINGS_SEARCH_ITEMS } from "./components/settings/settingsSearch";
import {
  isSettingsPathEnabled,
  isSettingsSearchItemEnabled,
} from "./components/settings/settingsSearchFeatures";
import {
  DEFAULT_RAIL_PREFERENCES,
  orderRailItems,
  railShowsBot,
  resolveRailItems,
} from "./components/sidebar/destinationRail.logic";
import { openLaunchRoute } from "./launchRoute";

describe("NTPO feature gates", () => {
  it("enables Fleet while keeping the hub settings and the in-app bot disabled", () => {
    expect(NTPO_FEATURES).toEqual({
      computerUse: false,
      snapShot: false,
      botChannels: false,
      inAppBot: false,
      fleetMonitoring: true,
      releaseUpdates: false,
      pullRequests: false,
      notes: false,
      deviceSimulators: false,
      diagnostics: false,
      advancedMemory: false,
      phonePairing: false,
      hubSettings: false,
      defenderNotice: false,
    });
  });

  it("opens Home at launch with Fleet enabled", () => {
    const history = createMemoryHistory({ initialEntries: ["/"] });
    openLaunchRoute(history, { hostedStatic: false });
    expect(history.location.pathname).toBe("/");
  });

  it("keeps the rail items focused on Fleet and Decisions while the in-app bot is disabled", () => {
    const ids = resolveRailItems(DEFAULT_RAIL_PREFERENCES).map((item) => item.id);
    expect(ids).toEqual(["fleet", "decisions"]);
    expect(railShowsBot(DEFAULT_RAIL_PREFERENCES)).toBe(false);
  });

  it("drops blocked or unknown persisted rail item ids harmlessly", () => {
    expect(orderRailItems(["hub", "usage", "pullRequests", "notes", "decisions", "bot"])).toEqual([
      "decisions",
      "fleet",
    ]);
  });

  it("hides the gated settings pages and rows", () => {
    expect(isSettingsPathEnabled("/settings/snap-shot")).toBe(false);
    expect(isSettingsPathEnabled("/settings/ntpo-bot")).toBe(false);
    expect(isSettingsPathEnabled("/settings/advanced")).toBe(false);
    expect(isSettingsPathEnabled("/settings/diagnostics")).toBe(false);
    expect(isSettingsPathEnabled("/settings/providers")).toBe(true);
    expect(isSettingsPathEnabled("/settings/hub")).toBe(false);
    const items = SETTINGS_SEARCH_ITEMS.filter(isSettingsSearchItemEnabled);
    const paths = new Set(items.map((item) => item.to));
    expect(paths.has("/settings/snap-shot")).toBe(false);
    expect(paths.has("/settings/ntpo-bot")).toBe(false);
    expect(paths.has("/settings/hub")).toBe(false);
    const ids = new Set<string>(items.map((item) => item.id));
    expect(ids.has("agent-authority")).toBe(true);
    expect(ids.has("guest-links")).toBe(false);
    expect(ids.has("hub-connect-access")).toBe(false);
    expect(ids.has("hub-device")).toBe(false);
    expect(ids.has("tailscale-https")).toBe(true);
    expect(ids.has("computer-use")).toBe(false);
    expect(ids.has("computer-use-move-pointer")).toBe(false);
    expect(
      [...ids].filter((id) => id.startsWith("browser-") || id === "agent-browser-access"),
    ).toEqual([]);
    expect(ids.has("ntpo-bot-profile")).toBe(false);
    expect(ids.has("show-ntpo-bot-threads")).toBe(false);
    expect(ids.has("pull-request-watch-bot-remarks")).toBe(false);
    expect(ids.has("pull-request-watch-allowed-bots")).toBe(false);
    expect(ids.has("pull-request-watch-human-remarks")).toBe(true);
    expect(ids.has("keybinding-ntpoBot.nextAsk")).toBe(false);
    expect(ids.has("ntpo-bot-suggestions")).toBe(false);
    expect(ids.has("slack-connection")).toBe(false);
    expect(ids.has("imessage-channel")).toBe(false);
    expect(ids.has("diagnostics")).toBe(false);
    expect(ids.has("telemetry-export")).toBe(false);
    for (const id of ["device-hosts", "agent-device-access", "device-hub"])
      expect(ids.has(id)).toBe(false);
    expect(ids.has("tailscale-https")).toBe(true);
    expect(paths.has("/settings/providers")).toBe(true);
    expect(paths.has("/settings/connections")).toBe(true);
  });

  it("leaves the bot shortcut out of the shortcut settings while the bot is off", () => {
    const commands = [
      ...buildKeybindingCommandOptions(DEFAULT_RESOLVED_KEYBINDINGS),
      ...buildKeybindingRows(DEFAULT_RESOLVED_KEYBINDINGS, "Linux").map((row) => row.command),
    ];
    expect(commands).not.toContain("ntpoBot.nextAsk");
  });

  it("supports runtime feature overrides without altering default NTPO_FEATURES", () => {
    const store = new Map<string, string>();
    const prev = globalThis.localStorage;
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
      },
    });
    try {
      expect(isNtpoFeatureEnabled("notes")).toBe(false);
      setNtpoRuntimeFeatureOverride("notes", true);
      expect(isNtpoFeatureEnabled("notes")).toBe(true);
      setNtpoRuntimeFeatureOverride("notes", undefined);
      expect(isNtpoFeatureEnabled("notes")).toBe(false);
    } finally {
      Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: prev,
      });
    }
  });
});

it("ignores a previous device's disabled Usage preference", async () => {
  const { getNtpoRuntimeFeatureOverrides, OPTIONAL_WORKSPACE_FEATURES } =
    await import("@ntpo/shared/ntpoFeatures");
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: () => '{"usage":false,"notes":true}' },
  });
  try {
    expect(getNtpoRuntimeFeatureOverrides()).toEqual({ notes: true });
    expect(OPTIONAL_WORKSPACE_FEATURES).not.toContain("usage");
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
