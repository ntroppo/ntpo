import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";
import type { PropsWithChildren } from "react";

import { ntpoBotAppChannelPort } from "./ntpoBotAppChannelPort";
import { NtpoBotChannelContext } from "./ntpoBotChannelPort";

/** Gives ntpo bot its server connection. Mounted once for the app's lifetime, never swapped. */
export function NtpoBotChannelProvider({ children }: PropsWithChildren) {
  return (
    <NtpoBotChannelContext.Provider
      value={isNtpoFeatureEnabled("inAppBot") ? ntpoBotAppChannelPort : null}
    >
      {children}
    </NtpoBotChannelContext.Provider>
  );
}
