import { useStableCallback } from "../../hooks/useStableCallback";
import { uuidV4Unsafe } from "effect/crypto/SecureRandom";
import type { DeviceTerminalAction, DesktopTmuxLaunchResult } from "@ntpo/contracts";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { GhosttyTerminalSurface } from "../../terminal/ghostty/surface";
import { terminalThemeFromApp } from "../ThreadTerminalDrawer";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { deviceTerminalErrors as errors, tooManyTerminals } from "./deviceTerminalErrors";
import type { TerminalTab } from "./deviceTerminalTabs";
import { TerminalConnectionPanel } from "./TerminalConnectionPanel";
import type { TerminalRetry } from "./useTmuxConnections";

type Failure = Extract<DesktopTmuxLaunchResult, { kind: "error" }>["code"];
type State = "starting" | "slow" | "open" | "closed" | Failure;

const SLOW_CONNECTION_MS = 8000;
const SSH_DROPPED = 255;
const PANE_GONE = 45;
/** Leaves what a dropped program had set: its own screen, mouse reports and hidden cursor. */
const LEAVE_PROGRAM =
  "\u001b[?1049l\u001b[?1000l\u001b[?1002l\u001b[?1003l\u001b[?1006l\u001b[?2004l\u001b[?25h\u001b[0m\r\n";

function panelReason(state: State, neverConnected: boolean, ko: boolean): string {
  if (state === "starting" || state === "slow" || state === "open" || state === "closed") return "";
  if (state === "ssh" && neverConnected)
    return ko ? "SSH 키와 네트워크를 확인해 주세요." : "Check your SSH key and the network.";
  if (state === "ssh") return ko ? "SSH 연결이 끊겼어요." : "The SSH connection was lost.";
  if (state === "stale") return ko ? "이 tmux 창은 이제 없어요." : "This tmux window is gone.";
  return (state === "busy" ? tooManyTerminals : errors[state])[ko ? 0 : 1];
}

