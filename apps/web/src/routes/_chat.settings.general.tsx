import { SETTINGS_SEARCH_ITEMS } from "../components/settings/settingsSearch";
import { createFileRoute, redirect } from "@tanstack/react-router";

import { GeneralSettingsPanel } from "../components/settings/SettingsPanels";

function SettingsGeneralRoute() {
  return <GeneralSettingsPanel />;
}

export const Route = createFileRoute("/_chat/settings/general")({
  // Preserve links saved before the settings sections moved.
  beforeLoad: ({ location }) => {
    const to = SETTINGS_SEARCH_ITEMS.find((item) => item.id === location.hash)?.to;
    if (
      to === "/settings/models" ||
      to === "/settings/visualization" ||
      to === "/settings/workspace" ||
      to === "/settings/advanced" ||
      (to === "/settings/source-control" && location.hash === "worktree-submodules")
    ) {
      throw redirect({ to, hash: location.hash, replace: true });
    }
  },
  component: SettingsGeneralRoute,
});
