import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";
import { createFileRoute, redirect } from "@tanstack/react-router";

import { AdvancedSettingsPanel } from "../components/settings/AdvancedSettingsPanel";

export const Route = createFileRoute("/_chat/settings/advanced")({
  beforeLoad: () => {
    if (!isNtpoFeatureEnabled("diagnostics"))
      throw redirect({ to: "/settings/general", replace: true });
  },
  component: AdvancedSettingsPanel,
});
