import type { DeviceTerminalOpen } from "@ntpo/contracts";
import { createContext, use } from "react";

export type TerminalTarget = { target: DeviceTerminalOpen["target"]; title: string };
/** `workspace` is the saved layout the tab belongs to; each one keeps its own split. */
export type TerminalTab = TerminalTarget & {
  id: string;
  workspace: string;
  ended: boolean;
  /** The session a plain terminal is attached to; reconnecting goes back to it. */
  tmux?: { readonly pane: string; readonly title: string };
  /** Opened from a saved place, so a pane that is gone is replaced instead of reported. */
  fromSaved?: boolean;
  /** Counts connections of this tab; a new one starts a new terminal. */
  connection?: number;
  /**
   * Not connected yet: the person picks a tmux session first. "auto" opens a plain terminal when
   * the host has no session, "ask" always waits for a pick.
   */
  choose?: "auto" | "ask";
};

/** One tab in the top bar: a terminal, or a split workspace with all of its terminals. */
export type TerminalStripTab = {
  readonly key: string;
  readonly title: string;
  readonly split: boolean;
  readonly ids: readonly string[];
  /** The terminal its link opens. */
  readonly opens: string;
  readonly ended: boolean;
};

export function terminalStripTabs(
  tabs: readonly TerminalTab[],
  splitOf: (workspace: string) => {
    readonly title: string;
    readonly focused: string | null | undefined;
  } | null,
): TerminalStripTab[] {
  const seen = new Set<string>();
  return tabs.flatMap((tab): TerminalStripTab[] => {
    const split = splitOf(tab.workspace);
    if (!split)
      return [
        {
          key: tab.id,
          title: tab.title,
          split: false,
          ids: [tab.id],
          opens: tab.id,
          ended: tab.ended,
        },
      ];
    if (seen.has(tab.workspace)) return [];
    seen.add(tab.workspace);
    const own = tabs.filter((other) => other.workspace === tab.workspace);
    return [
      {
        key: tab.workspace,
        title: split.title,
        split: true,
        ids: own.map((other) => other.id),
        opens: own.find((other) => other.id === split.focused)?.id ?? tab.id,
        ended: own.every((other) => other.ended),
      },
    ];
  });
}

export const DeviceTerminalContext = createContext<{
  tabs: readonly TerminalTab[];
  strip: readonly TerminalStripTab[];
  activeId: string | undefined;
  open: (request: TerminalTarget) => void;
  /** Closes every terminal of the tab. A split keeps its saved layout and can be reopened. */
  closeTab: (tab: TerminalStripTab) => void;
  disconnect: (alias: string) => void;
} | null>(null);

export function useDeviceTerminalTabs() {
  return use(DeviceTerminalContext);
}

/** Not a terminal: the page that lists saved layouts. */
export const TERMINAL_WORKSPACE_ID = "workspace";

export function terminalLocation(id: string) {
  return { to: "/terminal/$terminalId" as const, params: { terminalId: id } };
}

export function terminalWorkspaceLocation() {
  return terminalLocation(TERMINAL_WORKSPACE_ID);
}
