import type { EnvironmentId, RuntimeRequestId, ThreadId } from "@ntpo/contracts";
import { useSyncExternalStore } from "react";

export interface AllowBlockScope {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly requestId: RuntimeRequestId;
}

const holds = new Map<string, Map<symbol, boolean>>();
const listeners = new Set<() => void>();

const scopeKey = (scope: AllowBlockScope) =>
  JSON.stringify([scope.environmentId, scope.threadId, scope.requestId]);

function notify() {
  for (const listener of listeners) listener();
}

export function holdAllowBlock(scope: AllowBlockScope, blocked: boolean): () => void {
  const key = scopeKey(scope);
  const token = Symbol(key);
  const owners = holds.get(key) ?? new Map<symbol, boolean>();
  owners.set(token, blocked);
  holds.set(key, owners);
  notify();
  return () => {
    owners.delete(token);
    if (owners.size === 0 && holds.get(key) === owners) holds.delete(key);
    notify();
  };
}

function blockedAt(key: string): boolean {
  const owners = holds.get(key);
  if (owners === undefined || owners.size === 0) return true;
  for (const blocked of owners.values()) if (blocked) return true;
  return false;
}

export function isAllowBlocked(scope: AllowBlockScope): boolean {
  return blockedAt(scopeKey(scope));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useAllowBlocked(scope: AllowBlockScope): boolean {
  const key = scopeKey(scope);
  const read = () => blockedAt(key);
  return useSyncExternalStore(subscribe, read, read);
}
