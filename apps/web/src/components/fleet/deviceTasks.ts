import { RegistryContext, useAtomValue } from "@effect/atom-react";
import type { DesktopTmuxPane, DesktopTmuxResult } from "@ntpo/contracts";
import { Atom } from "effect/reactivity";
import { useContext } from "react";

export type DeviceSnapshot =
  | Exclude<DesktopTmuxResult, { kind: "screen" }>
  | {
      kind: "loading";
      refreshing: boolean;
      panes: readonly DesktopTmuxPane[];
      /** Why the last attempt failed, so its message stays while the next one runs. */
      failed: DeviceErrorCode | undefined;
    };
type DeviceErrorCode = Extract<DesktopTmuxResult, { kind: "error" }>["code"];

/** The last list stays valid while it is read again, so a refresh does not empty the device. */
export function readablePanes(
  snapshot: DeviceSnapshot | undefined,
): readonly DesktopTmuxPane[] | null {
  if (snapshot?.kind === "list") return snapshot.panes;
  return snapshot?.kind === "loading" && snapshot.refreshing ? snapshot.panes : null;
}

/** Failures that can pass without the person changing anything, such as a device that is off. */
export const connectsByItself = (code: DeviceErrorCode) =>
  code === "ssh" || code === "timeout" || code === "busy";

const AUTO_CONNECT_MS = [5_000, 15_000, 30_000, 60_000];
/** A device that stays off is tried every two minutes. */
export const autoConnectDelay = (failures: number) => AUTO_CONNECT_MS[failures] ?? 120_000;

// Metadata only, shared across device rows. Pane contents stay in the selected view.
const snapshots = Atom.make<ReadonlyMap<string, DeviceSnapshot>>(new Map()).pipe(
  Atom.keepAlive,
  Atom.withLabel("device-tasks"),
);
// Devices the person disconnected. They stay so until someone opens them again.
const disconnected = Atom.make<ReadonlySet<string>>(new Set<string>()).pipe(
  Atom.keepAlive,
  Atom.withLabel("disconnected-devices"),
);
export function useDeviceTasks() {
  const devices = useAtomValue(snapshots);
  return { devices, ...useDeviceActions() };
}
export function useDeviceActions() {
  const registry = useContext(RegistryContext);
  const update = (alias: string, result?: DeviceSnapshot) => {
    const next = new Map(registry.get(snapshots));
    if (result) next.set(alias, result);
    else next.delete(alias);
    registry.set(snapshots, next);
  };
  const setDisconnected = (alias: string, value: boolean) => {
    const current = registry.get(disconnected);
    if (current.has(alias) === value) return;
    const next = new Set(current);
    if (value) next.add(alias);
    else next.delete(alias);
    registry.set(disconnected, next);
  };
  /** Resolves to false when the device was already being read, so the list may be older. */
  const refresh = async (alias: string): Promise<boolean> => {
    const read = window.desktopBridge?.readTmux;
    const current = registry.get(snapshots).get(alias);
    if (!read) return true;
    if (current?.kind === "loading") return false;
    setDisconnected(alias, false);
    const ticket = {
      kind: "loading",
      refreshing: current?.kind === "list",
      // The last list stays readable while it is read again.
      panes: current?.kind === "list" ? current.panes : [],
      failed: current?.kind === "error" ? current.code : undefined,
    } as const;
    update(alias, ticket);
    let result: DesktopTmuxResult;
    try {
      result = await read({ alias });
    } catch {
      result = { kind: "error", code: "ssh" };
    }
    if (registry.get(snapshots).get(alias) === ticket)
      update(alias, result.kind === "screen" ? { kind: "error", code: "ssh" } : result);
    return true;
  };
  /** The last list read from a device, without subscribing to it. */
  const livePanes = (alias: string) => {
    const snapshot = registry.get(snapshots).get(alias);
    return snapshot?.kind === "list" ? snapshot.panes : null;
  };
  /** Calls back with each list that arrives, whoever asked for it. */
  const onPanes = (listener: (alias: string, panes: readonly DesktopTmuxPane[]) => void) => {
    let previous = registry.get(snapshots);
    return registry.subscribe(snapshots, (next) => {
      for (const [alias, snapshot] of next)
        if (snapshot.kind === "list" && previous.get(alias) !== snapshot)
          listener(alias, snapshot.panes);
      previous = next;
    });
  };
  return {
    refresh,
    livePanes,
    onPanes,
    clear: (alias: string) => update(alias),
    disconnect: (alias: string) => {
      setDisconnected(alias, true);
      update(alias);
    },
    isDisconnected: (alias: string) => registry.get(disconnected).has(alias),
  };
}

export type PaneStatus =
  | "needs_approval"
  | "waiting_input"
  | "working"
  | "running"
  | "idle"
  | "done"
  | "failed"
  | "ended"
  | "unknown";

export function paneStatus(pane: DesktopTmuxPane): PaneStatus {
  if (pane.jobState) return pane.jobState;
  if (pane.dead) return "ended";
  if (pane.agentState) return pane.agentState;
  if (/^(?:(?:ba|da|k|z)?sh|fish|nu|pwsh)$/iu.test(pane.command)) return "idle";
  return "running";
}

export function paneNeedsAttention(pane: DesktopTmuxPane): boolean {
  const status = paneStatus(pane);
  return status === "needs_approval" || status === "waiting_input" || status === "unknown";
}

export function paneIsWorking(pane: DesktopTmuxPane): boolean {
  const status = paneStatus(pane);
  return status === "working" || status === "running";
}

export function panePriority(pane: DesktopTmuxPane): number {
  switch (paneStatus(pane)) {
    case "needs_approval":
      return 0;
    case "waiting_input":
      return 1;
    case "unknown":
      return 2;
    case "working":
      return 3;
    case "running":
      return 4;
    case "idle":
      return 5;
    case "done":
    case "failed":
    case "ended":
      return 6;
  }
}

export function terminalState(pane: DesktopTmuxPane) {
  const status = paneStatus(pane);
  if (status === "ended" || status === "done" || status === "failed") return "ended";
  if (status === "unknown") return "unknown";
  if (status === "idle") return "idle";
  return "running";
}
export function deviceCounts(panes: readonly DesktopTmuxPane[]) {
  let attention = 0,
    running = 0,
    idle = 0;
  for (const pane of panes) {
    if (paneNeedsAttention(pane)) {
      attention++;
      running++;
    } else if (paneIsWorking(pane)) {
      running++;
    } else if (paneStatus(pane) === "idle") {
      idle++;
    }
  }
  return { attention, running, idle };
}
