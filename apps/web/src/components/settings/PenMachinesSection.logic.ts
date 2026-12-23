import type { PenMemberStatus } from "@ntpo/client-runtime/connection";
import type { ClientCapabilities } from "@ntpo/client-runtime/platform";
import type { PenRouteRefusal } from "@ntpo/contracts";

const INSTALL_SSH_CONFIG =
  "Run `pen ssh-config --install` on this computer so ntpo can reach your Pen machines.";

function penRefusalText(reason: PenRouteRefusal): string {
  switch (reason) {
    case "not-in-pen-config":
      return "Pen has not written an ssh host for this machine yet.";
    case "not-pen-route":
    case "node-mismatch":
      return "Its ssh host is not the one Pen writes, so ntpo does not use it.";
    case "known-hosts-not-pen":
    case "global-known-hosts":
    case "marker-lines":
      return "ssh would accept a host key Pen did not record for it, so ntpo does not use it.";
    case "no-recorded-key":
      return "It has published no ssh host key. Run `pen ls` on it to see why.";
    case "key-mismatch":
      return "Its Pen key changed. Waiting for Pen to update its ssh host.";
    case "unreadable":
      return "ntpo could not read Pen's ssh settings for it.";
  }
}

export function penMemberText(member: PenMemberStatus): string {
  switch (member.state) {
    case "connected":
      return "Connected";
    case "yours":
      return "You added this machine yourself; ntpo leaves your connection as it is.";
    case "connecting":
      return "Connecting…";
    case "offline":
      return "Offline";
    case "not-set-up":
      return "Pen member, ntpo not set up. Set up installs ntpo there.";
    case "needs-update":
      return "Its ntpo is too old to sign this computer in. Update ntpo on that machine.";
    case "key-rejected":
      return "It refused this computer's ssh key.";
    case "refused":
      return member.refusal === undefined
        ? "Pen does not vouch for its ssh host."
        : penRefusalText(member.refusal);
    case "failed":
      return member.detail ?? "Could not connect.";
  }
}

export function penGuidance(
  state: ClientCapabilities.PenMembersInput | undefined,
  statuses: ReadonlyArray<PenMemberStatus>,
): string | null {
  if (state === undefined) return "Looking for your Pen machines…";
  switch (state.kind) {
    case "disabled":
      return null;
    case "not-member":
      return "This computer is not in a Pen mesh.";
    case "unavailable":
      return state.reason === "no-pen"
        ? "Pen is not installed on this computer."
        : state.reason === "daemon-down"
          ? "Pen is not running on this computer. Start it with `pen up`."
          : "Pen's machine list is not available right now.";
    case "ready":
      if (state.members.length === 0) return "No other machine is in this Pen mesh yet.";
      return statuses.length > 0 &&
        statuses.every((member) => member.refusal === "not-in-pen-config")
        ? INSTALL_SSH_CONFIG
        : null;
  }
}

export function penLiveStatus(
  member: PenMemberStatus,
  connection:
    | {
        readonly phase: string;
        readonly unreachable?: boolean;
        readonly failure?: { readonly kind: "blocked" | "retrying"; readonly detail: string };
      }
    | undefined,
): PenMemberStatus {
  if (connection === undefined || (member.state !== "connected" && member.state !== "connecting"))
    return member;
  if (connection.phase === "connected") return { ...member, state: "connected" };
  if (connection.unreachable === true) return { ...member, state: "offline" };
  return connection.failure?.kind === "blocked"
    ? { ...member, state: "failed", detail: connection.failure.detail }
    : { ...member, state: "connecting" };
}