export default function DeviceTerminal({
  request,
  ko,
  visible,
  focused = visible,
  retry,
  onReconnect,
  onChoose,
  onClose,
  onOpen,
  onScreenSwitch,
  onEnd,
}: {
  request: TerminalTab;
  ko: boolean;
  visible: boolean;
  focused?: boolean;
  retry?: TerminalRetry | undefined;
  onReconnect: () => void;
  /** Absent where there is no tmux list to choose from. */
  onChoose?: (() => void) | undefined;
  onClose: () => void;
  onOpen: () => void;
  /** A full-screen program such as tmux started or ended. */
  onScreenSwitch: () => void;
  /** The remote exit code, or null when the terminal never ran. */
  onEnd: (code: number | null) => void;
}) {
  const current = useRef<GhosttyTerminalSurface | null>(null);
  const shown = useRef(false);
  const wantFocus = useRef(false);
  const [state, setState] = useState<State>("starting");
  const { title } = request;
  const connection = request.connection ?? 0;
  const link = useRef<{ connection: number; connect: () => void } | null>(null);
  // The surface outlives renders and connections, so it always asks for the tab as it is now.
  const latest = useStableCallback(() => ({ request, connection }));
  const notifyOpen = useStableCallback(onOpen);
  const notifyScreenSwitch = useStableCallback(onScreenSwitch);
  const notifyEnd = useStableCallback(onEnd);
  const [visited, setVisited] = useState(visible);
  if (visible && !visited) setVisited(true);

  // oxlint-disable-next-line ntpo/react-effect-budget -- keep Ghostty's grid alive, suspending only drawing and focus for background tabs.
  useLayoutEffect(() => {
    shown.current = visible;
    wantFocus.current = visible && focused;
    const terminal = current.current;
    if (!terminal) return;
    terminal.setVisible(visible);
    if (visible) {
      terminal.setTheme(terminalThemeFromApp(terminal.canvas));
      terminal.resendSize();
      if (focused) terminal.focus();
      else terminal.input.blur();
    } else terminal.input.blur();
  }, [visible, focused]);

  // oxlint-disable-next-line ntpo/react-effect-budget -- A new connection starts another SSH client on the same surface, keeping the lines above.
  useEffect(() => {
    if (link.current && link.current.connection !== connection) link.current.connect();
  }, [connection]);

  const mountTerminal = useStableCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    const bridge = window.desktopBridge;
    const open = bridge?.openDeviceTerminal;
    const subscribe = bridge?.onDeviceTerminal;
    const send = bridge?.deviceTerminalAction;
    if (!open || !subscribe || !send) return;
    let id = uuidV4Unsafe();
    let disposed = false;
    let running = false;
    let ended = false;
    let opened = false;
    let terminal: GhosttyTerminalSurface | undefined;
    let unsubscribe: (() => void) | undefined;
    let slow: ReturnType<typeof setTimeout> | undefined;
    const disconnect = () => {
      if (running) void send({ type: "close", id }).catch(() => {});
      running = false;
    };
    const fail = () => {
      if (disposed || ended) return;
      ended = true;
      disconnect();
      setState("terminal");
      notifyEnd(null);
    };
    const dispatch = (message: DeviceTerminalAction) => {
      if (disposed || ended) return;
      void send(message).then((ok) => {
        if (!ok && message.id === id) fail();
      }, fail);
    };
    const start = async () => {
      const surface = await GhosttyTerminalSurface.create(element, {
        theme: terminalThemeFromApp(element),
        onData(data) {
          if (!running) return;
          // Keep paste frames below the IPC limit without cutting surrogate pairs.
          for (let start = 0; start < data.length;) {
            let end = Math.min(start + 65536, data.length);
            if (
              end < data.length &&
              data.charCodeAt(end - 1) >= 0xd800 &&
              data.charCodeAt(end - 1) <= 0xdbff
            )
              end--;
            dispatch({ type: "input", id, data: data.slice(start, end) });
            start = end;
          }
        },
        onResize(cols, rows) {
          if (running) dispatch({ type: "resize", id, cols, rows });
        },
        onSelectionChange() {},
        beforeKey: () => true,
        onLinkActivate() {},
      });
      if (disposed) {
        surface.dispose();
        return;
      }
      terminal = surface;
      current.current = surface;
      surface.setVisible(shown.current);
      connect(surface, false);
    };
    const connect = (surface: GhosttyTerminalSurface, again: boolean) => {
      const { request, connection } = latest();
      disconnect();
      unsubscribe?.();
      clearTimeout(slow);
      id = uuidV4Unsafe();
      ended = false;
      opened = false;
      link.current = { connection, connect: () => connect(surface, true) };
      if (again) {
        setState("starting");
        surface.write(LEAVE_PROGRAM);
      }
      void run(surface, id, request).catch(fail);
    };
    const run = async (surface: GhosttyTerminalSurface, own: string, request: TerminalTab) => {
      unsubscribe = subscribe((event) => {
        if (disposed || ended || event.id !== own) return;
        if (event.type === "exit") {
          ended = true;
          running = false;
          clearTimeout(slow);
          notifyEnd(event.code);
          setState(
            event.code === SSH_DROPPED ? "ssh" : event.code === PANE_GONE ? "stale" : "closed",
          );
          return;
        }
        running = true;
        clearTimeout(slow);
        if (!opened) notifyOpen();
        opened = true;
        setState("open");
        if (event.data.includes("\u001b[?1049")) notifyScreenSwitch();
        surface.write(event.data);
        dispatch({ type: "ack", id: own });
      });
      slow = setTimeout(
        () => setState((now) => (now === "starting" ? "slow" : now)),
        SLOW_CONNECTION_MS,
      );
      const result = await open({
        id: own,
        tab: request.id,
        target: request.target,
        cols: surface.cols,
        rows: surface.rows,
      });
      if (disposed || id !== own) {
        if (result.kind !== "error") void send({ type: "close", id: own }).catch(() => {});
        return;
      }
      if (result.kind === "error") {
        ended = true;
        clearTimeout(slow);
        setState(result.code);
        notifyEnd(null);
        return;
      }
      if (ended) return;
      running = true;
      surface.resendSize();
      // The SSH client has started, but a busy host can take a minute to show its prompt.
      if (wantFocus.current) surface.focus();
    };
    void start().catch(fail);
    return () => {
      current.current = null;
      link.current = null;
      disposed = true;
      clearTimeout(slow);
      unsubscribe?.();
      disconnect();
      terminal?.dispose();
    };
  });

  if (!visited) return null;
  return (
    <div
      {...workspaceAreaProps("device-terminal", 1, title)}
      hidden={!visible}
      className={
        visible ? "relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" : "hidden"
      }
    >
      <div
        ref={mountTerminal}
        data-terminal-owner="device"
        className="relative min-h-0 flex-1 overflow-hidden"
      />
      {retry || (state !== "open" && state !== "starting" && state !== "slow") ? (
        <TerminalConnectionPanel
          alias={request.target.alias}
          retry={retry}
          closed={state === "closed"}
          reason={panelReason(state, request.ended, ko)}
          ko={ko}
          onReconnect={onReconnect}
          onChoose={onChoose}
          onClose={onClose}
        />
      ) : state === "open" ? null : (
        <p role="status" className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
          {state === "starting"
            ? ko
              ? "연결 중…"
              : "Connecting…"
            : ko
              ? "서버 응답을 기다리고 있어요. 붐비는 서버는 1분 넘게 걸릴 수 있어요."
              : "Waiting for the host. A busy one can take over a minute."}
        </p>
      )}
    </div>
  );
}
