import { useEffect, useEffectEvent, useSyncExternalStore } from "react";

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

export function sendWhenOpened(draftId: string, prompt: string) {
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
