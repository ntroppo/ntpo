import type { ScopedThreadRef } from "@ntpo/contracts";
import { scopedThreadKey } from "@ntpo/client-runtime/environment";
import { useRightPanelStore } from "~/rightPanelStore";
import { setWorkspaceView } from "../shell/workspaceView";

export function openBoard(thread: ScopedThreadRef, fullWindow = false) {
  const panels = useRightPanelStore.getState();
  panels.open(thread, "research");
  panels.setMaximized(thread, fullWindow);
  setWorkspaceView(scopedThreadKey(thread), "report");
}
