import { RegistryContext, useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@ntpo/contracts";
import {
  createContext,
  type ReactNode,
  use,
  useContext,
  useState,
  useSyncExternalStore,
} from "react";

import type {
  ResearchClient,
  ResearchFailure,
  ResearchMethod,
  ResearchPermissions,
  ResearchResult,
} from "./client";
import { environmentResearchClient, researchPermissionsAtom } from "./environmentClient";
import { createRequestGate, refreshResources, resourceFor } from "./resource";

export const ResearchHost = createContext<string | undefined>(undefined);
interface ResearchContextValue {
  readonly calls: ResearchClient;
  readonly permissions: ResearchPermissions;
}

const ResearchContext = createContext<ResearchContextValue | null>(null);

export function ResearchProvider(props: {
  readonly calls: ResearchClient;
  readonly permissions: ResearchPermissions;
  readonly children: ReactNode;
}) {
  return (
    <ResearchContext value={{ calls: props.calls, permissions: props.permissions }}>
      {props.children}
    </ResearchContext>
  );
}

export function ResearchEnvironmentProvider(props: {
  readonly environmentId: EnvironmentId;
  readonly children: ReactNode;
}) {
  const registry = useContext(RegistryContext);
  const permissions = useAtomValue(researchPermissionsAtom(props.environmentId));
  return (
    <ResearchHost value={props.environmentId}>
      <ResearchProvider
        calls={environmentResearchClient(registry, props.environmentId)}
        permissions={permissions}
      >
        {props.children}
      </ResearchProvider>
    </ResearchHost>
  );
}

export function useResearch(): ResearchContextValue {
  const value = use(ResearchContext);
  if (value === null) throw new Error("Research views need a ResearchProvider.");
  return value;
}

export function useResearchCan(method: ResearchMethod): boolean {
  return useResearch().permissions[method];
}

const inactiveSubscription = () => () => {};
export function useResearchResource<A>(
  key: string,
  load: (calls: ResearchClient) => Promise<ResearchResult<A>>,
  enabled = true,
) {
  const { calls } = useResearch();
  const resource = resourceFor(calls, key, () => load(calls));
  const state = useSyncExternalStore(
    enabled ? resource.subscribe : inactiveSubscription,
    resource.getSnapshot,
    resource.getSnapshot,
  );
  return { ...state, refresh: resource.refresh, set: resource.set };
}

export function useRefreshResearch(): (keyPrefix: string) => Promise<unknown> {
  const { calls } = useResearch();
  return (keyPrefix) => refreshResources(calls, keyPrefix);
}

export interface ResearchActionState {
  readonly pending: boolean;
  readonly failure: ResearchFailure | null;
}

export function useResearchAction() {
  const [gate] = useState(createRequestGate);
  const [state, setState] = useState<ResearchActionState>({ pending: false, failure: null });
  const run = async <A,>(
    task: () => Promise<ResearchResult<A>>,
  ): Promise<ResearchResult<A> | null> => {
    const id = gate.begin();
    setState({ pending: true, failure: null });
    const result = await task();
    if (!gate.isCurrent(id)) return null;
    setState({
      pending: false,
      failure: result.ok || result.failure.kind === "interrupted" ? null : result.failure,
    });
    return result;
  };
  const clear = () => {
    gate.invalidate();
    setState({ pending: false, failure: null });
  };
  return { ...state, run, clear };
}
