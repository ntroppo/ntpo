import { scopeThreadRef, scopedThreadKey } from "@ntpo/client-runtime/environment";
import { type EnvironmentId, type ThreadId } from "@ntpo/contracts";

type Keyed = { readonly environmentId: EnvironmentId; readonly id: ThreadId };

const keyOf = (thread: Keyed) => scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

/** The list without ntpo bot's observation threads; `hidden` is empty once the user shows them. */
export function withoutBotThreads<T extends Keyed>(
  threads: readonly T[],
  hidden: ReadonlySet<string>,
): readonly T[] {
  return hidden.size === 0 ? threads : threads.filter((thread) => !hidden.has(keyOf(thread)));
}
