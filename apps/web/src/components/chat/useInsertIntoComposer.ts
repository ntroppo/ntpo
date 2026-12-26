import { use } from "react";

import { useComposerHandleContext } from "~/composerHandleContext";
import { useResearchLocale } from "~/research/i18n";
import { toastManager } from "../ui/toast";
import { ChartActionContext } from "./chartActionContext";
import { fillActiveComposerPrompt } from "./fillActiveComposerPrompt";

/** Adds a prompt to the chat composer without sending it, and says so when there is none. */
export function useInsertIntoComposer(): (prompt: string) => void {
  const ko = useResearchLocale() === "ko";
  const composerRef = useComposerHandleContext();
  const askElsewhere = use(ChartActionContext);

  return (prompt) => {
    if (askElsewhere) {
      askElsewhere(prompt);
      return;
    }
    const composer = composerRef?.current;
    const filled = composer
      ? composer.insertTextAtEnd(prompt, { ensureLeadingBoundary: true })
      : fillActiveComposerPrompt(prompt);
    if (filled) {
      composer?.focusAtEnd({ expand: true });
      return;
    }
    toastManager.add({
      type: "error",
      title: ko ? "입력창에 넣지 못했어요" : "Unable to add to chat",
      description: ko
        ? "지금은 입력창을 쓸 수 없어요. 잠시 후 다시 시도해 주세요."
        : "The composer is unavailable right now. Try again in a moment.",
    });
  };
}
