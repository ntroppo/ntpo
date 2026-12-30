import { readNtpoFeatureOverride, readNtpoRuntimeFeatureOverride } from "./ntpoFeatureOverrides.ts";
export {
  getNtpoRuntimeFeatureOverrides,
  readNtpoFeatureEnvironment,
  readNtpoFeatureOverride,
  setNtpoRuntimeFeatureOverride,
  subscribeNtpoFeatureOverrides,
} from "./ntpoFeatureOverrides.ts";

export type NtpoFeatureName =
  | "computerUse"
  | "snapShot"
  | "botChannels"
  | "inAppBot"
  | "fleetMonitoring"
  | "releaseUpdates"
  | "pullRequests"
  | "notes"
  | "deviceSimulators"
  | "diagnostics"
  | "advancedMemory"
  | "phonePairing"
  | "hubSettings"
  | "defenderNotice";

export const OPTIONAL_WORKSPACE_FEATURES = [
  "notes",
  "pullRequests",
] as const satisfies ReadonlyArray<NtpoFeatureName>;

export const NTPO_FEATURES: Readonly<Record<NtpoFeatureName, boolean>> = {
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
};

export function isNtpoFeatureEnabled(feature: NtpoFeatureName): boolean {
  if (feature === "computerUse") return false;
  return (
    readNtpoFeatureOverride(feature) ??
    readNtpoRuntimeFeatureOverride(feature) ??
    NTPO_FEATURES[feature]
  );
}
