import type { ChatScreen } from "@ntpo/contracts";
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";

import { pickChatScreen } from "~/components/chat/newChatScreen";

// Drafts started from Home whose prompt should go out as soon as their composer can send.
// The draft's route can mount before Home marks it, so the hook subscribes to changes.
// Only the prompt Home wrote is sent: once the person edits it, the draft is theirs.
const pending = new Map<string, string>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** What Home and study pages start opens as a chat unless the person picked the terminal. */
export function sendWhenOpened(draftId: string, prompt: string, screen: ChatScreen = "chat") {
  pickChatScreen(draftId, screen);
  pending.set(draftId, prompt);
  for (const listener of listeners) listener();
}

export function useSendWhenOpened(
  draftId: string | null,
  prompt: string,
  ready: boolean,
  send: () => boolean,
) {
  const waiting = useSyncExternalStore(
    subscribe,
    () => !!draftId && pending.get(draftId) === prompt,
  );
  const deliver = useEffectEvent(() => {
    if (draftId && pending.get(draftId) === prompt && send()) pending.delete(draftId);
  });
  // oxlint-disable-next-line ntpo/react-effect-budget -- Send once, after the draft's composer has rendered the prompt and can dispatch.
  useEffect(() => {
    if (ready && waiting) deliver();
  }, [ready, waiting]);
}
