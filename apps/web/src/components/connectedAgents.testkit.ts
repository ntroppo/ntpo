import { ProviderDriverKind, ProviderInstanceId, type ServerProvider } from "@ntpo/contracts";
import { Atom } from "effect/reactivity";

export function agentProvider(
  driver: string,
  overrides: Partial<ServerProvider> = {},
): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(driver),
    driver: ProviderDriverKind.make(driver),
    enabled: true,
    installed: true,
    version: "1.0.0",
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-01-01T00:00:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
    ...overrides,
  };
}

/** The real server state, with the agents each machine reports. Null is a machine still loading. */
export function serverStateWithAgents<T extends { readonly serverEnvironment: object }>(
  actual: T,
  driversOf: (environmentId: string) => ReadonlyArray<string> | null,
) {
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      providersValueAtom: Atom.family((environmentId: string) =>
        Atom.make(() => driversOf(environmentId)?.map((driver) => agentProvider(driver)) ?? null),
      ),
    },
  };
}
