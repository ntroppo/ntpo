import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";
import { createFileRoute, redirect } from "@tanstack/react-router";

import { DiagnosticsSettingsPanel } from "../components/settings/DiagnosticsSettings";

export const Route = createFileRoute("/_chat/settings/diagnostics")({
  beforeLoad: () => {
    if (!isNtpoFeatureEnabled("diagnostics"))
      throw redirect({ to: "/settings/general", replace: true });
  },
  component: DiagnosticsSettingsPanel,
});
