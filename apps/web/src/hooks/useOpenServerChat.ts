import { scopeProjectRef, scopedThreadKey, scopeThreadRef } from "@ntpo/client-runtime/environment";
import {
  ANTIGRAVITY_DEFAULT_MODEL,
  DEFAULT_MODEL_BY_PROVIDER,
  ProviderDriverKind,
  ProviderInstanceId,
  type EnvironmentId,
  type ModelSelection,
  type ScopedProjectRef,
  type ServerProvider,
} from "@ntpo/contracts";
import { useState } from "react";
import { useComposerDraftStore } from "~/composerDraftStore";
import { setWorkspaceView } from "~/research/shell/workspaceView";
import { deriveProviderInstanceEntries, isProviderInstancePickerReady } from "~/providerInstances";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readProjects } from "~/state/entities";
import { serverEnvironment } from "~/state/server";
import { useNewThreadHandler } from "./useHandleNewThread";
import { useScratchProject } from "./useScratchProject";

export type QuickChatDriver = ProviderDriverKind | "antigravity" | "claudeAgent" | "codex";

export interface ServerProjectCandidate {
  readonly environmentId: EnvironmentId;
  readonly id: ScopedProjectRef["projectId"];
  readonly isScratch?: boolean | undefined;
  readonly archivedAt?: string | null | undefined;
  readonly updatedAt?: string | undefined;
}

export function resolveServerChatModelSelection(
  providers: ReadonlyArray<ServerProvider> | null | undefined,
  driver: QuickChatDriver,
): ModelSelection {
  const list = providers ?? [];
  const entries = deriveProviderInstanceEntries(list).filter(
    (entry) => entry.driverKind === driver && isProviderInstancePickerReady(entry),
  );
  const match =
    (entries.find((entry) => entry.status === "ready") ?? entries[0])?.snapshot ??
    list.find((provider) => provider.driver === driver && provider.enabled) ??
    list.find((provider) => provider.driver === driver);
  const defaultSlug =
    DEFAULT_MODEL_BY_PROVIDER[ProviderDriverKind.make(driver)] ??
    (driver === "claudeAgent"
      ? "claude-opus-5-6"
      : driver === "antigravity"
        ? ANTIGRAVITY_DEFAULT_MODEL
        : "gpt-5.4");
  const model =
    (match?.models.find((candidate) => candidate.isDefault) ?? match?.models[0])?.slug ??
    defaultSlug;
  const instanceId =
    match?.instanceId ?? ProviderInstanceId.make(driver === "claudeAgent" ? "claude" : driver);
  return { instanceId, model };
}

export function resolvePreferredProjectForServer(
  projects: ReadonlyArray<ServerProjectCandidate>,
  environmentId: EnvironmentId,
): ScopedProjectRef | null {
  const candidates = projects
    .filter(
      (project) =>
        project.environmentId === environmentId &&
        project.isScratch !== true &&
        project.archivedAt == null,
    )
    .toSorted((a, b) => Date.parse(b.updatedAt ?? "") - Date.parse(a.updatedAt ?? ""));
  const picked = candidates[0];
  return picked ? scopeProjectRef(picked.environmentId, picked.id) : null;
}

export interface OpenServerChatInput {
  readonly environmentId: EnvironmentId;
  readonly driver?: QuickChatDriver | undefined;
  readonly projectRef?: ScopedProjectRef | undefined;
  readonly initialPrompt?: string | undefined;
}

export function useOpenServerChat() {
  const handleNewThread = useNewThreadHandler();
  const { openScratchProject } = useScratchProject();
  const [opening, setOpening] = useState(false);

  const openServerChat = async (input: OpenServerChatInput): Promise<boolean> => {
    if (opening) return false;
    setOpening(true);
    try {
      let targetProjectRef: ScopedProjectRef | null =
        input.projectRef ?? resolvePreferredProjectForServer(readProjects(), input.environmentId);
      if (!targetProjectRef) {
        const scratch = await openScratchProject(input.environmentId);
        if (!scratch) return false;
        targetProjectRef = scopeProjectRef(scratch.environmentId, scratch.id);
      }

      const opened = await handleNewThread(targetProjectRef);
      if (!opened) return false;

      const store = useComposerDraftStore.getState();
      if (input.driver) {
        const providers = appAtomRegistry.get(
          serverEnvironment.providersValueAtom(input.environmentId),
        );
        const selection = resolveServerChatModelSelection(providers, input.driver);
        store.setModelSelection(opened.draftId, selection, { replaceOptions: true });
      }
      if (input.initialPrompt) {
        store.setPrompt(opened.draftId, input.initialPrompt);
      }
      setWorkspaceView(
        scopedThreadKey(scopeThreadRef(input.environmentId, opened.threadId)),
        "chat",
      );
      return true;
    } finally {
      setOpening(false);
    }
  };

  return { openServerChat, opening };
}
