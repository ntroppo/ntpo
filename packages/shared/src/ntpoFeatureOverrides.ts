import * as Effect from "effect/Effect";
import type { NtpoFeatureName } from "./ntpoFeatures.ts";

type FeatureEnvironment = Readonly<Record<string, string | undefined>>;

declare const __NTPO_FEATURE_ENV__: FeatureEnvironment | undefined;

const environmentNames: Record<NtpoFeatureName, string> = {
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

const warnedValues = new Map<string, string>();
const RUNTIME_STORAGE_KEY = "ntpo:featureOverrides:v1";
const runtimeListeners = new Set<() => void>();

function readRuntimeStorage(): Partial<Record<NtpoFeatureName, boolean>> {
  if (typeof globalThis === "undefined" || !("localStorage" in globalThis)) return {};
  try {
    const raw = globalThis.localStorage.getItem(RUNTIME_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return {};
    const out: Partial<Record<NtpoFeatureName, boolean>> = {};
    for (const key of Object.keys(environmentNames) as NtpoFeatureName[]) {
      if (typeof parsed[key] === "boolean") out[key] = parsed[key];
    }
    return out;
  } catch {
    return {};
  }
}

export function getNtpoRuntimeFeatureOverrides(): Partial<Record<NtpoFeatureName, boolean>> {
  return readRuntimeStorage();
}

export function readNtpoRuntimeFeatureOverride(feature: NtpoFeatureName): boolean | undefined {
  return readRuntimeStorage()[feature];
}

export function setNtpoRuntimeFeatureOverride(
  feature: NtpoFeatureName,
  enabled: boolean | undefined,
): void {
  if (typeof globalThis === "undefined" || !("localStorage" in globalThis)) return;
  try {
    const next = readRuntimeStorage();
    if (enabled === undefined) {
      delete next[feature];
    } else {
      next[feature] = enabled;
    }
    if (Object.keys(next).length === 0) {
      globalThis.localStorage.removeItem(RUNTIME_STORAGE_KEY);
    } else {
      globalThis.localStorage.setItem(RUNTIME_STORAGE_KEY, JSON.stringify(next));
    }
    for (const listener of runtimeListeners) listener();
  } catch {
    // Ignore storage write errors in restricted browser environments.
  }
}

export function subscribeNtpoFeatureOverrides(listener: () => void): () => void {
  runtimeListeners.add(listener);
  return () => {
    runtimeListeners.delete(listener);
  };
}

export function readNtpoFeatureEnvironment(source: FeatureEnvironment): FeatureEnvironment {
  return Object.fromEntries(
    Object.values(environmentNames).flatMap((name) =>
      source[name] === undefined ? [] : [[name, source[name]]],
    ),
  );
}

export function readNtpoFeatureOverride(feature: NtpoFeatureName): boolean | undefined {
  const environment =
    typeof __NTPO_FEATURE_ENV__ !== "undefined"
      ? __NTPO_FEATURE_ENV__
      : typeof process !== "undefined"
        ? process.env
        : undefined;
  const name = environmentNames[feature];
  const value = environment?.[name];
  if (value === undefined) return undefined;
  const normalized = value.trim().toLowerCase();
  if (normalized === "1" || normalized === "true") return true;
  if (normalized === "0" || normalized === "false") return false;
  if (warnedValues.get(name) !== value) {
    warnedValues.set(name, value);
    Effect.runSync(
      Effect.logWarning(`${name} must be 1, true, 0, or false; disabling ${feature}.`),
    );
  }
  return false;
}
