import {
  PROVIDER_DISPLAY_NAMES,
  type EnvironmentId,
  type LocalApi,
  type ProviderDriverKind,
  type ProviderInstanceId,
} from "@ntpo/contracts";
import type { useGT } from "gt-react";

import { requestConfirmDialogWithCheckbox } from "../confirmDialog";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { environmentServerConfigsAtom } from "../state/server";

export function threadDeleteConfirmation(gt: ReturnType<typeof useGT>, title: string) {
  return [
    gt('Delete thread "{title}"?', { title }),
    gt("This permanently clears conversation history for this thread."),
  ].join("\n");
}

export function threadsDeleteConfirmation(gt: ReturnType<typeof useGT>, count: number) {
  return [
    gt("Delete {count, plural, one {# thread} other {# threads}}?", { count }),
    gt("This permanently clears conversation history for these threads."),
  ].join("\n");
}

export interface ThreadDeletionChoice {
  /** Set when the person also wants this agent's own copy of the chat gone. */
  readonly deleteOriginalFrom?: ProviderDriverKind;
}

export interface ThreadDeletionOptions extends ThreadDeletionChoice {
  readonly deletedThreadKeys?: ReadonlySet<string>;
  readonly keepWorktree?: boolean;
}

export const deletionChoice = ({
  deleteOriginalFrom,
}: ThreadDeletionChoice): ThreadDeletionChoice =>
  deleteOriginalFrom === undefined ? {} : { deleteOriginalFrom };

interface ThreadToDelete {
  readonly environmentId: EnvironmentId;
  readonly providerInstanceId: ProviderInstanceId;
  readonly latestRunId: string | null;
}

/** The agent whose own copy of this chat the server can delete, or null. */
function originalChatOwner(thread: Partial<ThreadToDelete>): ProviderDriverKind | null {
  if (!thread.environmentId || !thread.latestRunId) return null;
  const config = appAtomRegistry.get(environmentServerConfigsAtom).get(thread.environmentId);
  const provider = config?.providers.find(
    (candidate) => candidate.instanceId === thread.providerInstanceId,
  );
  return provider?.enabled &&
    provider.installed &&
    config?.environment.capabilities.originalChatDeletion?.includes(provider.driver)
    ? provider.driver
    : null;
}

/** Null when the person backs out. The agent's own copy goes only when they tick its box. */
export async function confirmThreadDeletion(
  gt: ReturnType<typeof useGT>,
  api: LocalApi,
  thread: Partial<ThreadToDelete> & { readonly title: string },
  extraLines: ReadonlyArray<string> = [],
): Promise<ThreadDeletionChoice | null> {
  const message = [threadDeleteConfirmation(gt, thread.title), ...extraLines].join("\n");
  const options = { variant: "destructive", confirmLabel: gt("Delete") } as const;
  const owner = originalChatOwner(thread);
  if (owner === null) return (await api.dialogs.confirm(message, options)) ? {} : null;
  const answer = await requestConfirmDialogWithCheckbox(message, options, {
    label: gt("Also delete the original saved in {agent}", {
      agent: owner === "claudeAgent" ? "Claude Code" : (PROVIDER_DISPLAY_NAMES[owner] ?? owner),
    }),
    description: gt("You won't be able to open this chat again from a terminal either."),
  });
  if (!answer?.confirmed) return null;
  return answer.checked ? { deleteOriginalFrom: owner } : {};
}
