import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { useContext } from "react";
import { Atom } from "effect/reactivity";
import type { ResearchActionState } from "../context";
import type { ResearchResult } from "../client";

const actionState = Atom.family((_scope: string) =>
  Atom.make<ResearchActionState>({ pending: false, failure: null }),
);

// Both surfaces use the same registry. Take the lock before yielding to the RPC.
export function useSharedAction(scope: string) {
  const registry = useContext(RegistryContext);
  const state = actionState(scope);
  const current = useAtomValue(state);
  const run = async <A>(
    task: () => Promise<ResearchResult<A>>,
    after?: (result: ResearchResult<A>) => Promise<unknown>,
  ) => {
    if (registry.get(state).pending) return null;
    registry.set(state, { pending: true, failure: null });
    let failure: ResearchActionState["failure"] = null;
    try {
      const result = await task();
      if (!result.ok && result.failure.kind !== "interrupted") failure = result.failure;
      await after?.(result);
      return result;
    } finally {
      registry.set(state, { pending: false, failure });
    }
  };
  return { ...current, run };
}
