import {
  type AtomCommand,
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@ntpo/client-runtime/state/runtime";
import type { EnvironmentId } from "@ntpo/contracts";
import { Atom, type AtomRegistry } from "effect/reactivity";

import {
  classifyResearchFailure,
  type ResearchClient,
  type ResearchInput,
  type ResearchMethod,
  type ResearchOutput,
  type ResearchPermissions,
  type ResearchResult,
} from "./client";
import { RESEARCH_METHODS, researchRpc } from "./rpc";

type MethodCommand<M extends ResearchMethod> = AtomCommand<
  { readonly environmentId: EnvironmentId; readonly input: ResearchInput<M> },
  ResearchOutput<M>,
  unknown
>;

function callMethod<M extends ResearchMethod>(
  registry: AtomRegistry.AtomRegistry,
  environmentId: EnvironmentId,
  method: M,
) {
  const command = researchRpc[method] as unknown as MethodCommand<M>;
  return async (input: ResearchInput<M>): Promise<ResearchResult<ResearchOutput<M>>> => {
    const result = await runAtomCommand(
      registry,
      command,
      { environmentId, input },
      { label: command.label, reportFailure: false },
    );
    if (result._tag === "Success") return { ok: true, value: result.value };
    if (isAtomCommandInterrupted(result)) return { ok: false, failure: { kind: "interrupted" } };
    return { ok: false, failure: classifyResearchFailure(squashAtomCommandFailure(result)) };
  };
}

const clients = new WeakMap<AtomRegistry.AtomRegistry, Map<EnvironmentId, ResearchClient>>();

export function environmentResearchClient(
  registry: AtomRegistry.AtomRegistry,
  environmentId: EnvironmentId,
): ResearchClient {
  let byEnvironment = clients.get(registry);
  if (byEnvironment === undefined) {
    byEnvironment = new Map();
    clients.set(registry, byEnvironment);
  }
  const existing = byEnvironment.get(environmentId);
  if (existing !== undefined) return existing;
  const client = Object.fromEntries(
    RESEARCH_METHODS.map((method) => [method, callMethod(registry, environmentId, method)]),
  ) as unknown as ResearchClient;
  byEnvironment.set(environmentId, client);
  return client;
}

export const researchPermissionsAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make(
    (get): ResearchPermissions =>
      Object.fromEntries(
        RESEARCH_METHODS.map((method) => [
          method,
          get(researchRpc[method].permissionAtom(environmentId)),
        ]),
      ) as Record<ResearchMethod, boolean>,
  ),
);
