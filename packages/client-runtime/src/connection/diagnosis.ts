import {
  ntpoConnectTroubleshootingUrl,
  type NtpoConnectTroubleshootingSection,
} from "@ntpo/contracts";
import type { RelayEnvironmentStatusResponse } from "@ntpo/contracts/relay";
import * as DateTime from "effect/DateTime";

import { englishFleetText, type FleetText } from "../state/fleetText.ts";
import type {
  ConnectionAttemptError,
  ConnectionFailureCause,
  ConnectionHop,
  SupervisorConnectionState,
} from "./model.ts";

export type ConnectionHopResult = "ok" | "failed" | "unchecked";

export interface ConnectionDiagnosisHop {
  readonly hop: ConnectionHop;
  readonly label: string;
  readonly result: ConnectionHopResult;
}

export interface ConnectionDiagnosis {
  readonly headline: string;
  readonly hops: ReadonlyArray<ConnectionDiagnosisHop>;
  readonly steps: ReadonlyArray<string>;
  readonly facts: ReadonlyArray<readonly [label: string, value: string]>;

  readonly moreInfoUrl: string | null;

  /** The report people copy into an issue, in English whatever the app's language is. */
  readonly diagnosticsText: string;
}

export interface ConnectionDiagnosisInput {
  readonly hostLabel: string;
  readonly state: SupervisorConnectionState;

  readonly via: "relay" | "direct";

  readonly relayStatus?: Pick<
    RelayEnvironmentStatusResponse,
    "status" | "endpointFailure" | "endpointStatus" | "offlineReason"
  > | null;
  readonly clientVersion?: string | undefined;
  readonly serverVersion?: string | null | undefined;
}

interface Located {
  readonly hop: ConnectionHop;
  readonly cause:
    | ConnectionFailureCause
    | "offline"
    | "outdated"
    | "released"
    | "session_pending"
    | null;

  readonly guessed?: true;
}

const NOT_ANSWERING: ReadonlySet<ConnectionFailureCause> = new Set([
  "origin_unreachable",
  "invalid_response",
]);

function locate(input: ConnectionDiagnosisInput): Located | null {
  const failure = input.state.lastFailure;
  if (input.state.network === "offline" || input.state.phase === "offline") {
    return { hop: "device", cause: "offline" };
  }
  if (failure?._tag === "ConnectionBlockedError" && failure.serverUpdateRequired) {
    return { hop: "server", cause: "outdated" };
  }
  if (failure?.reason === "session-pending") {
    return { hop: "device", cause: "session_pending" };
  }
  if (failure?.hop !== undefined) {
    return { hop: failure.hop, cause: failure.failureCause ?? null };
  }
  if (failure !== null) {
    const unreachable =
      failure.reason === "network" ||
      failure.reason === "timeout" ||
      failure.reason === "transport";
    const via = failure.via ?? input.via;
    return {
      hop: unreachable && via === "relay" ? "tunnel" : "server",
      cause: null,
      guessed: true,
    };
  }
  const status = input.relayStatus;
  if (status?.status !== "offline") return null;
  if (status.offlineReason === "tunnel_released") return { hop: "tunnel", cause: "released" };
  const cause = status.endpointFailure ?? null;
  return { hop: cause !== null && NOT_ANSWERING.has(cause) ? "server" : "tunnel", cause };
}

function headline(
  host: string,
  located: Located,
  failure: ConnectionAttemptError | null,
  gt: FleetText,
): string {
  switch (located.cause) {
    case "offline":
      return gt("This device is offline");
    case "session_pending":
      return gt("This device is still loading its ntpo Connect sign-in");
    case "outdated":
      return gt("{host} runs an older ntpo", { host });
    case "clock_skew":
      return gt("This device's clock is off");
    case "not_linked":
      return gt("{host} is not linked to your ntpo Connect account", { host });
    case "relay_error":
      return gt("ntpo Connect returned an error");
    case "tunnel_pending":
      return gt("{host}'s tunnel is still being set up", { host });
    case "tunnel_not_enabled":
      return gt("ntpo Connect is not turned on for {host}", { host });
    case "released":
    case "tunnel_down":
      return gt("{host}'s tunnel is offline", { host });
    case "origin_unreachable":
      return gt("Tunnel works, but ntpo on {host} did not answer", { host });
    case "invalid_response":
      return gt("ntpo on {host} sent an unexpected answer", { host });
    case "dns":
      return gt("{host}'s tunnel address did not resolve", { host });
    case "tls":
      return gt("Secure connection to {host}'s tunnel failed", { host });
    case "refused":
      return gt("{host}'s tunnel refused the connection", { host });
    case "timeout":
      return gt("{host} did not answer in time", { host });
    case "unknown":
    case null:
      break;
  }
  switch (located.hop) {
    case "device":
      return gt("This device could not prepare the connection");
    case "relay":
      return failure?.reason === "authentication"
        ? gt("ntpo Connect did not accept this device's sign-in")
        : gt("This device can't reach ntpo Connect");
    case "tunnel":
      return failure?.reason === "network" ||
        failure?.reason === "transport" ||
        failure?.reason === "timeout"
        ? gt("This device can't reach {host}'s tunnel", { host })
        : gt("ntpo Connect could not reach {host}'s tunnel", { host });
    case "server":
      return failure?.reason === "authentication" || failure?.reason === "permission"
        ? gt("ntpo on {host} did not accept this device", { host })
        : gt("ntpo on {host} did not answer", { host });
  }
}

