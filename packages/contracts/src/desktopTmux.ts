import * as Schema from "effect/Schema";

const alias = Schema.String.check(Schema.isMaxLength(255));
const pane = Schema.String.check(Schema.isMaxLength(100));
export const DesktopDeviceTerminal = Schema.Struct({
  alias,
  mode: Schema.Literals(["task", "shell"]),
});
export type DesktopDeviceTerminal = typeof DesktopDeviceTerminal.Type;
export const DesktopTmuxAttach = Schema.Struct({
  alias,
  pane,
  mode: Schema.Literal("attach"),
});
export type DesktopTmuxAttach = typeof DesktopTmuxAttach.Type;
export const DesktopTmuxRequest = Schema.Struct({
  alias,
  pane: Schema.optionalKey(pane),
});
export type DesktopTmuxRequest = typeof DesktopTmuxRequest.Type;
export const DesktopTmuxCloseRequest = Schema.Struct({ alias, pane });
export type DesktopTmuxCloseRequest = typeof DesktopTmuxCloseRequest.Type;
/** `pane` is any pane of the session: its key also names the session and its tmux server. */
export const DesktopTmuxCloseSessionRequest = Schema.Struct({ alias, pane });
export type DesktopTmuxCloseSessionRequest = typeof DesktopTmuxCloseSessionRequest.Type;
export const DesktopTmuxAgentState = Schema.Literals([
  "needs_approval",
  "waiting_input",
  "working",
  "running",
  "idle",
]);
export type DesktopTmuxAgentState = typeof DesktopTmuxAgentState.Type;
export const DesktopTmuxPane = Schema.Struct({
  key: Schema.String,
  session: Schema.String,
  name: Schema.String,
  window: Schema.Int,
  index: Schema.Int,
  command: Schema.String,
  /** The folder the pane's program works in. */
  cwd: Schema.optionalKey(Schema.String),
  attached: Schema.Int,
  dead: Schema.Boolean,
  /** The pane its session shows now. */
  active: Schema.optionalKey(Schema.Boolean),
  jobState: Schema.optionalKey(Schema.Literals(["running", "done", "failed", "unknown"])),
  agentState: Schema.optionalKey(DesktopTmuxAgentState),
  preview: Schema.optionalKey(Schema.String),
  /** Tabs of plain ntpo terminals in which the person attached to this pane's session. */
  terminals: Schema.optionalKey(Schema.Array(Schema.String)),
});
export type DesktopTmuxPane = typeof DesktopTmuxPane.Type;
const tmuxError = Schema.Struct({
  kind: Schema.Literal("error"),
  code: Schema.Literals([
    "ssh",
    "host",
    "key",
    "auth",
    "unavailable",
    "stale",
    "timeout",
    "limit",
    "busy",
    "disabled",
  ]),
});
export const DesktopTmuxResult = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("list"),
    panes: Schema.Array(DesktopTmuxPane),
    multiplexer: Schema.optionalKey(Schema.Boolean),
  }),
  Schema.Struct({ kind: Schema.Literal("screen"), screen: Schema.String }),
  tmuxError,
]);
export const DesktopTmuxLaunchResult = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("launched") }),
  Schema.Struct({ kind: Schema.Literal("error"), code: Schema.Literal("terminal") }),
  tmuxError,
]);
export type DesktopTmuxLaunchResult = typeof DesktopTmuxLaunchResult.Type;
export type DesktopTmuxResult = typeof DesktopTmuxResult.Type;
export const DesktopTmuxCloseResult = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("closed") }),
  tmuxError,
]);
export type DesktopTmuxCloseResult = typeof DesktopTmuxCloseResult.Type;
const id = Schema.String.check(Schema.isUUID());
const grid = {
  cols: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1000 })),
  rows: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 500 })),
};
export const DeviceTerminalOpen = Schema.Struct({
  id,
  ...grid,
  /** Names the tab in the remote shell, so a tmux session opened inside it can be found again. */
  tab: Schema.optionalKey(id),
  target: Schema.Union([DesktopDeviceTerminal, DesktopTmuxAttach]),
});
export type DeviceTerminalOpen = typeof DeviceTerminalOpen.Type;
export const DeviceTerminalAction = Schema.Union([
  Schema.Struct({
    id,
    type: Schema.Literal("input"),
    data: Schema.String.check(Schema.isMaxLength(65536)),
  }),
  Schema.Struct({ id, type: Schema.Literal("resize"), ...grid }),
  Schema.Struct({ id, type: Schema.Literals(["close", "ack"]) }),
]);
export type DeviceTerminalAction = typeof DeviceTerminalAction.Type;
export type DeviceTerminalEvent =
  | { id: string; type: "output"; data: string }
  | { id: string; type: "exit"; code: number };
export interface DesktopTmuxBridge {
  openDeviceTerminal?: (input: DeviceTerminalOpen) => Promise<DesktopTmuxLaunchResult>;
  deviceTerminalAction?: (action: DeviceTerminalAction) => Promise<boolean>;
  onDeviceTerminal?: (listener: (event: DeviceTerminalEvent) => void) => () => void;
  readTmux?: (input: DesktopTmuxRequest) => Promise<DesktopTmuxResult>;
  closeTmuxPane?: (input: DesktopTmuxCloseRequest) => Promise<DesktopTmuxCloseResult>;
  closeTmuxSession?: (input: DesktopTmuxCloseSessionRequest) => Promise<DesktopTmuxCloseResult>;
}
