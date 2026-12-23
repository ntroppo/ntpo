import type { DesktopTmuxPane } from "@ntpo/contracts";
import * as Schema from "effect/Schema";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import type { TerminalTab, TerminalTarget } from "./deviceTerminalTabs";
import { getTerminalLayoutPreset, type TerminalLayoutId } from "./terminalLayouts";

export const savedTerminalWorkspacesKey = "ntpo:saved-terminal-workspaces:v1";

/** Automatic saving would otherwise grow without end; named ones are kept past this. */
const MAX_UNNAMED = 40;

export const SavedTerminalPane = Schema.Struct({
  slot: Schema.Number,
  alias: Schema.String,
  mode: Schema.Literals(["shell", "task", "attach"]),
  pane: Schema.optionalKey(Schema.String),
  title: Schema.String,
});

export const terminalLayoutSchema = Schema.Literals([
  "single",
  "split-2-h",
  "split-2-v",
  "split-3-h",
  "split-1-2",
  "split-2-1",
  "grid-2x2",
  "grid-3-2",
  "grid-3x2",
]);

const SavedTerminalWorkspace = Schema.Struct({
  id: Schema.String,
  /** Empty until the person names it; the list then shows its devices. */
  name: Schema.String,
  layout: terminalLayoutSchema,
  projectId: Schema.optionalKey(Schema.String),
  projectName: Schema.optionalKey(Schema.String),
  panes: Schema.Array(SavedTerminalPane),
  updatedAt: Schema.Number,
});

export type SavedTerminalPane = typeof SavedTerminalPane.Type;
export type SavedTerminalWorkspace = typeof SavedTerminalWorkspace.Type;
export type WorkspaceProject = { readonly id: string; readonly name: string };

export const savedTerminalWorkspacesSchema = Schema.Array(SavedTerminalWorkspace);

export function layoutForPaneCount(count: number): TerminalLayoutId {
  if (count <= 1) return "single";
  if (count === 2) return "split-2-h";
  if (count === 3) return "split-3-h";
  if (count === 4) return "grid-2x2";
  if (count === 5) return "grid-3-2";
  return "grid-3x2";
}

export const workspaceAliases = (workspace: {
  readonly panes: readonly Pick<SavedTerminalPane, "alias">[];
}) => [...new Set(workspace.panes.map((pane) => pane.alias))];

export function workspaceTitle(
  workspace: {
    readonly name: string;
    readonly panes: readonly Pick<SavedTerminalPane, "alias">[];
  },
  ko: boolean,
): string {
  if (workspace.name) return workspace.name;
  const [first, ...rest] = workspaceAliases(workspace);
  if (!first) return ko ? "빈 구성" : "Empty layout";
  if (rest.length === 0) return first;
  return ko ? `${first} 외 ${rest.length}대` : `${first} and ${rest.length} more`;
}

export const byRecent = (workspaces: readonly SavedTerminalWorkspace[]) =>
  workspaces.toSorted((left, right) => right.updatedAt - left.updatedAt);

export const latestForProject = (
  workspaces: readonly SavedTerminalWorkspace[],
  projectId: string,
) => byRecent(workspaces).find((workspace) => workspace.projectId === projectId);

export const latestForDevice = (workspaces: readonly SavedTerminalWorkspace[], alias: string) =>
  byRecent(workspaces).find((workspace) => workspaceAliases(workspace).includes(alias));

/** The pane a tab comes back to: its tmux session when it has one, else a plain terminal. */
export function tabPane(tab: TerminalTab, slot = 0): SavedTerminalPane {
  const { target } = tab;
  if (target.mode === "attach")
    return { slot, alias: target.alias, mode: "attach", pane: target.pane, title: tab.title };
  if (tab.tmux)
    return {
      slot,
      alias: target.alias,
      mode: "attach",
      pane: tab.tmux.pane,
      title: tab.tmux.title,
    };
  return { slot, alias: target.alias, mode: target.mode, title: tab.title };
}

/**
 * What to save for an arrangement on screen. A closed terminal leaves its place empty, and the
 * place keeps what it last held, so closing everything at the end of a day does not empty the
 * saved layout. Choosing another split starts over from the terminals that are open.
 */
export function capturePanes(
  layout: TerminalLayoutId,
  slots: readonly (string | null)[],
  tabs: readonly TerminalTab[],
  previous?: SavedTerminalWorkspace,
): SavedTerminalPane[] {
  const kept = previous?.layout === layout ? previous.panes : [];
  const open = slots.map((id) => tabs.find((tab) => tab.id === id));
  // A terminal that moved to another place is no longer in its old one.
  const placed = new Set(open.flatMap((tab) => (tab ? [paneIdentity(tab.target)] : [])));
  return open.flatMap((tab, slot): SavedTerminalPane[] => {
    if (tab) return [tabPane(tab, slot)];
    const last = kept.find((pane) => pane.slot === slot);
    return last && !(last.mode === "attach" && placed.has(paneIdentity(last))) ? [last] : [];
  });
}

const paneIdentity = (pane: {
  readonly alias: string;
  readonly mode: string;
  readonly pane?: string;
}) => [pane.alias, pane.mode, pane.pane ?? ""].join("\n");

export const samePanes = (
  left: readonly SavedTerminalPane[],
  right: readonly SavedTerminalPane[],
) => JSON.stringify(left) === JSON.stringify(right);

