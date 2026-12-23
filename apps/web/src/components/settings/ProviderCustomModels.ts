import {
  readCustomModelEntries,
  toCustomModelSetting,
  type CustomModelDefinition,
} from "@ntpo/shared/model";
import { nextConfigBlobWithValue } from "./ProviderConfigValue";

const NO_CUSTOM_MODELS: ReadonlyArray<CustomModelDefinition> = [];

export function readProviderCustomModels(
  driver: string,
  config: unknown,
): ReadonlyArray<CustomModelDefinition> {
  if (driver === "antigravity") return NO_CUSTOM_MODELS;
  const value =
    config !== null && typeof config === "object" ? (config as Record<string, unknown>) : {};
  return readCustomModelEntries(value.customModels);
}

export function writeProviderCustomModels(
  config: unknown,
  models: ReadonlyArray<CustomModelDefinition>,
): Record<string, unknown> {
  return nextConfigBlobWithValue(config, "customModels", models.map(toCustomModelSetting));
}
