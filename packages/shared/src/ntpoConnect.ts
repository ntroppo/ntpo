const NTPO_CONNECT_ENABLED: boolean = false;

export function isNtpoConnectEnabled(): boolean {
  return NTPO_CONNECT_ENABLED;
}

const NTPO_CONNECT_TAILSCALE_GUIDE_URL = "https://tailscale.com/kb/1153/enabling-https";

export const NTPO_CONNECT_COMING_SOON = {
  title: "ntpo Connect",
  status: "Coming soon",
  description: "Connect with Tailscale for now.",
  guideUrl: NTPO_CONNECT_TAILSCALE_GUIDE_URL,
} as const;

export const NTPO_CONNECT_CLI_COMING_SOON_MESSAGE =
  "ntpo Connect is coming soon. Use `ntpo pair --tailscale` to connect a device over Tailscale.";

export function isNtpoConnectPushEnabled(): boolean {
  return false;
}

export function isNtpoConnectPushAvailable(): boolean {
  return isNtpoConnectEnabled() && isNtpoConnectPushEnabled();
}
