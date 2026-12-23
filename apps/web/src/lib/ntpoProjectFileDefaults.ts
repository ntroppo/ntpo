import { NTPO_PROJECT_FILE_NAME, type EnvironmentId, type NtpoProjectFile } from "@ntpo/contracts";
import { parseNtpoProjectFile } from "@ntpo/shared/ntpoProjectFile";
import { executeAtomQuery } from "@ntpo/client-runtime/state/runtime";

import {
  getProjectFileQueryAtom,
  resolveProjectFileQueryData,
} from "~/components/files/projectFilesQueryState";
import { appAtomRegistry } from "~/rpc/atomRegistry";

export type NtpoProjectFileLookup =
  | { readonly known: true; readonly file: NtpoProjectFile | null }
  | { readonly known: false };

interface InFlightProjectFileLoad {
  readonly promise: Promise<NtpoProjectFileLookup>;
  readonly controller: AbortController;
  activeWaiters: number;
}

const UNKNOWN: NtpoProjectFileLookup = { known: false };
// The last known contents per project, kept for the session so opening a new thread never waits
// for a file read. Every load refreshes it.
const lastKnownFiles = new Map<string, NtpoProjectFile | null>();
const loadsInFlight = new Map<string, InFlightProjectFileLoad>();
// A prefetch only warms the cache; it gives up instead of holding a mounted query while an
// environment stays unreachable.
const PREFETCH_TIMEOUT_MS = 15_000;

function projectFileKey(environmentId: EnvironmentId, workspaceRoot: string): string {
  return JSON.stringify([environmentId, workspaceRoot]);
}

export function clearNtpoProjectFileDefaultsForTests(): void {
  for (const entry of loadsInFlight.values()) entry.controller.abort();
  lastKnownFiles.clear();
  loadsInFlight.clear();
}

/** The last known project file, read synchronously so a new-thread request can open at once. */
export function peekNtpoProjectFile(
  environmentId: EnvironmentId,
  workspaceRoot: string,
): NtpoProjectFileLookup {
  const key = projectFileKey(environmentId, workspaceRoot);
  return lastKnownFiles.has(key) ? { known: true, file: lastKnownFiles.get(key) ?? null } : UNKNOWN;
}

/**
 * Read and decode the project's checked-in file, and remember the answer for
 * `peekNtpoProjectFile`. Optimistic in-app writes overlay the query result, matching what
 * `useProjectFileQuery` renders. Truncated or invalid files resolve to `file: null`; a read that
 * failed for another reason, or was aborted, resolves to unknown and leaves the cache alone.
 */
export function loadNtpoProjectFile(
  environmentId: EnvironmentId,
  workspaceRoot: string,
  options: { readonly signal?: AbortSignal } = {},
): Promise<NtpoProjectFileLookup> {
  if (options.signal?.aborted) return Promise.resolve(UNKNOWN);
  const key = projectFileKey(environmentId, workspaceRoot);
  let entry = loadsInFlight.get(key);
  if (!entry) {
    const controller = new AbortController();
    const read = async () => {
      const result = await executeAtomQuery(
        appAtomRegistry,
        getProjectFileQueryAtom(environmentId, workspaceRoot, NTPO_PROJECT_FILE_NAME),
        {
          reportDefect: false,
          reportFailure: false,
          signal: controller.signal,
        },
      );
      return resolveProjectFileQueryData(
        environmentId,
        workspaceRoot,
        NTPO_PROJECT_FILE_NAME,
        result._tag === "Success" ? result.value : null,
      );
    };
    const promise = (async (): Promise<NtpoProjectFileLookup> => {
      const data = await read();
      if (controller.signal.aborted) return UNKNOWN;
      const lookup: NtpoProjectFileLookup =
        data === null
          ? UNKNOWN
          : {
              known: true,
              file:
                data.exists === false || data.truncated
                  ? null
                  : parseNtpoProjectFile(data.contents),
            };
      if (lookup.known) lastKnownFiles.set(key, lookup.file);
      return lookup;
    })().finally(() => {
      if (loadsInFlight.get(key) === activeEntry) loadsInFlight.delete(key);
    });
    const activeEntry: InFlightProjectFileLoad = { promise, controller, activeWaiters: 0 };
    entry = activeEntry;
    loadsInFlight.set(key, entry);
  }
  const activeEntry = entry;
  activeEntry.activeWaiters += 1;
  const signal = options.signal;
  if (!signal) {
    return activeEntry.promise.finally(() => {
      activeEntry.activeWaiters -= 1;
    });
  }
  return new Promise<NtpoProjectFileLookup>((resolve) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      activeEntry.activeWaiters -= 1;
      if (activeEntry.activeWaiters === 0) {
        activeEntry.controller.abort();
        if (loadsInFlight.get(key) === activeEntry) loadsInFlight.delete(key);
      }
      resolve(UNKNOWN);
    };
    const onResolve = (value: NtpoProjectFileLookup) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      activeEntry.activeWaiters -= 1;
      resolve(value);
    };
    signal.addEventListener("abort", onAbort, { once: true });
    void activeEntry.promise.then(onResolve, () => onResolve(UNKNOWN));
  });
}

/** Warm `peekNtpoProjectFile` for projects the user is about to choose between. */
export function prefetchNtpoProjectFiles(
  projects: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly workspaceRoot: string;
  }>,
): void {
  for (const project of projects) {
    if (project.workspaceRoot === "") continue;
    if (peekNtpoProjectFile(project.environmentId, project.workspaceRoot).known) continue;
    void loadNtpoProjectFile(project.environmentId, project.workspaceRoot, {
      signal: AbortSignal.timeout(PREFETCH_TIMEOUT_MS),
    });
  }
}
