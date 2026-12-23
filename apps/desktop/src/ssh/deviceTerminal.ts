import type {
  DesktopTmuxLaunchResult,
  DeviceTerminalAction,
  DeviceTerminalEvent,
  DeviceTerminalOpen,
} from "@ntpo/contracts";
import type { DesktopIpcInvokeEvent } from "../ipc/DesktopIpc.ts";
import { DEVICE_TERMINAL_EVENT_CHANNEL } from "../ipc/channels.ts";
import { deviceTerminalArgs, tmuxAttachArgs } from "./tmux.ts";

type Owner = DesktopIpcInvokeEvent["sender"];
type Session = { owner: Owner; act: (action: DeviceTerminalAction) => void };
const sessions = new Map<string, Session>();
// Four full 3x2 layouts. Each one is a local SSH client, so the number still needs an end.
const MAX_SESSIONS = 24;

/** An open terminal is a live SSH session that an automatic restart would cut off. */
export function hasActiveDeviceTerminals(): boolean {
  return sessions.size > 0;
}

export function terminalAction(action: DeviceTerminalAction, owner: Owner | undefined): boolean {
  const session = sessions.get(action.id);
  if (!session || session.owner !== owner) return false;
  session.act(action);
  return true;
}

// Host resolution and the lazy native module load can outlive the requesting page.
function currentPage(
  event: DesktopIpcInvokeEvent | undefined,
): event is Electron.IpcMainInvokeEvent {
  if (!event || !("senderFrame" in event) || !event.senderFrame) return false;
  const sender = event.sender as Electron.WebContents;
  return !sender.isDestroyed() && event.senderFrame === sender.mainFrame;
}

export async function openTerminal(
  ssh: string,
  { id, tab, target, cols, rows }: DeviceTerminalOpen,
  event: DesktopIpcInvokeEvent | undefined,
): Promise<DesktopTmuxLaunchResult> {
  const args = target.mode === "attach" ? tmuxAttachArgs(target) : deviceTerminalArgs(target, tab);
  if (!args) return { kind: "error", code: "host" };
  try {
    const { spawn } = await import("node-pty");
    if (!currentPage(event)) return { kind: "error", code: "terminal" };
    if (sessions.size >= MAX_SESSIONS || sessions.has(id)) return { kind: "error", code: "busy" };
    const owner = event.sender;
    const pty = spawn(ssh, args, { name: "xterm-256color", cols, rows });
    let exited: number | undefined;
    let sending = false;
    let pending = "";
    let paused = false;

    const close = () => {
      if (sessions.get(id) !== session) return;
      sessions.delete(id);
      owner.off("destroyed", close);
      owner.off("did-navigate", close);
      owner.off("render-process-gone", close);
      // Only this local SSH client belongs to the view. Never send exit or kill to tmux.
      if (exited === undefined) pty.kill();
    };
    const send = (message: DeviceTerminalEvent) => {
      try {
        owner.send(DEVICE_TERMINAL_EVENT_CHANNEL, message);
      } catch {
        close();
      }
    };
    // One batch in flight. A busy renderer must not build an unbounded IPC queue.
    const flush = () => {
      if (sending || sessions.get(id) !== session) return;
      if (pending) {
        sending = true;
        const data = pending;
        pending = "";
        send({ id, type: "output", data });
        if (paused && exited === undefined && sessions.get(id) === session) {
          paused = false;
          pty.resume();
        }
      } else if (exited !== undefined) {
        send({ id, type: "exit", code: exited });
        close();
      }
    };
    const session: Session = {
      owner,
      act(action) {
        if (action.type === "close") close();
        else if (action.type === "ack") {
          sending = false;
          flush();
        } else if (exited === undefined) {
          if (action.type === "input") pty.write(action.data);
          else if (action.type === "resize") pty.resize(action.cols, action.rows);
        }
      },
    };
    sessions.set(id, session);
    owner.once("destroyed", close);
    owner.once("did-navigate", close);
    owner.once("render-process-gone", close);
    pty.onData((data) => {
      if (sessions.get(id) !== session) return;
      pending += data;
      if (pending.length >= 128 * 1024 && !paused) {
        paused = true;
        pty.pause();
      }
      flush();
    });
    pty.onExit(({ exitCode }) => {
      exited = exitCode;
      flush();
    });
    return { kind: "launched" };
  } catch {
    return { kind: "error", code: "terminal" };
  }
}
