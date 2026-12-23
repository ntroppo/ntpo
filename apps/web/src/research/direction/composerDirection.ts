import type { EnvironmentId, ProjectId, ThreadId } from "@ntpo/contracts";
import type { AtomRegistry } from "effect/reactivity";

import { environmentResearchClient } from "../environmentClient";
import { researchRpc } from "../rpc";
import { confirmDirectionProof } from "./consentHost";

function canPreview(registry: AtomRegistry.AtomRegistry, environmentId: EnvironmentId): boolean {
  return registry.get(researchRpc.directionContextPreview.permissionAtom(environmentId)) === true;
}

export function directionProof(
  registry: AtomRegistry.AtomRegistry,
  environmentId: EnvironmentId,
  projectId: ProjectId,
): Promise<string | null | false> {
  if (!canPreview(registry, environmentId)) return Promise.resolve(null);
  return confirmDirectionProof(environmentResearchClient(registry, environmentId), projectId);
}

export async function threadDirectionProof(
  registry: AtomRegistry.AtomRegistry,
  environmentId: EnvironmentId,
  threadId: ThreadId,
): Promise<string | null | false> {
  if (!canPreview(registry, environmentId)) return null;
  const calls = environmentResearchClient(registry, environmentId);
  const context = await calls.threadContext({ threadId });
  if (!context.ok) return null;
  return confirmDirectionProof(calls, context.value.projectId);
}
