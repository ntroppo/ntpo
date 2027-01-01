import { useMessages } from "gt-react";
import { useLocation } from "@tanstack/react-router";

import { SETTINGS_SECTION_LABELS, type SettingsPath } from "./settingsSearch";

function settingsPath(pathname: string): SettingsPath | null {
  const normalized = pathname.replace(/\/+$/, "");
  return normalized in SETTINGS_SECTION_LABELS ? (normalized as SettingsPath) : null;
}

/** Names the page for assistive tech. */
export function SettingsPageTitle() {
  const m = useMessages();
  const pathname = useLocation({ select: (location) => location.pathname });
  const path = settingsPath(pathname);
  return path === null ? null : <h1 className="sr-only">{m(SETTINGS_SECTION_LABELS[path])}</h1>;
}
