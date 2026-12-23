import { createFileRoute } from "@tanstack/react-router";
import { ModelPermissionsSettingsPanel } from "../components/settings/ModelPermissionsSettingsPanel";

export const Route = createFileRoute("/_chat/settings/models")({
  component: ModelPermissionsSettingsPanel,
});
