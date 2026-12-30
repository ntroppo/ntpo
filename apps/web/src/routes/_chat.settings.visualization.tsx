import { createFileRoute } from "@tanstack/react-router";
import { VisualizationSettingsPanel } from "../components/settings/VisualizationSettingsPanel";

export const Route = createFileRoute("/_chat/settings/visualization")({
  component: VisualizationSettingsPanel,
});