export const tmuxPaneTitle = (pane: DesktopTmuxPane) =>
  `${pane.name} · ${pane.window}.${pane.index}`;

/** A pane key without the pane: the session, when it began, and its server. */
export const sessionKey = (key: string) => key.slice(0, key.lastIndexOf("|"));

/** Tab titles carry the device name in front; a saved pane opens with the part after it. */
const withoutAlias = (pane: SavedTerminalPane) => {
  const prefix = pane.alias + " · ";
  const title = pane.title.startsWith(prefix) ? pane.title.slice(prefix.length) : pane.title;
  return title.replace(/ \(\d+\)$/u, "");
};

/**
 * The terminal a saved pane opens now. A tmux pane gets a new key when its server restarts, so a
 * pane that is gone is looked up by name, and opens as a plain terminal when that is gone too.
 * Without a fresh list the saved key is used as it is; the terminal itself reports a stale one.
 */
export function paneTarget(
  pane: SavedTerminalPane,
  live: readonly DesktopTmuxPane[] | null,
  ko: boolean,
): TerminalTarget {
  const title = withoutAlias(pane);
  // Opening a layout never starts work: a task place comes back as a plain terminal.
  const shell: TerminalTarget = {
    title: pane.mode === "shell" ? title : ko ? "터미널" : "Terminal",
    target: { alias: pane.alias, mode: "shell" },
  };
  if (pane.mode !== "attach" || !pane.pane) return shell;
  if (live === null)
    return { title, target: { alias: pane.alias, mode: "attach", pane: pane.pane } };
  const savedPane = pane.pane;
  const usable = live.filter((candidate) => !candidate.dead);
  const found =
    usable.find((candidate) => candidate.key === pane.pane) ??
    usable.find((candidate) => tmuxPaneTitle(candidate) === title) ??
    usable.find((candidate) => sessionKey(candidate.key) === sessionKey(savedPane));
  return found
    ? {
        title: tmuxPaneTitle(found),
        target: { alias: pane.alias, mode: "attach", pane: found.key },
      }
    : shell;
}

export type LiveSession = {
  /** The pane the session shows now, so entering it does not move it elsewhere. */
  readonly pane: DesktopTmuxPane;
  readonly windows: number;
  /** When the session began, in milliseconds. */
  readonly startedAt: number;
};

export function liveSessions(live: readonly DesktopTmuxPane[]): LiveSession[] {
  const sessions = new Map<string, DesktopTmuxPane[]>();
  for (const pane of live) {
    if (pane.dead || pane.jobState) continue;
    const own = sessions.get(pane.session);
    if (own) own.push(pane);
    else sessions.set(pane.session, [pane]);
  }
  return [...sessions.values()].flatMap((own) => {
    const pane = own.find((candidate) => candidate.active) ?? own[0];
    return pane
      ? [
          {
            pane,
            windows: new Set(own.map((candidate) => candidate.window)).size,
            startedAt: Number(pane.key.split("|")[1]) * 1000,
          },
        ]
      : [];
  });
}

/** One place per tmux session: clients of one session mirror each other. */
export function sessionPanes(
  alias: string,
  live: readonly DesktopTmuxPane[],
): Omit<SavedTerminalPane, "slot">[] {
  return liveSessions(live).map(({ pane }) => ({
    alias,
    mode: "attach" as const,
    pane: pane.key,
    title: tmuxPaneTitle(pane),
  }));
}

/** Shells on the chosen devices, taken in turn until every place has one. */
export function freshPanes(
  layout: TerminalLayoutId,
  aliases: readonly string[],
  ko: boolean,
): SavedTerminalPane[] {
  return Array.from({ length: getTerminalLayoutPreset(layout).slots }, (_, slot) => slot).flatMap(
    (slot) => {
      const alias = aliases[slot % aliases.length];
      return alias
        ? [{ slot, alias, mode: "shell" as const, title: ko ? "터미널" : "Terminal" }]
        : [];
    },
  );
}

function trimmed(workspaces: readonly SavedTerminalWorkspace[]) {
  let unnamed = 0;
  return byRecent(workspaces).filter(
    (workspace) => workspace.name !== "" || ++unnamed <= MAX_UNNAMED,
  );
}

export function useSavedTerminalWorkspaces() {
  const [workspaces, setWorkspaces] = useLocalStorage(
    savedTerminalWorkspacesKey,
    [],
    savedTerminalWorkspacesSchema,
  );
  return {
    workspaces,
    /** Also marks it as the one used last. */
    save: (workspace: Omit<SavedTerminalWorkspace, "updatedAt">) =>
      setWorkspaces((previous) =>
        trimmed([
          { ...workspace, updatedAt: Date.now() },
          ...previous.filter((item) => item.id !== workspace.id),
        ]),
      ),
    rename: (id: string, name: string) =>
      setWorkspaces((previous) =>
        previous.map((item) => (item.id === id ? { ...item, name } : item)),
      ),
    setProject: (id: string, project: WorkspaceProject | null) =>
      setWorkspaces((previous) =>
        previous.map((item) => {
          if (item.id !== id) return item;
          const { projectId: _id, projectName: _name, ...rest } = item;
          return project ? { ...rest, projectId: project.id, projectName: project.name } : rest;
        }),
      ),
    remove: (id: string) => setWorkspaces((previous) => previous.filter((item) => item.id !== id)),
  };
}