export const SESSION_ENDED_STEP = "Reload this page, then pair this browser again.";

function steps(
  host: string,
  located: Located,
  failure: ConnectionAttemptError | null,
  gt: FleetText,
): string[] {
  const checkHost = gt("On {host}, check Settings > Connections.", { host });
  switch (located.cause) {
    case "offline":
      return [gt("Connect this device to the internet. ntpo reconnects on its own.")];
    case "session_pending":
      return [
        gt("Wait a moment. ntpo retries on its own."),
        gt("If it keeps waiting, reload or restart ntpo on this device."),
      ];
    case "outdated":
      return [gt("Update ntpo on {host}.", { host })];
    case "clock_skew":
      return [
        gt("Turn on automatic date and time on this device and on {host}, then retry.", { host }),
      ];
    case "not_linked":
      return [
        gt("Check that this device is signed in to the same ntpo Connect account as the host."),
        gt("On {host}, open Settings > Connections and turn ntpo Connect on.", { host }),
      ];
    case "tunnel_pending":
      return [gt("Wait a minute. ntpo retries on its own."), checkHost];
    case "relay_error":
      return [
        gt("Wait a few minutes. ntpo retries on its own."),
        gt("If it keeps failing, copy the diagnostics and report it."),
      ];
    case "tunnel_not_enabled":
      return [gt("On {host}, open Settings > Connections and turn ntpo Connect on.", { host })];
    case "released":
    case "tunnel_down":
      return [
        gt("Make sure {host} is awake and ntpo is running on it.", { host }),
        checkHost,
        gt(
          "A VPN or Tailscale exit node on {host} can block the tunnel (port 7844). Turn it off or allow the tunnel.",
          { host },
        ),
      ];
    case "origin_unreachable":
    case "invalid_response":
      return [gt("Open or restart ntpo on {host}.", { host }), checkHost];

    case "dns":
    case "tls":
    case "refused":
    case "timeout":
    case "unknown":
      return [gt("Make sure {host} is awake and online.", { host }), checkHost];
    case null:
      break;
  }
  switch (located.hop) {
    case "device":
      return [
        gt("Restart ntpo on this device."),
        gt("If it keeps failing, remove {host} from this device and add it again.", { host }),
      ];
    case "relay":
      return failure?.reason === "authentication"
        ? [gt("Sign out of ntpo Connect and sign in again.")]
        : [
            gt("Check this device's internet connection."),
            gt("A VPN, firewall, or ad blocker on this device can block ntpo Connect."),
          ];
    case "tunnel":
      return failure?.reason === "network" ||
        failure?.reason === "transport" ||
        failure?.reason === "timeout"
        ? [
            gt("A VPN, firewall, or DNS filter on this device can block the tunnel."),
            gt("Try another network, or add a direct route such as a Tailscale address."),
          ]
        : [gt("Make sure {host} is awake and online.", { host }), checkHost];
    case "server":
      return failure?._tag === "ConnectionBlockedError" && failure.sessionEnded === true
        ? [gt(SESSION_ENDED_STEP)]
        : [
            gt("Make sure ntpo is running on {host}.", { host }),
            gt("Retry. If it keeps failing, copy the diagnostics."),
          ];
  }
}

