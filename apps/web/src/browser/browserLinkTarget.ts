import type { BrowserLinkTarget, ScopedThreadRef } from "@ntpo/contracts";

import { isWebUrl } from "./webUrl";

export { isWebUrl };

export interface ResolveLinkTargetInput {
  readonly url: string;
  readonly event: {
    readonly metaKey: boolean;
    readonly ctrlKey: boolean;
    readonly button?: number | undefined;
  };
  readonly preference: BrowserLinkTarget;
  readonly canOpenInApp: boolean;
}

// An older installation may still have an in-app link preference.
export function resolveLinkTarget(_input: ResolveLinkTargetInput): BrowserLinkTarget {
  return "system";
}
export async function resolveBrowserLinkTargetPreference(): Promise<BrowserLinkTarget> {
  return "system";
}
export function canOpenLinksInApp(_threadRef: ScopedThreadRef | null | undefined): boolean {
  return false;
}
