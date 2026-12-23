import type { DesktopDiscoveredSshHost, EnvironmentId } from "@ntpo/contracts";
import {
  fleetMachineOwners,
  type FleetEnvironment,
  type FleetSummary,
} from "@ntpo/client-runtime/state/fleet";
import { configHostId } from "./configuredGraph";
import { Atom } from "effect/reactivity";

// Keep local aliases out of URLs and persisted navigation history.
export const fleetView = Atom.make<{ panel: string; alias?: string }>({ panel: "ssh" }).pipe(
  Atom.keepAlive,
  Atom.withLabel("fleet:view"),
);

export function configuredAliases(hosts: readonly DesktopDiscoveredSshHost[] | null) {
  return new Set(hosts?.filter((h) => h.source === "ssh-config").map((h) => h.alias));
}

export function sidebarDevices(
  machines: FleetSummary["machines"],
  connected: readonly FleetEnvironment[],
  primary: EnvironmentId | null,
  hosts: readonly DesktopDiscoveredSshHost[] | null,
) {
  const remaining = configuredAliases(hosts);
  const byMachine = new Map<EnvironmentId, string[]>();
  const owners = fleetMachineOwners(connected, primary);
  for (const env of connected) {
    const id = owners.get(env.environmentId) ?? env.environmentId;
    for (const alias of env.sshAliases) {
      if (!remaining.delete(alias)) continue;
      const list = byMachine.get(id) ?? [];
      list.push(alias);
      byMachine.set(id, list);
    }
  }
  return [
    ...machines.map((machine) => ({
      key: machine.environmentId,
      label: machine.label,
      machine,
      aliases: byMachine.get(machine.environmentId) ?? [],
    })),
    ...Array.from(remaining, (alias) => ({
      key: configHostId(alias),
      label: alias,
      machine: null,
      aliases: [alias],
    })),
  ];
}
