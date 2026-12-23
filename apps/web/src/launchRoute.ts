import type { RouterHistory } from "@tanstack/react-router";

export const LAUNCH_PATH = "/";

/**
 * Normalize only a local Home launch. Electron also reports the outer query in the hash
 * route, so copying it would double it on reload. Hosted sign-in and deep links keep theirs.
 */
export function openLaunchRoute(
  history: RouterHistory,
  options: { readonly hostedStatic: boolean },
): void {
  if (options.hostedStatic || history.location.pathname !== LAUNCH_PATH) return;
  history.replace(LAUNCH_PATH);
}

/** First-run setup may take over Home. A direct link to any other page stays put. */
export function isLaunchLanding(pathname: string): boolean {
  return pathname === LAUNCH_PATH;
}
