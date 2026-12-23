import { isNtpoFeatureEnabled, type NtpoFeatureName } from "@ntpo/shared/ntpoFeatures";

export type DestinationId = "home" | "fleet" | "bot" | "decisions" | "settings";

const isWithin = (pathname: string, base: string) =>
  pathname === base || pathname.startsWith(`${base}/`);

export function resolveActiveDestination(
  pathname: string,
  context: { readonly isBotRoute: boolean },
): DestinationId {
  if (context.isBotRoute) return "bot";
  if (pathname === "/fleet") return "fleet";
  if (pathname === "/decisions") return "decisions";
  if (isWithin(pathname, "/settings") || pathname.startsWith("/projects/")) return "settings";
  return "home";
}

export const RAIL_ITEM_IDS = ["fleet", "bot", "decisions"] as const;
export type RailItemId = (typeof RAIL_ITEM_IDS)[number];

const RAIL_ITEM_ID_SET: ReadonlySet<string> = new Set(RAIL_ITEM_IDS);
const isRailItemId = (id: string): id is RailItemId => RAIL_ITEM_ID_SET.has(id);

const RAIL_ITEM_FEATURES: Partial<Record<RailItemId, NtpoFeatureName>> = {
  fleet: "fleetMonitoring",
  bot: "inAppBot",
};

function isRailItemEnabled(id: RailItemId): boolean {
  const feature = RAIL_ITEM_FEATURES[id];
  return feature === undefined || isNtpoFeatureEnabled(feature);
}

export interface RailPreferences {
  readonly order: ReadonlyArray<string>;
  readonly shown: ReadonlyArray<string>;
  readonly hidden: ReadonlyArray<string>;
}

export const DEFAULT_RAIL_PREFERENCES: RailPreferences = { order: [], shown: [], hidden: [] };

export interface ResolvedRailItem {
  readonly id: RailItemId;
  readonly shown: boolean;
}

export function orderRailItems(order: ReadonlyArray<string>): RailItemId[] {
  const ordered = new Set<RailItemId>();
  for (const id of order) if (isRailItemId(id)) ordered.add(id);
  for (const id of RAIL_ITEM_IDS) ordered.add(id);
  return [...ordered].filter(isRailItemEnabled);
}

function isHidden(preferences: RailPreferences, id: RailItemId): boolean {
  return (id !== "fleet" || preferences.hidden.includes(id)) && !preferences.shown.includes(id);
}

export function resolveRailItems(preferences: RailPreferences): ResolvedRailItem[] {
  return orderRailItems(preferences.order).map((id) => ({
    id,
    shown: !isHidden(preferences, id),
  }));
}

export function railPreferencesForHydration(
  status: "pending" | "ready" | "failed" | "retrying",
  saved: RailPreferences,
): RailPreferences | null {
  if (status === "ready") return saved;
  if (status === "failed") return DEFAULT_RAIL_PREFERENCES;
  return null;
}

export function railShowsBot(preferences: RailPreferences | null): boolean {
  return isRailItemEnabled("bot") && preferences !== null && !isHidden(preferences, "bot");
}
