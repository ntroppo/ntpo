import { useStableCallback } from "~/hooks/useStableCallback";
import type { ProjectId, ResearchReportId } from "@ntpo/contracts";
import { useContext, useSyncExternalStore } from "react";

import { ReadingScope, readPosition, writePosition } from "../shell/readingPosition";
import { useResearch } from "../context";

interface SelectionStore {
  readonly selected: Map<string, ResearchReportId>;
  readonly listeners: Set<() => void>;
}

const stores = new WeakMap<object, SelectionStore>();

function storeFor(owner: object): SelectionStore {
  let store = stores.get(owner);
  if (store === undefined) {
    store = { selected: new Map(), listeners: new Set() };
    stores.set(owner, store);
  }
  return store;
}

export function useReportSelection(
  projectId: ProjectId,
): readonly [ResearchReportId | null, (reportId: ResearchReportId) => void] {
  const { calls } = useResearch();
  const store = storeFor(calls);
  const scope = useContext(ReadingScope);
  const key = scope ? "report:" + scope : projectId;
  const subscribe = (listener: () => void) => {
    store.listeners.add(listener);
    return () => {
      store.listeners.delete(listener);
    };
  };
  const read = () =>
    store.selected.get(key) ?? (scope ? (readPosition(key) as ResearchReportId | null) : null);
  const selected = useSyncExternalStore(subscribe, read, read);
  const select = useStableCallback((reportId: ResearchReportId) => {
    store.selected.set(key, reportId);
    if (scope) writePosition(key, reportId);
    for (const listener of store.listeners) listener();
  });
  return [selected, select];
}
