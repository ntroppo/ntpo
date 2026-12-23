import { isNtpoFeatureEnabled } from "@ntpo/shared/ntpoFeatures";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { FleetPage } from "../components/fleet/FleetPage";

export const Route = createFileRoute("/_chat/fleet")({
  beforeLoad: () => {
    if (!isNtpoFeatureEnabled("fleetMonitoring")) throw redirect({ to: "/", replace: true });
  },
  component: FleetPage,
});
