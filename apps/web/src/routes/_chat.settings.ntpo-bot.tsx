import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";
import { createFileRoute, redirect } from "@tanstack/react-router";

import { NtpoBotSettingsPanel } from "../components/settings/NtpoBotSettingsPage";

export const Route = createFileRoute("/_chat/settings/ntpo-bot")({
  beforeLoad: () => {
    if (!isNtpoFeatureEnabled("inAppBot"))
      throw redirect({ to: "/settings/general", replace: true });
  },
  component: NtpoBotSettingsPanel,
});
