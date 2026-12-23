import { useGT } from "gt-react";
import { type ScopedThreadRef } from "@ntpo/contracts";

import { readLocalApi } from "~/localApi";

import { openEnvironmentUrlExternally } from "./openEnvironmentUrl";

export function useOpenLink(threadRef: ScopedThreadRef | null | undefined): (
  url: string,
  options?: {
    readonly event?: {
      readonly metaKey: boolean;
      readonly ctrlKey: boolean;
      readonly button?: number | undefined;
    };
    readonly threadRef?: ScopedThreadRef | undefined;
  },
) => Promise<void> {
  const gt = useGT();
  return async (url, options = {}) => {
    const targetThreadRef = options.threadRef ?? threadRef;
    if (targetThreadRef) {
      await openEnvironmentUrlExternally(targetThreadRef.environmentId, url);
      return;
    }
    const api = readLocalApi();
    if (!api) throw new Error(gt("Link opening is unavailable."));
    await api.shell.openExternal(url);
  };
}
