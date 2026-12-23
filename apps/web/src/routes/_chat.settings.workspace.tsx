import { createFileRoute } from "@tanstack/react-router";
import { WorkspaceSettingsPanel } from "../components/settings/WorkspaceSettingsPanel";

export const Route = createFileRoute("/_chat/settings/workspace")({
  component: WorkspaceSettingsPanel,
});
