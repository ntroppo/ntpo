import type { EnvironmentProject } from "@ntpo/client-runtime/state/shell";
import {
  TERMINAL_CHAT_PROMPT_MAX_CHARS,
  type ChatScreen,
  type EnvironmentId,
  type ModelSelection,
  type ProviderInstanceId,
  type ServerConfig,
} from "@ntpo/contracts";
import { resolveProjectSettings } from "@ntpo/shared/projectSettings";
import { useGT } from "gt-react";
import { create } from "zustand";

import { isGlobalAgentThread } from "../../globalAgentRoute";
import { useGlobalAgentStore } from "../../globalAgentStore";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { useServerConfigs } from "../../state/entities";
import { useEnvironmentProviders } from "../../state/environments";
import { environmentServerConfigsAtom } from "../../state/server";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { draftHasNonPromptContent } from "./useComposerSend.helpers";
import type { ComposerSendInput } from "./useComposerSend.input";

/** Picks made for one unsent chat, by draft id; anything unpicked follows the settings. */
const useChatScreenPicks = create<{ readonly picks: Readonly<Record<string, ChatScreen>> }>(() => ({
  picks: {},
}));

export function pickChatScreen(key: string, screen: ChatScreen) {
  useChatScreenPicks.setState(({ picks }) => ({ picks: { ...picks, [key]: screen } }));
}

interface NewChat {
  /** The draft id, or any other name for a chat whose draft does not exist yet. */
  readonly key: string | null;
  readonly environmentId: EnvironmentId | null;
  readonly project: EnvironmentProject | null;
  readonly instanceId: ProviderInstanceId | null;
}

interface NewChatScreen {
  readonly screen: ChatScreen;
  /** "hidden" when this server cannot open terminal chats, "unsupported" when this agent cannot. */
  readonly terminal: "available" | "unsupported" | "hidden";
}

function resolveNewChatScreen(
  chat: NewChat,
  config: Pick<ServerConfig, "environment" | "settings"> | undefined,
  providers: ServerConfig["providers"] | undefined,
  picks: Readonly<Record<string, ChatScreen>>,
): NewChatScreen {
  const drivers = config?.environment.capabilities.terminalChats ?? [];
  if (config === undefined || chat.key === null || drivers.length === 0)
    return { screen: "chat", terminal: "hidden" };
  const driver = providers?.find((provider) => provider.instanceId === chat.instanceId)?.driver;
  if (driver === undefined || !drivers.includes(driver))
    return { screen: "chat", terminal: "unsupported" };
  const { settings } = resolveProjectSettings(
    config.settings,
    chat.project?.id ?? null,
    chat.project,
  );
  return { screen: picks[chat.key] ?? settings.defaultChatScreen, terminal: "available" };
}

export function useNewChatScreen(chat: NewChat): NewChatScreen {
  const configs = useServerConfigs();
  const providers = useEnvironmentProviders();
  const picks = useChatScreenPicks((state) => state.picks);
  return resolveNewChatScreen(
    chat,
    chat.environmentId === null ? undefined : configs.get(chat.environmentId),
    chat.environmentId === null ? undefined : providers.get(chat.environmentId),
    picks,
  );
}

/** Whether a draft's first message starts a terminal chat; "refused" has already said why not. */
export function useTerminalChatSend() {
  const gt = useGT();
  return (
    send: Pick<
      ComposerSendInput,
      | "draftId"
      | "environmentId"
      | "activeProject"
      | "isLocalDraftThread"
      | "composerDraftTarget"
      | "activeThread"
    >,
    context: {
      readonly multipleModelSelections: ReadonlyArray<ModelSelection> | null;
      readonly selectedModelSelection: ModelSelection;
    },
    prompt: string,
  ): boolean | "refused" => {
    if (
      !send.isLocalDraftThread ||
      context.multipleModelSelections !== null ||
      !send.activeThread ||
      isGlobalAgentThread(send.activeThread, useGlobalAgentStore.getState().ref)
    )
      return false;
    const config = appAtomRegistry.get(environmentServerConfigsAtom).get(send.environmentId);
    const { screen } = resolveNewChatScreen(
      {
        key: send.draftId,
        environmentId: send.environmentId,
        project: send.activeProject,
        instanceId: context.selectedModelSelection.instanceId,
      },
      config,
      config?.providers,
      useChatScreenPicks.getState().picks,
    );
    if (screen !== "terminal") return false;
    const refusal = draftHasNonPromptContent(send.composerDraftTarget)
      ? gt("A terminal chat takes text only. Remove what you attached, or switch to Chat.")
      : prompt.length > TERMINAL_CHAT_PROMPT_MAX_CHARS
        ? gt("This message is too long to start a terminal chat. Shorten it, or switch to Chat.")
        : null;
    if (refusal === null) return true;
    toastManager.add(stackedThreadToast({ type: "warning", title: refusal }));
    return "refused";
  };
}
