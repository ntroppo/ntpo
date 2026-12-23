import type { DesktopTmuxPane } from "@ntpo/contracts";
import * as Schema from "effect/Schema";
import { getLocalStorageItem, setLocalStorageItem } from "../../hooks/useLocalStorage";
import type { TerminalTab } from "./deviceTerminalTabs";
import type { TerminalLayoutId } from "./terminalLayouts";
import {
  paneTarget,
  SavedTerminalPane,
  tabPane,
  terminalLayoutSchema,
  tmuxPaneTitle,
} from "./terminalWorkspacesStore";

export const openTerminalsKey = "ntpo:open-terminals:v1";

/** How one workspace is split on screen, and which place has the keyboard. */
export type Arrangement = {
  readonly layout: TerminalLayoutId;
  readonly slots: readonly (string | null)[];
  readonly focused: number;
  readonly zoomed: number | null;
};
export type Arrangements = Readonly<Record<string, Arrangement>>;

export const openTerminalsSchema = Schema.Struct({
  loose: Schema.String,
  tabs: Schema.Array(
    Schema.Struct({
      ...SavedTerminalPane.fields,
      id: Schema.String,
      workspace: Schema.String,
    }),
  ),
  arrangements: Schema.Record(
    Schema.String,
    Schema.Struct({
      layout: terminalLayoutSchema,
      slots: Schema.Array(Schema.NullOr(Schema.String)),
      focused: Schema.Number,
      zoomed: Schema.NullOr(Schema.Number),
    }),
  ),
});

export function saveOpenTerminals(
  tabs: readonly TerminalTab[],
  arrangements: Arrangements,
  loose: string,
) {
  if (!window.desktopBridge?.openDeviceTerminal) return;
  setLocalStorageItem(
    openTerminalsKey,
    {
      loose,
      tabs: tabs
        .filter((tab) => !tab.ended)
        .map((tab) => ({ ...tabPane(tab), id: tab.id, workspace: tab.workspace })),
      arrangements,
    },
    openTerminalsSchema,
  );
}

/** The terminals open when the app last closed. Each one connects when it is first shown. */
export function restoreOpenTerminals(ko: boolean) {
  const saved = getLocalStorageItem(openTerminalsKey, openTerminalsSchema);
  if (!saved || !window.desktopBridge?.openDeviceTerminal) return null;
  return {
    loose: saved.loose,
    arrangements: saved.arrangements,
    tabs: saved.tabs.map((pane): TerminalTab => {
      const { target, title } = paneTarget(pane, null, ko);
      return {
        id: pane.id,
        workspace: pane.workspace,
        target,
        title: pane.mode === "task" ? pane.alias + " · " + title : pane.title,
        ended: false,
        fromSaved: true,
        ...(target.mode === "shell" ? { choose: "auto" as const } : {}),
      };
    }),
  };
}

/** Notes which tmux session each plain terminal of a device is attached to now. */
export function followTmux(
  tabs: readonly TerminalTab[],
  alias: string,
  panes: readonly DesktopTmuxPane[],
): readonly TerminalTab[] {
  let changed = false;
  const next = tabs.map((tab) => {
    if (tab.ended || tab.choose || tab.target.mode === "attach" || tab.target.alias !== alias)
      return tab;
    const pane = panes.find((candidate) => candidate.terminals?.includes(tab.id));
    if (pane?.key === tab.tmux?.pane) return tab;
    changed = true;
    const { tmux: _left, ...plain } = tab;
    return pane
      ? { ...plain, tmux: { pane: pane.key, title: `${alias} · ${tmuxPaneTitle(pane)}` } }
      : plain;
  });
  return changed ? next : tabs;
}

const RETRY_MS = [500, 3_000, 10_000, 30_000, 60_000, 60_000, 60_000, 60_000];

export const MAX_RETRIES = RETRY_MS.length;

/** When to reconnect a dropped terminal again; undefined once it has failed too often. */
export const retryDelay = (failures: number): number | undefined => RETRY_MS[failures];
