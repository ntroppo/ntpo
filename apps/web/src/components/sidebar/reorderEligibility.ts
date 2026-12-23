import type { EnvironmentServerConfig } from "@ntpo/client-runtime/connection";
import type { EnvironmentId, ThreadId } from "@ntpo/contracts";

export function resolveSidebarReorderableThreadKeys(_input: {
  readonly threads: ReadonlyArray<{ environmentId: EnvironmentId; id: ThreadId }>;
  readonly serverConfigs: ReadonlyMap<EnvironmentId, Pick<EnvironmentServerConfig, "environment">>;
  readonly connectedEnvironmentIds: readonly EnvironmentId[];
}) {
  return {
    draggableThreadKeys: new Set<string>(),
    activeReorderableThreadKeys: new Set<string>(),
  };
}