function helpSection(
  located: Located,
  failure: ConnectionAttemptError | null,
): NtpoConnectTroubleshootingSection {
  switch (located.cause) {
    case "offline":
      return "this-device-cant-reach-t3-connect";
    case "outdated":
      return "the-host-runs-an-older-t3-code";
    case "clock_skew":
      return "the-clock-is-off";
    case "session_pending":
    case "not_linked":
    case "tunnel_not_enabled":
      return "sign-in-account-or-link-problems";
    case "relay_error":
      return "t3-connect-returned-an-error";
    case "released":
    case "tunnel_down":
    case "tunnel_pending":
      return "the-hosts-tunnel-is-offline";
    case "origin_unreachable":
    case "invalid_response":
      return "the-tunnel-works-but-t3-code-does-not-answer";
    case "dns":
    case "tls":
    case "refused":
    case "timeout":
    case "unknown":
      return "the-t3-connect-address-does-not-resolve-or-answer";
    case null:
      break;
  }
  const onThisDevice =
    failure?.reason === "network" ||
    failure?.reason === "transport" ||
    failure?.reason === "timeout";
  switch (located.hop) {
    case "device":
      return "this-device-cant-reach-t3-connect";
    case "relay":
      return failure?.reason === "authentication"
        ? "sign-in-account-or-link-problems"
        : "this-device-cant-reach-t3-connect";
    case "tunnel":
      return onThisDevice ? "this-device-cant-reach-t3-connect" : "the-hosts-tunnel-is-offline";
    case "server":
      return failure?.reason === "authentication" || failure?.reason === "permission"
        ? "sign-in-account-or-link-problems"
        : "the-tunnel-works-but-t3-code-does-not-answer";
  }
}

const HOP_ORDER = {
  relay: ["device", "relay", "tunnel", "server"],
  direct: ["device", "server"],
} as const;

function hopLabel(hop: ConnectionHop, host: string, gt: FleetText): string {
  switch (hop) {
    case "device":
      return gt("This device");
    case "relay":
      return "ntpo Connect";
    case "tunnel":
      return gt("{host} tunnel", { host });
    case "server":
      return gt("ntpo on {host}", { host });
  }
}

type DiagnosisContent = Omit<ConnectionDiagnosis, "diagnosticsText">;

function diagnosisContent(input: ConnectionDiagnosisInput, gt: FleetText): DiagnosisContent | null {
  const located = locate(input);
  if (located === null) return null;
  const host = input.hostLabel;
  const failure = input.state.lastFailure;
  const relayPath =
    located.hop === "relay" ||
    located.hop === "tunnel" ||
    (failure === null && input.relayStatus?.status === "offline") ||
    (failure?.via ?? input.via) === "relay";
  const order: ReadonlyArray<ConnectionHop> = HOP_ORDER[relayPath ? "relay" : "direct"];
  const failedIndex = order.indexOf(located.hop);
  const hops = order.map((hop, index): ConnectionDiagnosisHop => ({
    hop,
    label: hopLabel(hop, host, gt),
    result:
      index === failedIndex
        ? "failed"
        : index < failedIndex && located.guessed !== true
          ? "ok"
          : "unchecked",
  }));

  const httpStatus = failure !== null ? failure.httpStatus : input.relayStatus?.endpointStatus;
  const facts: Array<readonly [string, string]> = [];
  const add = (label: string, value: string | number | null | undefined) => {
    if (value !== null && value !== undefined && value !== "") facts.push([label, String(value)]);
  };
  add(gt("Cause"), located.cause ?? failure?.reason);
  add(gt("HTTP status"), httpStatus);
  add(gt("Attempts"), input.state.attempt > 0 ? input.state.attempt : null);
  add(
    gt("Next retry"),
    input.state.retryAt === null
      ? null
      : DateTime.formatIso(DateTime.makeUnsafe(input.state.retryAt)),
  );
  add(gt("Route"), relayPath ? "ntpo Connect" : gt("Direct"));
  add(gt("App version"), input.clientVersion);
  add(gt("Host version"), input.serverVersion);
  add(gt("Error"), failure?.detail);
  add(gt("Trace ID"), failure?.traceId);

  return {
    headline: headline(host, located, failure, gt),
    hops,
    steps: steps(host, located, failure, gt),
    facts,
    moreInfoUrl:
      relayPath || located.cause === "session_pending"
        ? ntpoConnectTroubleshootingUrl(helpSection(located, failure))
        : null,
  };
}

const HOP_MARK = { ok: "ok", failed: "FAILED", unchecked: "not checked" } as const;

function diagnosisText(hostLabel: string, diagnosis: DiagnosisContent): string {
  return [
    `ntpo connection to ${hostLabel}: ${diagnosis.headline}`,
    "",
    ...diagnosis.hops.map((hop) => `${hop.label}: ${HOP_MARK[hop.result]}`),
    "",
    ...diagnosis.facts.map(([label, value]) => `${label}: ${value}`),
    ...(diagnosis.moreInfoUrl ? ["", `More info: ${diagnosis.moreInfoUrl}`] : []),
  ].join("\n");
}

/** What failed and what to try, in the language `gt` renders. */
export function presentConnectionDiagnosis(
  input: ConnectionDiagnosisInput,
  gt: FleetText = englishFleetText,
): ConnectionDiagnosis | null {
  const content = diagnosisContent(input, gt);
  const english = diagnosisContent(input, englishFleetText);
  if (content === null || english === null) return null;
  return { ...content, diagnosticsText: diagnosisText(input.hostLabel, english) };
}
