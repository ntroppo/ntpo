import * as Schema from "effect/Schema";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { desktopSshHostsStateAtom } from "./desktopSshHosts";
import { useEnvironmentQuery } from "./query";

// Only explicitly registered aliases can travel. Each computer resolves them against its own SSH config.
export const registeredAliasesKey = "ntpo:registered-ssh-aliases:v1";
export const autoConnectSshDevicesKey = "ntpo:auto-connect-ssh-devices:v1";
export const aliasesSchema = Schema.Array(Schema.String);
export function useRegisteredAliases() {
  return useLocalStorage(registeredAliasesKey, [], aliasesSchema);
}
export function useAutoConnectSshDevices() {
  return useLocalStorage(autoConnectSshDevicesKey, true, Schema.Boolean);
}
export function useRegisteredSshHosts(saved: readonly string[], active = true) {
  const [aliases, save] = useRegisteredAliases();
  const enabled = active && !!window.desktopBridge?.discoverSshHosts;
  const visible = new Set([...aliases, ...saved]);
  const query = useEnvironmentQuery(enabled && visible.size ? desktopSshHostsStateAtom : null);
  return {
    enabled,
    aliases,
    save,
    refresh: query.refresh,
    error: query.error,
    isPending: query.isPending,
    data:
      query.data?.filter((host) => host.source === "ssh-config" && visible.has(host.alias)) ?? null,
  };
}
