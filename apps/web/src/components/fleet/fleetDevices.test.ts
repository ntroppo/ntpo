import { EnvironmentId, type DesktopDiscoveredSshHost } from "@ntpo/contracts";
import { buildFleet, summarizeFleet } from "@ntpo/client-runtime/state/fleet";
import { expect, it } from "vite-plus/test";
import { sidebarDevices } from "./fleetDevices";
import { groupFleetExperiments } from "./groupFleetExperiments";

it("merges configured routes under their connected owner and restores them after disconnect", () => {
  const primary = EnvironmentId.make("primary");
  const local = { environmentId: primary, label: "Desktop", sshAliases: [] };
  const gpu = {
    environmentId: EnvironmentId.make("gpu"),
    machineId: "gpu",
    label: "GPU",
    sshAliases: ["lab-a"],
  };
  const other = {
    ...gpu,
    environmentId: EnvironmentId.make("other"),
    sshAliases: ["lab-b", "lab-a"],
  };
  const config: DesktopDiscoveredSshHost[] = ["lab-a", "lab-b", "lab-b"].map((alias) => ({
    alias,
    hostname: alias,
    username: null,
    port: null,
    source: "ssh-config",
  }));
  const connected = [local, gpu, other];
  const devices = sidebarDevices(
    summarizeFleet([], connected, primary).machines,
    connected,
    primary,
    config,
  );
  expect(devices.map((d) => [d.label, d.aliases])).toEqual([
    ["Desktop", []],
    ["GPU", ["lab-a", "lab-b"]],
  ]);
  const offline = sidebarDevices(
    summarizeFleet([], [local], primary).machines,
    [local],
    primary,
    config,
  );
  expect(offline.map((d) => [d.label, !!d.machine])).toEqual([
    ["Desktop", true],
    ["lab-a", false],
    ["lab-b", false],
  ]);
});

it("keeps SSH devices visible before the primary environment is ready", () => {
  const snapshot = buildFleet({
    primaryEnvironmentId: null,
    environments: [],
    shells: [],
    remote: [],
  });
  const hosts = groupFleetExperiments(snapshot, [], null, [], false, new Set(["lab"]));
  expect(hosts.map((h) => h.label)).toEqual(["lab"]);
  expect(snapshot.totals.machines).toBe(0);
});
