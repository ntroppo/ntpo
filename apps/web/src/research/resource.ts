import type { ResearchFailure, ResearchResult } from "./client";

export interface ResourceState<A> {
  readonly value: A | null;
  readonly failure: ResearchFailure | null;
  readonly loading: boolean;
}

export interface Resource<A> {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => ResourceState<A>;
  readonly refresh: () => Promise<ResearchResult<A>>;
  readonly set: (value: A) => void;
}

export interface RequestGate {
  readonly begin: () => number;
  readonly isCurrent: (id: number) => boolean;
  readonly invalidate: () => void;
}

export function createRequestGate(): RequestGate {
  let latest = 0;
  return {
    begin: () => ++latest,
    isCurrent: (id) => id === latest,
    invalidate: () => {
      latest += 1;
    },
  };
}

const INITIAL: ResourceState<never> = { value: null, failure: null, loading: false };

export function createResource<A>(load: () => Promise<ResearchResult<A>>): Resource<A> {
  let state: ResourceState<A> = INITIAL;
  let started = false;
  const gate = createRequestGate();
  const listeners = new Set<() => void>();
  const emit = (next: ResourceState<A>) => {
    state = next;
    for (const listener of listeners) listener();
  };
  const refresh = async (): Promise<ResearchResult<A>> => {
    const id = gate.begin();
    started = true;
    emit({ ...state, loading: true });
    const result = await load();
    if (!gate.isCurrent(id)) return result;
    if (result.ok) emit({ value: result.value, failure: null, loading: false });
    else if (result.failure.kind === "interrupted") emit({ ...state, loading: false });
    else emit({ ...state, failure: result.failure, loading: false });
    return result;
  };
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      if (!started) void refresh();
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => state,
    refresh,
    set: (value) => {
      gate.invalidate();
      started = true;
      emit({ value, failure: null, loading: false });
    },
  };
}

const MAX_RESOURCES_PER_OWNER = 64;
const owners = new WeakMap<object, Map<string, Resource<unknown>>>();

export function resourceFor<A>(
  owner: object,
  key: string,
  load: () => Promise<ResearchResult<A>>,
): Resource<A> {
  let byKey = owners.get(owner);
  if (byKey === undefined) {
    byKey = new Map();
    owners.set(owner, byKey);
  }
  const existing = byKey.get(key);
  if (existing !== undefined) {
    byKey.delete(key);
    byKey.set(key, existing);
    return existing as Resource<A>;
  }
  const created = createResource(load);
  byKey.set(key, created as Resource<unknown>);
  if (byKey.size > MAX_RESOURCES_PER_OWNER) {
    const oldest = byKey.keys().next().value;
    if (oldest !== undefined) byKey.delete(oldest);
  }
  return created;
}

const sharedTasks = new WeakMap<object, Map<string, { holders: number; stop: () => void }>>();

export function holdSharedTask(owner: object, key: string, start: () => () => void): () => void {
  let byKey = sharedTasks.get(owner);
  if (byKey === undefined) {
    byKey = new Map();
    sharedTasks.set(owner, byKey);
  }
  const tasks = byKey;
  const task = tasks.get(key) ?? { holders: 0, stop: start() };
  task.holders += 1;
  tasks.set(key, task);
  return () => {
    task.holders -= 1;
    if (task.holders > 0) return;
    tasks.delete(key);
    task.stop();
  };
}

export function peekResource(owner: object, key: string): Resource<unknown> | undefined {
  return owners.get(owner)?.get(key);
}

export function refreshResources(owner: object, keyPrefix: string): Promise<unknown> {
  const byKey = owners.get(owner);
  if (byKey === undefined) return Promise.resolve();
  return Promise.all(
    [...byKey.entries()]
      .filter(([key]) => key.startsWith(keyPrefix))
      .map(([, resource]) => resource.refresh()),
  );
}
