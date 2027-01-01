import { englishFleetText, type FleetText } from "@ntpo/client-runtime/state/fleet-text";
import {
  type ConnectionTarget,
  connectionRouteId,
  connectionRouteKind,
  connectionRouteLabel,
  penRouteOwner,
  connectionRoutes,
  usableRoutes,
  type ConnectionCatalogEntry,
  type ConnectionRoute,
} from "@ntpo/client-runtime/connection";
import type { DesktopSshEnvironmentTarget } from "@ntpo/contracts";
import * as Option from "effect/Option";

import type { EnvironmentPresentation } from "~/state/environments";
import { isDesktopLocalConnectionTarget, isWslConnectionTarget } from "~/connection/desktopLocal";
import { NTPO_CONNECT_COMING_SOON, isNtpoConnectEnabled } from "@ntpo/shared/ntpoConnect";

export function isNtpoConnectUnavailable(entry: ConnectionCatalogEntry): boolean {
  return (
    !isNtpoConnectEnabled() &&
    usableRoutes(entry).length === 0 &&
    connectionRoutes(entry).some((route) => {
      const profile = Option.getOrNull(route.profile);
      return (
        route.target._tag === "RelayConnectionTarget" ||
        (profile?._tag === "BearerConnectionProfile" && profile.authorization === "t3-connect")
      );
    })
  );
}

const comingSoonLabel = (gt: FleetText) =>
  `${NTPO_CONNECT_COMING_SOON.title} · ${gt(NTPO_CONNECT_COMING_SOON.status)}`;

export function savedConnectionRouteLabel(
  route: ConnectionRoute,
  gt: FleetText = englishFleetText,
): string {
  return isNtpoConnectUnavailable({ ...route, enabled: true })
    ? comingSoonLabel(gt)
    : connectionRouteLabel(route, gt);
}

export function formatDesktopSshTarget(target: DesktopSshEnvironmentTarget): string {
  const authority = target.username ? `${target.username}@${target.hostname}` : target.hostname;
  return target.port ? `${authority}:${target.port}` : authority;
}

export function environmentTransportLabel(
  environment: EnvironmentPresentation,
  activeTarget: ConnectionTarget | null = null,
  gt: FleetText = englishFleetText,
): string {
  const { entry } = environment;
  if (entry.target._tag === "PrimaryConnectionTarget") return gt("This machine");
  if (isNtpoConnectUnavailable(entry)) return comingSoonLabel(gt);
  const routes = isNtpoConnectEnabled() ? connectionRoutes(entry) : usableRoutes(entry);
  if (
    routes.length > 1 ||
    (!isNtpoConnectEnabled() && routes.length === 1 && connectionRoutes(entry).length > 1)
  ) {
    const active =
      activeTarget === null
        ? undefined
        : routes.find(
            (route) => connectionRouteId(route.target) === connectionRouteId(activeTarget),
          );
    return active === undefined
      ? connectionRouteLabel(routes[0]!, gt)
      : connectionRouteKind(active) === "hub-proxy"
        ? connectionRouteLabel(active, gt)
        : gt("via {route}", { route: connectionRouteLabel(active, gt) });
  }
  if (environment.relayManaged && isNtpoConnectEnabled()) return "ntpo Connect";

  if (entry.target._tag === "HubProxyConnectionTarget" && routes[0] !== undefined)
    return connectionRouteLabel(routes[0], gt);
  if (isDesktopLocalConnectionTarget(entry.target))
    return isWslConnectionTarget(entry.target) ? "WSL" : gt("Local device");
  if (
    entry.target._tag === "SshConnectionTarget" &&
    Option.isSome(entry.profile) &&
    entry.profile.value._tag === "SshConnectionProfile"
  ) {
    return penRouteOwner(entry.target.connectionId) === null
      ? `SSH ${formatDesktopSshTarget(entry.profile.value.target)}`
      : "Pen";
  }
  return environment.displayUrl ?? gt("Remote link");
}
