import { scopeThreadRef } from "@ntpo/client-runtime/environment";
import type { EnvironmentThreadShell } from "@ntpo/client-runtime/state/shell";
import type {
  ComposerContextRecord,
  EnvironmentId,
  ResponseContextRecord,
  ThreadId,
} from "@ntpo/contracts";
import { assistantCitationLabel } from "@ntpo/shared/assistantCitations";
import { useNavigate } from "@tanstack/react-router";

import { ReplyIcon } from "~/components/solar";
import { type ComposerThreadTarget, useComposerDraftStore } from "../../composerDraftStore";
import { assistantCitationNavigation } from "../../lib/assistantCitationNavigation";
import {
  isResponseContextRecord,
  responseContextReference,
} from "../../lib/composerContextRecords";
import {
  collectInlineContextIds,
  formatInlineContextReference,
} from "../../lib/composerContextReferences";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { readThreadShell, useServerConfigs } from "../../state/entities";
import { environmentServerConfigsAtom } from "../../state/server";
import { stackedThreadToast, toastManager } from "../ui/toast";
import type { ComposerBannerStackItem } from "./ComposerBannerStack";

export function useReplyToResponseAvailable(environmentId: EnvironmentId | null): boolean {
  const configs = useServerConfigs();
  return (
    environmentId !== null &&
    configs.get(environmentId)?.environment.capabilities.replyToResponse === true
  );
}

export function withReplyReference(prompt: string, replyTo: ResponseContextRecord | null): string {
  if (!replyTo || collectInlineContextIds(prompt).includes(replyTo.contextId)) return prompt;
  return `${formatInlineContextReference(responseContextReference(replyTo))} ${prompt}`;
}

export function refuseReplyTheServerDrops(
  replyTo: ResponseContextRecord | null,
  environmentId: EnvironmentId,
): boolean {
  if (!replyTo) return false;
  const config = appAtomRegistry.get(environmentServerConfigsAtom).get(environmentId);
  if (config?.environment.capabilities.replyToResponse === true) return false;
  toastManager.add(
    stackedThreadToast({
      type: "warning",
      title: "This machine's server can't take replies",
      description:
        "Update ntpo on that machine, or cancel the reply above the composer and send again.",
    }),
  );
  return true;
}

export function replyHolderIsHeld(
  threadId: ThreadId,
  holderThreadId: ThreadId,
  holderShell: Pick<EnvironmentThreadShell, "deletedAt"> | null,
): boolean {
  return holderThreadId === threadId || (holderShell !== null && holderShell.deletedAt == null);
}

const readHolderShell = (environmentId: EnvironmentId, threadId: ThreadId) =>
  readThreadShell(scopeThreadRef(environmentId, threadId));

export const draftReplyTo = (target: ComposerThreadTarget): ResponseContextRecord | null =>
  useComposerDraftStore.getState().getComposerDraft(target)?.replyTo ?? null;

export function refuseReplyWhoseHolderIsGone(
  replyTo: ResponseContextRecord | null,
  target: ComposerThreadTarget | null,
): boolean {
  if (!replyTo || target === null || typeof target === "string") return false;
  const { citation } = replyTo;
  const holderShell = readHolderShell(citation.environmentId, citation.threadId);
  if (replyHolderIsHeld(target.threadId, citation.threadId, holderShell)) return false;
  toastManager.add(
    stackedThreadToast({
      type: "warning",
      title: "Can't find the response this replies to",
      description:
        "ntpo can't find the thread that held it here. It may have been deleted or archived. Cancel the reply above the composer and send again.",
    }),
  );
  return true;
}

export function refuseReplyThatGoesUnread(
  replyTo: ResponseContextRecord | null,
  environmentId: EnvironmentId,
  target: ComposerThreadTarget | null,
): boolean {
  return (
    refuseReplyTheServerDrops(replyTo, environmentId) ||
    refuseReplyWhoseHolderIsGone(replyTo, target)
  );
}

function showsHistoryOf(
  target: { environmentId: EnvironmentId; threadId: ThreadId },
  threadId: ThreadId,
): boolean | null {
  const seen = new Set<ThreadId>();
  let current: ThreadId | null = target.threadId;
  while (current !== null && !seen.has(current)) {
    if (current === threadId) return true;
    seen.add(current);
    const shell: EnvironmentThreadShell | null = readThreadShell(
      scopeThreadRef(target.environmentId, current),
    );
    if (shell === null) return null;
    current = shell.forkedFrom?.type === "run" ? shell.forkedFrom.threadId : null;
  }
  return false;
}

export function restoreStashedReply(
  records: ReadonlyArray<ComposerContextRecord>,
  target: ComposerThreadTarget,
) {
  const reply = records.find(isResponseContextRecord);
  if (!reply || typeof target === "string") return;
  const { citation } = reply;
  if (
    citation.environmentId !== target.environmentId ||
    showsHistoryOf(target, citation.threadId) === false
  ) {
    return;
  }
  const store = useComposerDraftStore.getState();
  if (store.getComposerDraft(target)?.replyTo) return;
  store.setReplyTo(target, reply);
}

export function useReplyBannerItems(
  target: ComposerThreadTarget,
  replyTo: ResponseContextRecord | null,
): ReadonlyArray<ComposerBannerStackItem> {
  const navigate = useNavigate();
  const setReplyTo = useComposerDraftStore((store) => store.setReplyTo);
  if (!replyTo) return [];
  return [
    {
      id: "reply-to",
      variant: "default",
      icon: <ReplyIcon />,
      title: replyTo.subagents
        ? `Replying to ${replyTo.subagents.map((subagent) => subagent.title).join(", ")}`
        : "Replying to",
      description: (
        <button
          type="button"
          className="cursor-pointer hover:text-foreground"
          onClick={() => void navigate(assistantCitationNavigation(replyTo.citation))}
        >
          {assistantCitationLabel(replyTo.citation)}
        </button>
      ),
      dismissLabel: "Cancel reply",
      onDismiss: () => setReplyTo(target, null),
    },
  ];
}
