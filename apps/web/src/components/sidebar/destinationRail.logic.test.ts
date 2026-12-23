import { describe, expect, it, vi } from "vite-plus/test";

import {
  DEFAULT_RAIL_PREFERENCES,
  orderRailItems,
  railPreferencesForHydration,
  railShowsBot,
  RAIL_ITEM_IDS,
  resolveActiveDestination,
  resolveRailItems,
  type RailPreferences,
} from "./destinationRail.logic";

vi.mock("@ntpo/shared/ntpoFeatures", async (importOriginal) => {
  const original = await importOriginal<typeof import("@ntpo/shared/ntpoFeatures")>();
  return { ...original, isNtpoFeatureEnabled: () => true };
});

const notBot = { isBotRoute: false } as const;

describe("resolveActiveDestination", () => {
  it.each([
    ["/", "home"],
    ["/env-1/thread-1", "home"],
    ["/draft/draft-1", "home"],
    ["/new", "home"],
    ["/fleet", "fleet"],
    ["/decisions", "decisions"],
    ["/settings/memory", "settings"],
    ["/settings/scheduled-tasks", "settings"],
    ["/settings/hub", "settings"],
    ["/settings", "settings"],
    ["/settings/appearance", "settings"],
    ["/settings/memory-import", "settings"],
    ["/projects/ntpo", "settings"],
  ] as const)("maps %s to %s", (pathname, expected) => {
    expect(resolveActiveDestination(pathname, notBot)).toBe(expected);
  });

  it("keeps Bot selected after /bot redirects to the bot thread", () => {
    expect(resolveActiveDestination("/bot", { isBotRoute: true })).toBe("bot");
    expect(resolveActiveDestination("/env-1/bot-thread", { isBotRoute: true })).toBe("bot");
  });
});

const shownIds = (preferences: RailPreferences) =>
  resolveRailItems(preferences)
    .filter((item) => item.shown)
    .map((item) => item.id);

describe("resolveRailItems", () => {
  it("shows only devices by default", () => {
    expect(RAIL_ITEM_IDS).toEqual(["fleet", "bot", "decisions"]);
    expect(shownIds(DEFAULT_RAIL_PREFERENCES)).toEqual(["fleet"]);
  });
  it("respects explicit opt-ins and hidden items", () => {
    expect(shownIds({ order: [], shown: ["bot", "decisions"], hidden: ["fleet", "bot"] })).toEqual([
      "bot",
      "decisions",
    ]);
  });
});

describe("rail order", () => {
  it("drops unknown and repeated ids and appends missing items in default order", () => {
    expect(orderRailItems(["notes", "future-item", "usage", "bot", "bot"])).toEqual([
      "bot",
      "fleet",
      "decisions",
    ]);
  });
});

describe("railPreferencesForHydration", () => {
  const saved: RailPreferences = { order: [], shown: [], hidden: ["bot"] };

  it.each([
    ["pending", null],
    ["retrying", null],
    ["ready", saved],
    ["failed", DEFAULT_RAIL_PREFERENCES],
  ] as const)("uses %s settings as %o", (status, expected) => {
    expect(railPreferencesForHydration(status, saved)).toBe(expected);
  });
});

describe("railShowsBot", () => {
  it("lets the rail switch to NTPO Bot after an explicit opt-in", () => {
    expect(railShowsBot(null)).toBe(false);
    expect(railShowsBot(DEFAULT_RAIL_PREFERENCES)).toBe(false);
    expect(railShowsBot({ order: [], shown: [], hidden: ["bot"] })).toBe(false);
    expect(railShowsBot({ order: [], shown: ["bot"], hidden: [] })).toBe(true);
  });
});
