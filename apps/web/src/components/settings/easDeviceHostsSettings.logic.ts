import { englishFleetText, type FleetText } from "@ntpo/client-runtime/state/fleet-text";
import {
  EasDeviceHostConfig,
  type EasDeviceHostConfig as EasDeviceHostConfigType,
} from "@ntpo/contracts";
import * as Schema from "effect/Schema";

export const parseEasDeviceHostDraft = Schema.decodeUnknownOption(EasDeviceHostConfig);

export const newEasDeviceHost = (id: string): EasDeviceHostConfigType => ({
  kind: "eas",
  id,
  label: "Expo Simulators",
  accessToken: "",
  maxSessionMinutes: 30,
  idleMinutes: 10,
  maxConcurrentSessions: 2,
});

/** Adds, replaces, or removes one Expo host. */
export function updateEasDeviceHosts(
  hosts: ReadonlyArray<EasDeviceHostConfigType>,
  host: EasDeviceHostConfigType,
  remove: boolean,
): ReadonlyArray<EasDeviceHostConfigType> {
  if (remove) return hosts.filter((candidate) => candidate.id !== host.id);
  return hosts.some((candidate) => candidate.id === host.id)
    ? hosts.map((candidate) => (candidate.id === host.id ? host : candidate))
    : [...hosts, host];
}

export function easSessionLimits(host: EasDeviceHostConfigType, gt: FleetText = englishFleetText) {
  const limits = { minutes: host.maxSessionMinutes, idle: host.idleMinutes };
  return host.maxConcurrentSessions === 1
    ? gt("Up to 1 session at once, stopped after {minutes} min or {idle} idle min", limits)
    : gt("Up to {count} sessions at once, each stopped after {minutes} min or {idle} idle min", {
        ...limits,
        count: host.maxConcurrentSessions,
      });
}
