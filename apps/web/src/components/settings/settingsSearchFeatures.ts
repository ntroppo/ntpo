import { isNtpoFeatureEnabled, type NtpoFeatureName } from "@ntpo/shared/ntpoFeatures";

import type { SettingsPath, SettingsSearchItem } from "./settingsSearch";

const SETTINGS_PATH_FEATURES: Readonly<Partial<Record<SettingsPath, NtpoFeatureName>>> = {
  "/settings/snap-shot": "snapShot",
  "/settings/hub": "hubSettings",
  "/settings/ntpo-bot": "inAppBot",
  "/settings/advanced": "diagnostics",
  "/settings/diagnostics": "diagnostics",
};

const SETTINGS_ITEM_FEATURES: ReadonlyMap<string, NtpoFeatureName> = new Map([
  ["show-ntpo-bot-threads", "inAppBot"],
  ["pull-request-watch-bot-remarks", "inAppBot"],
  ["pull-request-watch-allowed-bots", "inAppBot"],
  ["keybinding-ntpoBot.nextAsk", "inAppBot"],
  ["ntpo-bot-suggestions", "botChannels"],
  ["slack-connection", "botChannels"],
  ["imessage-channel", "botChannels"],
  ["device-hosts", "deviceSimulators"],
  ["agent-device-access", "deviceSimulators"],
  ["device-hub", "deviceSimulators"],
  ["device-platform-support", "deviceSimulators"],
  ["hub-device", "phonePairing"],
  ["pull-request-links-open-in-app", "pullRequests"],
]);

function isFeatureOn(feature: NtpoFeatureName | undefined): boolean {
  return feature === undefined || isNtpoFeatureEnabled(feature);
}

export function isSettingsPathEnabled(path: SettingsPath): boolean {
  return isFeatureOn(SETTINGS_PATH_FEATURES[path]);
}

export function isSettingsSearchItemEnabled(item: SettingsSearchItem): boolean {
  return isSettingsPathEnabled(item.to) && isFeatureOn(SETTINGS_ITEM_FEATURES.get(item.id));
}
