import type { AdvertisedEndpoint } from "@ntpo/contracts";
import type { ReactNode } from "react";
import { useGT } from "gt-react";
import { useDesktopUpdateState } from "~/state/desktopUpdate";
import { resolveLocalVersionStatusLabel } from "./ConnectionsSettings.logic";

export const ADVANCED_CONNECTION_SETTING_IDS = [
  "hosts",
  "provider-host-matrix",
  "cloud-machines",
  "remote-launches",
  "load-balancing",
  "github-routing",
] as const;

export function LocalVersionStatusLabel() {
  const gt = useGT();
  const updateState = useDesktopUpdateState();
  return (
    <span className="text-xs text-muted-foreground">
      {resolveLocalVersionStatusLabel(updateState, gt)}
    </span>
  );
}

export function NetworkAccessDescription({
  endpoint,
  fallback,
}: {
  endpoint: AdvertisedEndpoint | null;
  fallback: ReactNode;
}) {
  const gt = useGT();
  if (!endpoint) {
    return fallback;
  }

  return (
    <span className="inline-flex min-w-0 max-w-full items-baseline gap-1">
      <span className="shrink-0">{gt("Reachable at")}</span>
      <span className="min-w-0 truncate">{endpoint.httpBaseUrl}</span>
    </span>
  );
}
export function formatAuthorizedClientSummary(
  clients: number,
  links: number,
  gt: ReturnType<typeof useGT>,
) {
  const clientsLabel = gt("{count, plural, one {# client} other {# clients}}", { count: clients });
  if (!links) return clientsLabel;
  const linksLabel = gt("{count, plural, one {# pairing link} other {# pairing links}}", {
    count: links,
  });
  return [clientsLabel, linksLabel].join(" · ");
}
