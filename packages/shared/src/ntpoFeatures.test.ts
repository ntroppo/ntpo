import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { NTPO_FEATURES, isNtpoFeatureEnabled, type NtpoFeatureName } from "./ntpoFeatures.ts";
import { readNtpoFeatureEnvironment } from "./ntpoFeatureOverrides.ts";

const variables: Record<NtpoFeatureName, string> = {
  computerUse: "NTPO_FEATURE_COMPUTER_USE",
  snapShot: "NTPO_FEATURE_SNAP_SHOT",
  botChannels: "NTPO_FEATURE_BOT_CHANNELS",
  inAppBot: "NTPO_FEATURE_IN_APP_BOT",
  fleetMonitoring: "NTPO_FEATURE_FLEET_MONITORING",
  releaseUpdates: "NTPO_FEATURE_RELEASE_UPDATES",
  pullRequests: "NTPO_FEATURE_PULL_REQUESTS",
  notes: "NTPO_FEATURE_NOTES",
  deviceSimulators: "NTPO_FEATURE_DEVICE_SIMULATORS",
  diagnostics: "NTPO_FEATURE_DIAGNOSTICS",
  advancedMemory: "NTPO_FEATURE_ADVANCED_MEMORY",
  phonePairing: "NTPO_FEATURE_PHONE_PAIRING",
  hubSettings: "NTPO_FEATURE_HUB_SETTINGS",
  defenderNotice: "NTPO_FEATURE_DEFENDER_NOTICE",
};

beforeEach(() => {
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("NTPO_FEATURE_")) vi.stubEnv(key, undefined);
  }
});

describe("NTPO feature overrides", () => {
  describe.each(Object.keys(variables) as NtpoFeatureName[])("%s", (feature) => {
    it("preserves the default", () => {
      expect(isNtpoFeatureEnabled(feature)).toBe(NTPO_FEATURES[feature]);
    });
    it("enables only this feature", () => {
      vi.stubEnv(variables[feature], "1");
      for (const other of Object.keys(variables) as NtpoFeatureName[]) {
        expect(isNtpoFeatureEnabled(other)).toBe(
          other === feature ? feature !== "computerUse" : NTPO_FEATURES[other],
        );
      }
    });
    it("disables only this feature", () => {
      vi.stubEnv(variables[feature], "0");
      for (const other of Object.keys(variables) as NtpoFeatureName[]) {
        expect(isNtpoFeatureEnabled(other)).toBe(other === feature ? false : NTPO_FEATURES[other]);
      }
    });
  });
  it.each(["true", " TRUE "])("accepts %s as enabled", (value) => {
    vi.stubEnv("NTPO_FEATURE_NOTES", value);
    expect(isNtpoFeatureEnabled("notes")).toBe(true);
  });
  it.each(["false", " FALSE "])("accepts %s as disabled", (value) => {
    vi.stubEnv("NTPO_FEATURE_IN_APP_BOT", value);
    expect(isNtpoFeatureEnabled("inAppBot")).toBe(false);
  });
  it.each(["maybe", "yes", "2", "", " "])("warns and disables invalid value %j", (value) => {
    const warn = vi.spyOn(console, "log").mockImplementation(() => {});
    vi.stubEnv("NTPO_FEATURE_NOTES", value);
    vi.stubEnv("NTPO_FEATURE_IN_APP_BOT", value);
    expect(isNtpoFeatureEnabled("notes")).toBe(false);
    expect(isNtpoFeatureEnabled("inAppBot")).toBe(false);
    expect(warn).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining("NTPO_FEATURE_NOTES"),
    );
    expect(warn).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining("NTPO_FEATURE_IN_APP_BOT"),
    );
  });
  it("reads the web environment instead of Node environment when injected", () => {
    vi.stubEnv("NTPO_FEATURE_NOTES", "0");
    vi.stubEnv("NTPO_FEATURE_PULL_REQUESTS", "1");
    vi.stubGlobal("__NTPO_FEATURE_ENV__", { NTPO_FEATURE_NOTES: "1" });
    expect(isNtpoFeatureEnabled("notes")).toBe(true);
    expect(isNtpoFeatureEnabled("pullRequests")).toBe(false);
  });
  it("does not change the defaults object", () => {
    vi.stubEnv("NTPO_FEATURE_NOTES", "1");
    expect(isNtpoFeatureEnabled("notes")).toBe(true);
    expect(NTPO_FEATURES.notes).toBe(false);
    expect(NTPO_FEATURES.pullRequests).toBe(false);
  });
  it("exposes only the feature variables to the web bundle", () => {
    const source = Object.fromEntries(Object.values(variables).map((name) => [name, "1"]));
    expect(
      readNtpoFeatureEnvironment({ ...source, SECRET: "hidden", NTPO_FEATURE_ALL: "1" }),
    ).toEqual(source);
    expect(readNtpoFeatureEnvironment({})).toEqual({});
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("NTPO feature defaults", () => {
  it("keeps the optional feature defaults", () => {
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
  it("keeps notes disabled", () => expect(isNtpoFeatureEnabled("notes")).toBe(false));
  it("keeps pull requests disabled", () =>
    expect(isNtpoFeatureEnabled("pullRequests")).toBe(false));
  it("keeps the in-app bot disabled", () => expect(isNtpoFeatureEnabled("inAppBot")).toBe(false));
  it("keeps fleet monitoring enabled", () =>
    expect(isNtpoFeatureEnabled("fleetMonitoring")).toBe(true));
});
