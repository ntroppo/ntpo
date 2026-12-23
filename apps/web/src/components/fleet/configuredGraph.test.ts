import { EnvironmentId, type DesktopDiscoveredSshHost } from "@ntpo/contracts";
import { buildFleet } from "@ntpo/client-runtime/state/fleet";
import { expect, it } from "vite-plus/test";
import { configuredGraph, isConfigHost } from "./configuredGraph";

it("shows SSH config entries without counting them as online or duplicating a saved connection", () => {
  const id = EnvironmentId.make("desktop");
  const environments = [
    { environmentId: id, label: "Local", sshAliases: [] },
    { environmentId: EnvironmentId.make("lab"), label: "Lab", sshAliases: ["already-saved"] },
  ];
  const snapshot = buildFleet({ primaryEnvironmentId: id, environments, shells: [], remote: [] });
  const host = (
    alias: string,
    source: DesktopDiscoveredSshHost["source"] = "ssh-config",
  ): DesktopDiscoveredSshHost => ({ alias, source, hostname: alias, username: null, port: null });
  const next = configuredGraph(
    snapshot,
    [host("already-saved"), host("new-host"), host("new-host"), host("other", "known-hosts")],
    environments,
    id,
  );
  expect(next.machines.filter(isConfigHost).map((m) => m.label)).toEqual(["new-host"]);
  expect(next.totals).toEqual(snapshot.totals);
  expect(configuredGraph(snapshot, [], environments, id)).toBe(snapshot);
  expect(configuredGraph(snapshot, [host("other")], environments, null)).toBe(snapshot);
});
