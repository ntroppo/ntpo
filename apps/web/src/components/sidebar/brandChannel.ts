import type { BrandChannel } from "@ntpo/shared/brandChannels";

import { APP_STAGE_LABEL } from "../../branding";

export function resolveBrandChannel(stageLabel: string): BrandChannel {
  return stageLabel.trim().toLowerCase() === "dev" ? "dev" : "stable";
}

export function currentBrandChannel(): BrandChannel {
  return resolveBrandChannel(APP_STAGE_LABEL);
}
