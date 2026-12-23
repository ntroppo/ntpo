import type { ScopedThreadRef } from "@ntpo/contracts";
import { scopedThreadKey } from "@ntpo/client-runtime/environment";
import { useComposerDraftStore } from "~/composerDraftStore";
import { useRightPanelStore } from "~/rightPanelStore";
import { rightPanelSheetQuery } from "~/rightPanelLayout";
import { setWorkspaceView } from "../shell/workspaceView";

export function revealChat(thread: ScopedThreadRef, fromDocument = false) {
  const key = scopedThreadKey(thread);
  const panels = useRightPanelStore.getState();
  const panel = panels.byThreadKey[key];
  if (panel?.isOpen && (fromDocument || panel.activeSurfaceId === "research")) {
    if (panel.maximized) panels.setMaximized(thread, false);
    if (window.matchMedia(rightPanelSheetQuery(true)).matches) panels.close(thread);
  }
  setWorkspaceView(key, "chat");
}

export function appendReadingQuestion(thread: ScopedThreadRef, prompt: string) {
  const store = useComposerDraftStore.getState();
  const target = store.getDraftIdByRef(thread) ?? thread;
  const current = store.getComposerDraft(target)?.prompt ?? "";
  if (!current.trimEnd().endsWith(prompt))
    store.setPrompt(target, current.trim() ? current + "\n\n" + prompt : prompt);
  revealChat(thread, true);
}
