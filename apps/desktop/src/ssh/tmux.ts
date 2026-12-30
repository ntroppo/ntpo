// @effect-diagnostics nodeBuiltinImport:off - Bound the output of the local OpenSSH child before it reaches Electron IPC.
import * as NodeChildProcess from "node:child_process";
import * as NodeUtil from "node:util";
import type {
  DesktopDeviceTerminal,
  DesktopTmuxAgentState,
  DesktopTmuxAttach,
  DesktopTmuxCloseRequest,
  DesktopTmuxCloseResult,
  DesktopTmuxCloseSessionRequest,
  DesktopTmuxPane,
  DesktopTmuxRequest,
  DesktopTmuxResult,
} from "@ntpo/contracts";
import { guardChild } from "@ntpo/shared/errorGuards";

import { SSH_KEEPALIVE_ARGS } from "@ntpo/ssh/command";
import { jobPattern, listTasks, newTask, taskOutput } from "./deviceTasks.ts";
const sessionFormat = "#{session_id}|#{session_created}|#{pid}";
const idFormat = sessionFormat + "|#{pane_id}";
const listFormat =
  idFormat +
  "|#{session_attached}|#{window_index}|#{pane_index}|#{pane_dead}#{window_active}#{pane_active}|#{pane_current_command}|#{session_name}";
const keyPattern = /^\$(\d{1,12})\|(\d{1,12})\|(\d{1,12})\|%(\d{1,12})$/u;
export function validAlias(name: string) {
  return /^[a-zA-Z0-9_][a-zA-Z0-9._-]{0,254}$/u.test(name);
}
function clean(s: string) {
  return NodeUtil.stripVTControlCharacters(s).replace(/[\p{Cc}\p{Cf}]/gu, (c) =>
    c === "\n" || c === "\t" ? c : "",
  );
}
const TERMINAL_VARIABLE = "NTPO_TERMINAL";
const terminalPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
const CLIENT_PREFIX = "ntpo-client";
// A tmux client keeps the environment of the terminal it was started in. macOS has no /proc.
const listClients =
  `; tmux list-clients -F '#{client_pid}|${idFormat}' 2>/dev/null | while IFS='|' read -r p k; do ` +
  `t=$({ tr '\\0' '\\n' <"/proc/$p/environ" || ps eww -o command= -p "$p" | tr ' ' '\\n'; } 2>/dev/null ` +
  `| sed -n 's/^${TERMINAL_VARIABLE}=//p' | head -n 1); ` +
  `[ -z "$t" ] || printf '${CLIENT_PREFIX}|%s|%s\\n' "$t" "$k"; done`;
const CWD_PREFIX = "ntpo-cwd";
const listCwds = `; tmux list-panes -a -F '${CWD_PREFIX}|${idFormat}|#{pane_current_path}' 2>/dev/null`;
const TAIL_START_PREFIX = "ntpo-pane-tail|";
const TAIL_END_MARKER = "ntpo-pane-end";
const MAX_PREVIEW_PANES = 24;
const SHELL_COMMAND_PATTERN = /^(?:(?:ba|da|k|z)?sh|fish|nu|pwsh)$/iu;
const SCHEDULER_COMMAND_PATTERN = /^(?:qsub|sbatch)$/iu;
const AGENT_COMMAND_PATTERN =
  /^(?:claude|codex|opencode|gemini|grok|agy|pi|cursor|aider|goose|amp|copilot|node)$/iu;
const APPROVAL_PATTERN =
  /\b(?:allow once|allow always|yes, allow|do you want to proceed|would you like to run|approve|press enter to confirm|permission required|confirm tool)\b|\brun this command\?|\[[yY]\/[nN]\]|\([yY]\/[nN]\)|승인|허용하시겠습니까/iu;
const WORKING_PATTERN =
  /[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏✢✳✶✻✽]|\b(?:esc to interrupt|ctrl\+c to interrupt|esc to cancel|thinking|working|searching|streaming|generating|evaluating|executing|running tests|compacting)\b/iu;
