import type { DesktopTmuxPane } from "@ntpo/contracts";
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useStableCallback } from "../../hooks/useStableCallback";
import type { TerminalTab } from "./deviceTerminalTabs";
import { followTmux, retryDelay } from "./openTerminals";
import { paneTarget, tabPane } from "./terminalWorkspacesStore";

/** Several switches in a row, such as leaving one session for another, are read once. */
const SETTLE_MS = 500;
/** ssh prints why it failed and exits at once; a terminal that lived longer was connected. */
export const CONNECTED_MS = 3_000;
const SHOW_CONNECTED_MS = 300;
const SSH_DROPPED = 255;
const PANE_GONE = 45;

export type TerminalRetry = {
  readonly attempt: number;
  /** When the attempt starts, or null while it is running. */
  readonly at: number | null;
};

/** Keeps terminals connected: back after a drop, and in the tmux session each one was in. */
export function useTmuxConnections({
  setTabs,
  refresh,
  livePanes,
  onPanes,
  ko,
}: {
  setTabs: Dispatch<SetStateAction<readonly TerminalTab[]>>;
  refresh: (alias: string) => Promise<boolean>;
  livePanes: (alias: string) => readonly DesktopTmuxPane[] | null;
  onPanes: (listener: (alias: string, panes: readonly DesktopTmuxPane[]) => void) => () => void;
  ko: boolean;
}) {
  const [retries, setRetries] = useState<ReadonlyMap<string, TerminalRetry>>(new Map());
  // Failures since a tab last worked. A tab that never worked is not here, and is not retried.
  const failures = useRef(new Map<string, number>());
  const openedAt = useRef(new Map<string, number>());
  // Tabs already sent to another pane once; a second miss opens a plain terminal.
  const replaced = useRef(new Set<string>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const cancel = (key: string) => {
    clearTimeout(timers.current.get(key));
    timers.current.delete(key);
  };
  const later = (key: string, delay: number, run: () => void) => {
    cancel(key);
    timers.current.set(
      key,
      setTimeout(() => {
        timers.current.delete(key);
        run();
      }, delay),
    );
  };

  const follow = useStableCallback(() =>
    onPanes((alias, panes) => setTabs((previous) => followTmux(previous, alias, panes))),
  );
  // oxlint-disable-next-line ntpo/react-effect-budget -- Follow every device list for the life of the host, and stop its timers with it.
  useEffect(() => {
    const pending = timers.current;
    const stop = follow();
    return () => {
      stop();
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
    };
  }, [follow]);

  const setRetry = (id: string, retry: TerminalRetry | null) =>
    setRetries((previous) => {
      if (!retry && !previous.has(id)) return previous;
      const next = new Map(previous);
      if (retry) next.set(id, retry);
      else next.delete(id);
      return next;
    });

  /** Starts the tab's terminal again, on the session it was in or as a plain one. */
  const connect = (id: string, live: readonly DesktopTmuxPane[] | null) =>
    setTabs((previous) =>
      previous.map((current) => {
        if (current.id !== id) return current;
        const { tmux: _left, ...rest } = current;
        const pane = tabPane(current);
        const { target, title } = paneTarget(pane, live, ko);
        return {
          ...rest,
          target,
          title: live === null ? pane.title : target.alias + " · " + title,
          ended: false,
          fromSaved: true,
          connection: (current.connection ?? 0) + 1,
        };
      }),
    );

  const attempt = (id: string, count: number) => {
    cancel("retry:" + id);
    setRetry(id, { attempt: count, at: null });
    connect(id, null);
  };

  const readSessions = (alias: string) =>
    later("read:" + alias, SETTLE_MS, () => {
      void refresh(alias).then((fresh) => {
        if (!fresh) readSessions(alias);
      });
    });

  return {
    retries,
    opened: useStableCallback((tab: TerminalTab) => {
      openedAt.current.set(tab.id, Date.now());
      later("shown:" + tab.id, SHOW_CONNECTED_MS, () => {
        replaced.current.delete(tab.id);
        setRetry(tab.id, null);
      });
    }),
    screenSwitched: useStableCallback((tab: TerminalTab) => {
      if (tab.target.mode !== "attach") readSessions(tab.target.alias);
    }),
    reconnect: useStableCallback((tab: TerminalTab) => {
      const waiting = retries.get(tab.id);
      if (waiting) attempt(tab.id, waiting.attempt);
      else connect(tab.id, null);
    }),
    /** The person chose what this tab opens next; nothing of the last connection applies. */
    forget: useStableCallback((id: string) => {
      cancel("retry:" + id);
      cancel("shown:" + id);
      failures.current.delete(id);
      openedAt.current.delete(id);
      replaced.current.delete(id);
      setRetry(id, null);
    }),
    ended: useStableCallback((tab: TerminalTab, code: number | null) => {
      cancel("shown:" + tab.id);
      const since = openedAt.current.get(tab.id);
      openedAt.current.delete(tab.id);
      if (since !== undefined && Date.now() - since >= CONNECTED_MS)
        failures.current.set(tab.id, 0);
      // A terminal restored as it was worked before: failing at once at launch is a network not up yet.
      const failed =
        failures.current.get(tab.id) ??
        (tab.fromSaved && tab.connection === undefined ? 0 : undefined);
      const dropped = code === SSH_DROPPED && failed !== undefined;
      const delay = dropped ? retryDelay(failed) : undefined;
      if (dropped && delay !== undefined) {
        const count = failed + 1;
        failures.current.set(tab.id, count);
        setRetry(tab.id, { attempt: count, at: Date.now() + delay });
        later("retry:" + tab.id, delay, () => attempt(tab.id, count));
        return;
      }
      failures.current.delete(tab.id);
      setRetry(tab.id, null);
      // A dropped terminal keeps its place, also when the app starts again.
      if (dropped) return;
      setTabs((previous) =>
        previous.map((current) => (current.id === tab.id ? { ...current, ended: true } : current)),
      );
      // The pane closed while nobody watched: another pane of its session, or a plain terminal.
      if (code !== PANE_GONE || !tab.fromSaved) return;
      const again = replaced.current.has(tab.id);
      replaced.current.add(tab.id);
      void refresh(tab.target.alias).then(() =>
        connect(tab.id, again ? [] : (livePanes(tab.target.alias) ?? [])),
      );
    }),
  };
}
