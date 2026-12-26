import { scopeThreadRef, scopedThreadKey } from "@ntpo/client-runtime/environment";
import type { FleetEnvironment } from "@ntpo/client-runtime/state/fleet";
import type { EnvironmentThreadShell } from "@ntpo/client-runtime/state/shell";
import {
  type EnvironmentId,
  isNtpoBotConversationThreadId,
  type ScopedThreadRef,
} from "@ntpo/contracts";

/** The switcher draws every row it holds, so a long history shows its most recent part. */
const MAX_THREADS_PER_SERVER = 30;

export interface SplitThread {
  readonly key: string;
  readonly ref: ScopedThreadRef;
  readonly shell: EnvironmentThreadShell;
}

export interface SplitServer {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly threads: ReadonlyArray<SplitThread>;
}

/** A bot conversation has its own view, so the split never offers it. */
export const isSplitThread = (shell: Pick<EnvironmentThreadShell, "id">) =>
  !isNtpoBotConversationThreadId(shell.id);

const splitThread = (shell: EnvironmentThreadShell): SplitThread => {
  const ref = scopeThreadRef(shell.environmentId, shell.id);
  return { key: scopedThreadKey(ref), ref, shell };
};

const byRecency = (left: SplitThread, right: SplitThread) =>
  Date.parse(right.shell.updatedAt) - Date.parse(left.shell.updatedAt);

/** What the split opens on: open tabs in tab order, then recent threads on connected servers. */
export function splitCandidates(input: {
  readonly shells: ReadonlyArray<EnvironmentThreadShell>;
  readonly openThreadKeys: ReadonlyArray<string>;
  readonly environments: ReadonlyArray<FleetEnvironment>;
}): ReadonlyArray<ScopedThreadRef> {
  const offline = new Set(
    input.environments.flatMap((environment) =>
      environment.connected === false ? [environment.environmentId] : [],
    ),
  );
  const threads = input.shells
    .filter((shell) => isSplitThread(shell) && !offline.has(shell.environmentId))
    .map(splitThread)
    .toSorted(byRecency);
  const byKey = new Map(threads.map((thread) => [thread.key, thread]));
  const open = [...new Set(input.openThreadKeys)].flatMap((key) => byKey.get(key) ?? []);
  const openKeys = new Set(open.map((thread) => thread.key));
  return [...open, ...threads.filter((thread) => !openKeys.has(thread.key))].map(
    (thread) => thread.ref,
  );
}

/** The switcher's rows by connected server. The shown thread stays listed whatever its server says. */
export function splitServers(input: {
  readonly shells: ReadonlyArray<EnvironmentThreadShell>;
  readonly environments: ReadonlyArray<FleetEnvironment>;
  readonly mainThreadKey: string | null;
  readonly shownThreadKey: string;
}): ReadonlyArray<SplitServer> {
  const threads = input.shells
    .filter(isSplitThread)
    .map(splitThread)
    .filter((thread) => thread.key === input.shownThreadKey || thread.key !== input.mainThreadKey)
    .toSorted(byRecency);
  return input.environments.flatMap(({ environmentId, label, connected }) => {
    const own = threads.filter((thread) => thread.ref.environmentId === environmentId);
    const recent = connected === false ? [] : own.slice(0, MAX_THREADS_PER_SERVER);
    const shown = own.find((thread) => thread.key === input.shownThreadKey);
    const listed = shown && !recent.includes(shown) ? [...recent, shown] : recent;
    return listed.length === 0 ? [] : [{ environmentId, label, threads: listed }];
  });
}
