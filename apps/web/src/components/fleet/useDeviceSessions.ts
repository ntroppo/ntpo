import { deviceTerminalErrors } from "./deviceTerminalErrors";
import { useDeviceTasks } from "./deviceTasks";
import type { TerminalTab } from "./deviceTerminalTabs";
import { liveSessions, sessionKey, tabPane } from "./terminalWorkspacesStore";

/** The tmux sessions of one device, for choosing one to enter. */
export function useDeviceSessions(alias: string) {
  const { devices, refresh } = useDeviceTasks();
  const snapshot = devices.get(alias);
  const panes = snapshot?.kind === "list" || snapshot?.kind === "loading" ? snapshot.panes : [];
  return {
    sessions: liveSessions(panes),
    snapshot,
    loading: snapshot?.kind === "loading",
    error: snapshot?.kind === "error" ? deviceTerminalErrors[snapshot.code] : null,
    /** False once the device said it has no tmux. */
    hasTmux: !(
      (snapshot?.kind === "list" && snapshot.multiplexer === false) ||
      (snapshot?.kind === "error" && snapshot.code === "unavailable")
    ),
    refresh: () => void refresh(alias),
  };
}

/** Which session a tab is in, or null for a plain terminal. */
export function tabSession(tab: TerminalTab): string | null {
  const { pane } = tabPane(tab);
  return pane === undefined ? null : sessionKey(pane);
}