// Agents draw these only during a turn, but a draft or a detail line can push them up the screen.
const TURN_ACTIVE_PATTERN = /\b(?:esc to interrupt|ctrl\+c to interrupt|tab to queue message)\b/iu;
const INPUT_PROMPT_PATTERN =
  /(?:^[›❯>]\s*(?:$|\S)|^\?\s*for shortcuts\b|\bshift\+tab\b|\bcontext left\b|\bauto-accept\b|\bplan mode\b|\bask anything\b|\bmessage (?:claude|codex)\b)/iu;
const CHROME_LINE_PATTERN =
  /^(?:[─━═─\-_=~·•*│┃┌┐└┘├┤┬┴┼╭╮╰╯\s]+|\?\s*for shortcuts.*|.*shift\+tab.*|.*esc to interrupt.*|.*ctrl\+c to interrupt.*|.*context left.*|tab to queue message|[›❯>]\s*)$/iu;
// The agent's own composer draft and its "model · folder · title" footer say nothing about the work.
const AGENT_COMPOSER_PATTERN = /^[›❯]\s|\s·\s(?:~|\/)\S*(?:\s·\s|$)/u;
// A program that never read the terminal's replies leaves them as text, often several in a row:
// device attributes ("1;2c", ">0;276;0c") and cursor reports ("24;80R"). "2c" alone is real text.
const TERMINAL_REPLY_PATTERN =
  /(?<![\w;.])(?:(?:\^\[)?\[?(?:[?>=]\d{1,4}(?:;\d{1,4})+c|(?:1|6\d?);\d{1,4}c|\d{1,4}(?:;\d{1,4}){2,}c|\d{1,4};\d{1,4}R))+(?!\w)/gu;
// "Singularity>", "(base) $" or "bash-5.1$". A prompt with a host and folder still says where it is.
const BARE_PROMPT_PATTERN = /^(?:\([\w.-]+\)\s*)?[\w.+-]*\s?[>$#]$/u;
const IDLE_PROMPT_PATTERN =
  /^(?:(?:\([^)]+\)\s*)?(?:\[[^\]]+\]|[\w.-]+@[\w.-]+:[^$#%]*)[$#%]\s*|(?:Singularity|Apptainer)>\s*|>>>\s*|In \[\d+\]:\s*)$/u;
const saysNothing = (line: string) => line.length <= 2 || BARE_PROMPT_PATTERN.test(line);

export function classifyPaneTail(
  command: string,
  rawLines: readonly string[],
): { readonly agentState: DesktopTmuxAgentState; readonly preview?: string } {
  const cleaned = rawLines
    .map((line) => clean(line).replace(TERMINAL_REPLY_PATTERN, "").replace(/\s+/gu, " ").trim())
    .filter((line) => line.length > 0);
  const tail = cleaned.slice(-10);
  const recent = cleaned.slice(-4);
  const tailText = tail.join("\n");
  const recentText = recent.join("\n");
  const isShell = SHELL_COMMAND_PATTERN.test(command);
  const isScheduler = SCHEDULER_COMMAND_PATTERN.test(command);
  const isAgent = AGENT_COMMAND_PATTERN.test(command);
  const lastLine = cleaned.at(-1) ?? "";

  const previewLine = [...cleaned]
    .reverse()
    .find(
      (line) =>
        !saysNothing(line) &&
        !CHROME_LINE_PATTERN.test(line) &&
        !(isAgent && AGENT_COMPOSER_PATTERN.test(line)),
    )
    ?.slice(0, 100);

  let agentState: DesktopTmuxAgentState;
  if (APPROVAL_PATTERN.test(tailText)) {
    agentState = "needs_approval";
  } else if (TURN_ACTIVE_PATTERN.test(tailText)) {
    agentState = "working";
  } else if (isShell) {
    agentState = "idle";
  } else if (
    !isAgent &&
    !isScheduler &&
    cleaned.length > 0 &&
    !WORKING_PATTERN.test(lastLine) &&
    (BARE_PROMPT_PATTERN.test(lastLine) || IDLE_PROMPT_PATTERN.test(lastLine))
  ) {
    agentState = "idle";
  } else if (WORKING_PATTERN.test(recentText)) {
    agentState = "working";
  } else if (INPUT_PROMPT_PATTERN.test(tailText)) {
    agentState = "waiting_input";
  } else if (isAgent && cleaned.length > 0) {
    agentState = "waiting_input";
  } else {
    agentState = "running";
  }

  return previewLine ? { agentState, preview: previewLine } : { agentState };
}

export function panes(text: string): DesktopTmuxPane[] {
  const rows: DesktopTmuxPane[] = [];
  const byKey = new Map<string, number>();
  const seen = new Set<string>();
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line.startsWith(TAIL_START_PREFIX)) {
      const key = line.slice(TAIL_START_PREFIX.length).trim();
      const tailLines: string[] = [];
      for (i += 1; i < lines.length; i++) {
        const next = lines[i] ?? "";
        if (next === TAIL_END_MARKER) break;
        tailLines.push(next);
      }
      const rowIndex = byKey.get(key);
      if (rowIndex !== undefined) {
        const existing = rows[rowIndex];
        if (existing && !existing.dead && !existing.jobState) {
          const classified = classifyPaneTail(existing.command, tailLines);
          rows[rowIndex] = {
            ...existing,
            agentState: classified.agentState,
            ...(classified.preview ? { preview: classified.preview } : {}),
          };
        }
      }
      continue;
    }
    const fields = line.split("|");
    if (fields[0] === CLIENT_PREFIX) {
      const rowIndex = byKey.get(fields.slice(2).join("|"));
      const row = rowIndex === undefined ? undefined : rows[rowIndex];
      const terminal = fields[1] ?? "";
      if (rowIndex !== undefined && row && terminalPattern.test(terminal))
        rows[rowIndex] = { ...row, terminals: [...(row.terminals ?? []), terminal] };
      continue;
    }
    if (fields[0] === CWD_PREFIX) {
      const key = fields.slice(1, 5).join("|");
      const rowIndex = byKey.get(key);
      const row = rowIndex === undefined ? undefined : rows[rowIndex];
      const cwd = clean(fields.slice(5).join("|")).trim().slice(0, 1024);
      if (
        rowIndex !== undefined &&
        row &&
        (cwd.startsWith("/") || cwd.startsWith("~/") || cwd === "~")
      )
        rows[rowIndex] = { ...row, cwd };
      continue;
    }
    if (fields[0] === "ntpo-job") {
      const key = fields[1] ?? "";
      const state = fields[2];
      if (
        !jobPattern.test(key) ||
        seen.has(key) ||
        !(state === "running" || state === "done" || state === "failed" || state === "unknown")
      )
        continue;
      seen.add(key);
      rows.push({
        key,
        session: key,
        name: key,
        window: 0,
        index: 0,
        attached: 0,
        dead: state === "done" || state === "failed",
        command: "",
        jobState: state,
      });
      continue;
    }
    const key = fields.slice(0, 4).join("|");
    if (
      !keyPattern.test(key) ||
      seen.has(key) ||
      fields.length < 10 ||
      !fields.slice(4, 7).every((x) => /^\d{1,8}$/u.test(x)) ||
      !/^[01](?:[01]{2})?$/u.test(fields[7] ?? "")
    )
      continue;
    seen.add(key);
    byKey.set(key, rows.length);
    rows.push({
      key,
      session: fields[0] ?? "",
      name: clean(fields.slice(9).join("|")).slice(0, 128),
      attached: Number(fields[4]),
      window: Number(fields[5]),
      index: Number(fields[6]),
      dead: fields[7]?.[0] === "1",
      ...(fields[7]?.endsWith("11") && fields[7].length === 3 ? { active: true } : {}),
      command: clean(fields[8] ?? "").slice(0, 80),
    });
  }
  return rows;
}
export function tmuxArgs({ alias, pane }: DesktopTmuxRequest) {
  if (!validAlias(alias)) return null;
  let script = "command -v tmux >/dev/null || exit 44; ";
  if (pane === undefined) {
    const tailLoop =
      `; n=0; tmux list-panes -a -F '${idFormat}|#{pane_dead}' 2>/dev/null | while IFS='|' read -r s c p id d; do ` +
      `[ "$d" = "0" ] || continue; ` +
      `n=$((n+1)); [ "$n" -le ${MAX_PREVIEW_PANES} ] || break; ` +
      `printf '${TAIL_START_PREFIX}%s|%s|%s|%s\\n' "$s" "$c" "$p" "$id"; ` +
      `tmux capture-pane -p -J -S -20 -t "$id" 2>/dev/null | awk 'NF' | tail -n 20; ` +
      `printf '\\n${TAIL_END_MARKER}\\n'; ` +
      `done`;
    // The trailing pipelines exit 0, so keep list-panes' status: a host without sessions says "no server running".
    script =
      listTasks +
      "tmux list-panes -a -F '" +
      listFormat +
      "'; s=$?" +
      listClients +
      listCwds +
      tailLoop +
      "; exit $s";
  } else {
    const output = taskOutput(pane);
    if (output) return sshArgs(alias, output, false);
    const id = keyPattern.exec(pane)?.[4];
    if (!id) return null;
    const dest = "'%" + id + "'";
    script += checkPane(dest, pane, 1) + "tmux capture-pane -p -J -S -500 -t " + dest;
  }
  return sshArgs(alias, script, false);
}
function checkPane(dest: string, pane: string, dead: 0 | 1) {
  return (
    'test "$(tmux display-message -p -t ' +
    dest +
    " '" +
    idFormat +
    "|#{pane_dead}')\" = '" +
    pane +
    "|" +
    dead +
    "' || exit 45; "
  );
}
export function tmuxAttachArgs({ alias, pane }: Pick<DesktopTmuxAttach, "alias" | "pane">) {
  const match = keyPattern.exec(pane);
  if (!validAlias(alias) || !match) return null;
  // A session alone resumes whichever pane is active, which could receive input meant for another job.
  const dest = "'$" + match[1] + ":.%" + match[4] + "'";
  const script = checkPane(dest, pane, 0) + "exec tmux attach-session -E -t " + dest;
  return sshArgs(alias, script, true);
}
/** Kills only the pane whose identity still matches, never its session or a background job. */
export function tmuxClosePaneArgs({ alias, pane }: DesktopTmuxCloseRequest) {
  const match = keyPattern.exec(pane);
  if (!validAlias(alias) || !match) return null;
  const dest = "'%" + match[4] + "'";
  const script =
    "command -v tmux >/dev/null || exit 44; " +
    checkPane(dest, pane, 0) +
    "tmux kill-pane -t " +
    dest;
  return sshArgs(alias, script, false);
}
/** Ends one session with all its panes, only while its start time and tmux server still match. */
export function tmuxCloseSessionArgs({ alias, pane }: DesktopTmuxCloseSessionRequest) {
  const match = keyPattern.exec(pane);
  if (!validAlias(alias) || !match) return null;
  const dest = `'$${match[1]}'`;
  const script =
    "command -v tmux >/dev/null || exit 44; " +
    `test "$(tmux display-message -p -t ${dest} '${sessionFormat}')" = ` +
    `'$${match[1]}|${match[2]}|${match[3]}' || exit 45; ` +
    `tmux kill-session -t ${dest}`;
  return sshArgs(alias, script, false);
}
function sshArgs(alias: string, script: string, terminal: boolean) {
  return [
    ...(terminal ? ["-t", "-o", "EscapeChar=none"] : ["-T", "-n"]),
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectionAttempts=1",
    "-o",
    "ConnectTimeout=8",
    // Without probes, a terminal left open through sleep looks alive and never answers.
    ...SSH_KEEPALIVE_ARGS,
    "-o",
    "StrictHostKeyChecking=yes",
    "-o",
    "UpdateHostKeys=no",
    "-o",
    "ClearAllForwardings=yes",
    "-o",
    "ForwardAgent=no",
    "-o",
    "ForwardX11=no",
    "-o",
    "ControlPath=none",
    "-o",
    "PermitLocalCommand=no",
    "-o",
    "RemoteCommand=none",
    "--",
    alias,
    script,
  ];
}
type Failure = Extract<DesktopTmuxResult, { kind: "error" }>;
const problem = (code: Failure["code"]): Failure => ({ kind: "error", code });
const active = new Set<string>();
/** Runs one bounded command on a device. `noServer` answers for a host where tmux is not running. */
async function runRemote<T>(
  ssh: string,
  alias: string,
  args: readonly string[] | null,
  succeeded: (stdout: string) => T,
  noServer: (stdout: string) => T,
): Promise<T | Failure> {
  if (!args) return problem("host");
  if (active.has(alias) || active.size >= 4) return problem("busy");
  active.add(alias);
  try {
    return await new Promise<T | Failure>((resolve) => {
      const failed = () => resolve(problem("ssh"));
      guardChild(
        NodeChildProcess.execFile(
          ssh,
          args,
          {
            encoding: "utf8",
            timeout: 13000,
            killSignal: "SIGKILL",
            windowsHide: true,
            maxBuffer: 512 * 1024,
          },
          (err, stdout, stderr) => {
            if (!err) return resolve(succeeded(stdout));
            if (err.killed) return resolve(problem("timeout"));
            if (err.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return resolve(problem("limit"));
            if (err.code === 44) return resolve(problem("unavailable"));
            if (err.code === 45) return resolve(problem("stale"));
            if (
              /host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED/iu.test(stderr)
            )
              return resolve(problem("key"));
            if (/permission denied|authentication failed/iu.test(stderr))
              return resolve(problem("auth"));
            if (
              err.code === 1 &&
              /no server running|no sessions|error connecting to .*No such file/iu.test(stderr)
            )
              return resolve(noServer(stdout));
            return failed();
          },
        ),
        failed,
      );
    });
  } catch {
    return problem("ssh");
  } finally {
    active.delete(alias);
  }
}

export function readRemoteTmux(
  ssh: string,
  request: DesktopTmuxRequest,
): Promise<DesktopTmuxResult> {
  const list = (stdout: string, multiplexer: boolean): DesktopTmuxResult => {
    const rows = panes(stdout);
    return rows.length > 512 ? problem("limit") : { kind: "list", panes: rows, multiplexer };
  };
  return runRemote<DesktopTmuxResult>(
    ssh,
    request.alias,
    tmuxArgs(request),
    (stdout) =>
      request.pane !== undefined
        ? { kind: "screen", screen: clean(stdout).trimEnd().slice(-120000) }
        : list(stdout, !stdout.split("\n").includes("ntpo-no-tmux")),
    (stdout) => (request.pane !== undefined ? problem("stale") : list(stdout, true)),
  );
}

export function closeTmuxPane(
  ssh: string,
  input: DesktopTmuxCloseRequest,
): Promise<DesktopTmuxCloseResult> {
  return runRemote<DesktopTmuxCloseResult>(
    ssh,
    input.alias,
    tmuxClosePaneArgs(input),
    () => ({ kind: "closed" }),
    () => problem("stale"),
  );
}

export function closeTmuxSession(
  ssh: string,
  input: DesktopTmuxCloseSessionRequest,
): Promise<DesktopTmuxCloseResult> {
  return runRemote<DesktopTmuxCloseResult>(
    ssh,
    input.alias,
    tmuxCloseSessionArgs(input),
    () => ({ kind: "closed" }),
    () => problem("stale"),
  );
}

export function deviceTerminalArgs(input: DesktopDeviceTerminal, tab?: string) {
  if (!validAlias(input.alias) || (tab !== undefined && !terminalPattern.test(tab))) return null;
  const name = tab && `${TERMINAL_VARIABLE}=${tab}`;
  const script =
    input.mode === "task"
      ? (name ? `${name}; export ${TERMINAL_VARIABLE}\n` : "") + newTask
      : `exec ${name ? `env ${name} ` : ""}"$SHELL" -l`;
  return sshArgs(input.alias, script, true);
}
