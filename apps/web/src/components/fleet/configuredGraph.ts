import type { DesktopDiscoveredSshHost, EnvironmentId } from "@ntpo/contracts";
import type {
  FleetEnvironment,
  FleetMachine,
  FleetSnapshot,
} from "@ntpo/client-runtime/state/fleet";

export const configHostId = (alias: string) => "ssh-config:" + alias;
export const isConfigHost = (machine: Pick<FleetMachine, "id">) =>
  machine.id.startsWith("ssh-config:");

export function configuredGraph(
  snapshot: FleetSnapshot,
  hosts: readonly DesktopDiscoveredSshHost[] | null,
  environments: readonly FleetEnvironment[],
  primary: EnvironmentId | null,
) {
  if (!hosts?.length || !primary) return snapshot;
  const known = new Set(environments.flatMap((e) => e.sshAliases));
  for (const m of snapshot.machines) {
    if (m.sshHost?.via === primary) known.add(m.sshHost.alias);
    for (const r of m.reportedAliases) if (r.via === primary) known.add(r.alias);
  }
  const extra: FleetMachine[] = [];
  for (const { alias, source } of hosts) {
    if (source !== "ssh-config" || known.has(alias)) continue;
    known.add(alias);
    const route = { via: primary, alias };
    extra.push({
      id: configHostId(alias),
      label: alias,
      kind: "ssh",
      subtitle: "SSH",
      environmentId: null,
      sshHost: route,
      reportedAliases: [route],
      answering: false,
      boat: null,
      os: null,
      machineKind: null,
      running: 0,
      attention: 0,
      reported: 0,
      agents: [],
    });
  }
  return extra.length ? { ...snapshot, machines: [...snapshot.machines, ...extra] } : snapshot;
}
