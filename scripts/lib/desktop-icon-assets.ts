import { BRAND_ASSET_PATHS } from "./brand-assets.ts";

export const DESKTOP_BUILD_ICON_ASSETS = {
  macIconPng: BRAND_ASSET_PATHS.productionMacIconPng,
  linuxIconPng: BRAND_ASSET_PATHS.productionLinuxIconPng,
  windowsIconIco: BRAND_ASSET_PATHS.productionWindowsIconIco,
} as const;
