import { createFileRoute, redirect } from "@tanstack/react-router";

import { IntegrationsSettingsPanel } from "../components/settings/IntegrationsSettings";
import {
  isNtpoBotSettingsTarget,
  SETTINGS_SEARCH_ITEMS,
} from "../components/settings/settingsSearch";

export const Route = createFileRoute("/_chat/settings/integrations")({
  // ntpo bot and Slack used to live here; old links and bookmarks land on their own page.
  beforeLoad: ({ location }) => {
    if (isNtpoBotSettingsTarget(location.hash)) {
      throw redirect({ to: "/settings/ntpo-bot", hash: location.hash, replace: true });
    }
    const to = SETTINGS_SEARCH_ITEMS.find((item) => item.id === location.hash)?.to;
    if (to === "/settings/skills") throw redirect({ to, hash: location.hash, replace: true });
  },
  component: IntegrationsSettingsPanel,
});
