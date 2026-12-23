import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";
import { createFileRoute, redirect } from "@tanstack/react-router";

import { SnapShotSettings } from "../components/settings/SnapShotSettings";

function SettingsSnapShotRoute() {
  return <SnapShotSettings />;
}

export const Route = createFileRoute("/_chat/settings/snap-shot")({
  beforeLoad: () => {
    if (!isNtpoFeatureEnabled("snapShot"))
      throw redirect({ to: "/settings/general", replace: true });
  },
  component: SettingsSnapShotRoute,
});
