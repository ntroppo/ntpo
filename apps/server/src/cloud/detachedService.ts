// @effect-diagnostics nodeBuiltinImport:off globalTimers:off globalDate:off -- user-space detached daemon supervision uses detached spawn, /proc liveness checks, and POSIX signals.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeSea from "node:sea";
import { DESKTOP_UPDATE_RESTART_MARKER_FILE } from "@ntpo/contracts";
import { guardChild } from "@ntpo/shared/errorGuards";
import * as HostProcess from "@ntpo/shared/HostProcess";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

export type DetachedServiceMode = "setsid" | "tmux";

export interface DetachedServiceRecord {
  readonly version: 1;
  readonly mode: DetachedServiceMode;
  readonly pid: number;
  readonly pidStart: string | null;
  readonly cliVersion: string;
  readonly entryPath: string;
  readonly logPath: string;
  readonly baseDir: string;
  readonly tmuxSession?: string;
  readonly startedAt: string;
}

export interface DetachedServiceStatus {
  readonly installed: boolean;
  readonly running: boolean;
  readonly mode?: DetachedServiceMode;
  readonly pid?: number;
  readonly installedVersion?: string;
  readonly logPath: string;
  readonly recordPath: string;
  readonly tmuxSession?: string;
  readonly killUserProcessesWarning: boolean;
}

export class DetachedServiceError extends Schema.TaggedError<DetachedServiceError>()(
  "DetachedServiceError",
  {
    detail: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    return this.detail;
  }
}

export function detachedServiceRecordPath(baseDir: string): string {
  return NodePath.join(baseDir, "userdata", "detached-service.json");
}

export function detachedServiceLogPath(logsDir: string): string {
  return NodePath.join(logsDir, "detached-service.log");
}

export function detachedServiceTmuxName(baseDir: string): string {
  const hash = NodeCrypto.createHash("sha256")
    .update(NodePath.resolve(baseDir))
    .digest("hex")
    .slice(0, 10);
  return `ntpo-svc-${hash}`;
}

/**
 * Best-effort read of Linux systemd-logind configuration to detect `KillUserProcesses=yes`.
 * When enabled without linger, plain `setsid` background daemons can be killed on SSH logout.
 */
export function detectKillUserProcesses(
  readFile: (filePath: string) => string | null = (filePath) => {
    try {
      return NodeFS.readFileSync(filePath, "utf8");
    } catch {
      return null;
    }
  },
  listDropIns: (dirPath: string) => ReadonlyArray<string> = (dirPath) => {
    try {
      return NodeFS.readdirSync(dirPath)
        .filter((name) => name.endsWith(".conf"))
        .sort()
        .map((name) => NodePath.join(dirPath, name));
    } catch {
      return [];
    }
  },
): boolean {
  const files = ["/etc/systemd/logind.conf", ...listDropIns("/etc/systemd/logind.conf.d")];
  let setting: boolean | null = null;
  for (const file of files) {
    const content = readFile(file);
    if (content === null) continue;
    for (const rawLine of content.split(/\r?\n/u)) {
      const line = rawLine.trim();
      if (line.length === 0 || line.startsWith("#") || line.startsWith(";")) continue;
      const match = /^KillUserProcesses\s*=\s*(yes|no|true|false|1|0)\s*$/iu.exec(line);
      const rawValue = match?.[1];
      if (rawValue !== undefined) {
        const value = rawValue.toLowerCase();
        setting = value === "yes" || value === "true" || value === "1";
      }
    }
  }
  return setting === true;
}

export function readProcessStartTime(pid: number, platform: NodeJS.Platform): string | null {
  if (platform !== "linux" || !Number.isInteger(pid) || pid <= 0) return null;
  try {
    const stat = NodeFS.readFileSync(`/proc/${pid}/stat`, "utf8");
    const closeParen = stat.lastIndexOf(")");
    if (closeParen === -1) return null;
    const fields = stat
      .slice(closeParen + 2)
      .trim()
      .split(/\s+/u);
    // Field 22 in /proc/<pid>/stat is starttime; index 19 after ') ' (fields start at field 3: state).
    const state = fields[0];
    const startTime = fields[19];
    if (!state || state === "Z" || !startTime) return null;
    return startTime;
  } catch {
    return null;
  }
}

export function isRecordedProcessAlive(
  pid: number,
  expectedStart: string | null,
  platform: NodeJS.Platform,
): boolean {
  if (!Number.isInteger(pid) || pid <= 1) return false;
  if (platform === "linux") {
    const currentStart = readProcessStartTime(pid, platform);
    if (currentStart === null) return false;
    if (expectedStart !== null && currentStart !== expectedStart) return false;
    return true;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function isValidRecord(value: unknown): value is DetachedServiceRecord {
  if (typeof value !== "object" || value === null) return false;
  const r = value as Record<string, unknown>;
  return (
    r.version === 1 &&
    (r.mode === "setsid" || r.mode === "tmux") &&
    typeof r.pid === "number" &&
    Number.isInteger(r.pid) &&
    r.pid > 0 &&
    (r.pidStart === null || typeof r.pidStart === "string") &&
    typeof r.cliVersion === "string" &&
    typeof r.entryPath === "string" &&
    typeof r.logPath === "string" &&
    typeof r.baseDir === "string" &&
    (r.tmuxSession === undefined || typeof r.tmuxSession === "string") &&
    typeof r.startedAt === "string"
  );
}

async function readRecord(recordPath: string): Promise<DetachedServiceRecord | null> {
  try {
    const text = await NodeFSP.readFile(recordPath, "utf8");
    const parsed: unknown = JSON.parse(text);
    return isValidRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function writeRecord(recordPath: string, record: DetachedServiceRecord): Promise<void> {
  await NodeFSP.mkdir(NodePath.dirname(recordPath), { recursive: true, mode: 0o700 });
  const tempPath = `${recordPath}.${process.pid}.${NodeCrypto.randomBytes(6).toString("hex")}.tmp`;
  await NodeFSP.writeFile(tempPath, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
  await NodeFSP.rename(tempPath, recordPath);
}

function hasTmuxBinary(): boolean {
  const result = NodeChildProcess.spawnSync("tmux", ["-V"], { stdio: "ignore" });
  return result.status === 0;
}

function tmuxSessionAlive(sessionName: string): boolean {
  const result = NodeChildProcess.spawnSync("tmux", ["has-session", "-t", sessionName], {
    stdio: "ignore",
  });
  return result.status === 0;
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function buildServeCommand(
  baseDir: string,
  entryPath: string,
): {
  readonly command: string;
  readonly args: ReadonlyArray<string>;
} {
  const serveArgs = ["serve", "--base-dir", baseDir, "--no-browser"];
  if (NodeSea.isSea()) {
    return { command: process.execPath, args: serveArgs };
  }
  return { command: process.execPath, args: [entryPath, ...serveArgs] };
}

async function stopRecordedProcess(
  record: DetachedServiceRecord,
  platform: NodeJS.Platform,
): Promise<void> {
  if (record.mode === "tmux" && record.tmuxSession) {
    NodeChildProcess.spawnSync("tmux", ["kill-session", "-t", record.tmuxSession], {
      stdio: "ignore",
    });
  }
  if (!isRecordedProcessAlive(record.pid, record.pidStart, platform)) return;
  try {
    process.kill(-record.pid, "SIGTERM");
  } catch {
    try {
      process.kill(record.pid, "SIGTERM");
    } catch {}
  }
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline && isRecordedProcessAlive(record.pid, record.pidStart, platform)) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (isRecordedProcessAlive(record.pid, record.pidStart, platform)) {
    try {
      process.kill(-record.pid, "SIGKILL");
    } catch {
      try {
        process.kill(record.pid, "SIGKILL");
      } catch {}
    }
  }
}

/** The marker tells the stopping server that a restart follows, so it leaves its terminals running. */
async function stopRecordedProcessForRestart(
  record: DetachedServiceRecord,
  platform: NodeJS.Platform,
  baseDir: string,
): Promise<void> {
  const runtimeDir = NodePath.join(baseDir, "runtime");
  const marker = NodePath.join(runtimeDir, DESKTOP_UPDATE_RESTART_MARKER_FILE);
  await NodeFSP.mkdir(runtimeDir, { recursive: true, mode: 0o700 });
  try {
    await NodeFSP.writeFile(marker, "", { mode: 0o600 });
    await stopRecordedProcess(record, platform);
  } finally {
    await NodeFSP.unlink(marker).catch(() => {});
  }
}

export interface DetachedServiceConfig {
  readonly baseDir: string;
  readonly logsDir: string;
  readonly cliVersion: string;
  readonly entryPath: string;
}

export const getDetachedServiceStatus = Effect.fn("detachedService.status")(function* (
  config: Pick<DetachedServiceConfig, "baseDir" | "logsDir">,
) {
  const platform = yield* HostProcess.Platform;
  return yield* Effect.promise(async () => {
    const recordPath = detachedServiceRecordPath(config.baseDir);
    const logPath = detachedServiceLogPath(config.logsDir);
    const record = await readRecord(recordPath);
    const killUserProcesses = platform === "linux" ? detectKillUserProcesses() : false;
    if (!record) {
      return {
        installed: false,
        running: false,
        logPath,
        recordPath,
        killUserProcessesWarning: false,
      };
    }
    const alive =
      record.mode === "tmux" && record.tmuxSession
        ? tmuxSessionAlive(record.tmuxSession) ||
          isRecordedProcessAlive(record.pid, record.pidStart, platform)
        : isRecordedProcessAlive(record.pid, record.pidStart, platform);
    return {
      installed: true,
      running: alive,
      mode: record.mode,
      pid: record.pid,
      installedVersion: record.cliVersion,
      logPath: record.logPath,
      recordPath,
      ...(record.tmuxSession ? { tmuxSession: record.tmuxSession } : {}),
      killUserProcessesWarning: killUserProcesses && record.mode === "setsid",
    };
  });
});

export const installDetachedService = Effect.fn("detachedService.install")(function* (
  config: DetachedServiceConfig,
  options?: {
    readonly preferTmuxBridge?: boolean;
    readonly start?: boolean;
    /** @internal */
    readonly preserveRestartMarker?: boolean;
  },
) {
  const platform = yield* HostProcess.Platform;
  const startedAt = DateTime.formatIso(yield* DateTime.now);
  return yield* Effect.tryPromise({
    try: async () => {
      if (platform === "win32") {
        throw new Error("Detached user-space background mode supports Linux and macOS.");
      }
      const recordPath = detachedServiceRecordPath(config.baseDir);
      const logPath = detachedServiceLogPath(config.logsDir);
      const existing = await readRecord(recordPath);
      if (existing && options?.preserveRestartMarker === true) {
        await stopRecordedProcessForRestart(existing, platform, config.baseDir);
      } else if (existing) {
        await stopRecordedProcess(existing, platform);
      }

      await NodeFSP.mkdir(NodePath.dirname(logPath), { recursive: true, mode: 0o700 });
      const killUserProcesses = platform === "linux" ? detectKillUserProcesses() : false;
      const useTmux =
        options?.preferTmuxBridge === true ? hasTmuxBinary() : killUserProcesses && hasTmuxBinary();
      if (options?.preferTmuxBridge === true && !useTmux) {
        throw new Error("`--tmux-bridge` was requested, but `tmux` is not installed on PATH.");
      }

      const mode: DetachedServiceMode = useTmux ? "tmux" : "setsid";
      const { command, args } = buildServeCommand(config.baseDir, config.entryPath);
      let pid: number;
      let tmuxSession: string | undefined;

      if (mode === "tmux") {
        tmuxSession = detachedServiceTmuxName(config.baseDir);
        NodeChildProcess.spawnSync("tmux", ["kill-session", "-t", tmuxSession], {
          stdio: "ignore",
        });
        const quotedCommand = [command, ...args].map(shellQuote).join(" ");
        const shellCmd = `exec ${quotedCommand} >> ${shellQuote(logPath)} 2>&1`;
        const launch = NodeChildProcess.spawnSync(
          "tmux",
          ["new-session", "-d", "-s", tmuxSession, "sh", "-c", shellCmd],
          { encoding: "utf8" },
        );
        if (launch.status !== 0) {
          throw new Error(
            `Failed to launch detached tmux bridge session: ${launch.stderr?.trim() || "unknown error"}`,
          );
        }
        const pidProbe = NodeChildProcess.spawnSync(
          "tmux",
          ["list-panes", "-t", tmuxSession, "-F", "#{pane_pid}"],
          { encoding: "utf8" },
        );
        const parsedPid = Number.parseInt(pidProbe.stdout.trim().split("\n")[0] ?? "", 10);
        if (!Number.isInteger(parsedPid) || parsedPid <= 0) {
          throw new Error("Detached tmux bridge started without a verifiable server PID.");
        }
        pid = parsedPid;
      } else {
        const logFd = NodeFS.openSync(logPath, "a", 0o600);
        try {
          const child = guardChild(
            NodeChildProcess.spawn(command, [...args], {
              detached: true,
              stdio: ["ignore", logFd, logFd],
              env: process.env,
            }),
            () => {},
          );
          if (!child.pid) {
            throw new Error("Failed to spawn detached ntpo server process.");
          }
          pid = child.pid;
          child.unref();
        } finally {
          NodeFS.closeSync(logFd);
        }
      }

      const record: DetachedServiceRecord = {
        version: 1,
        mode,
        pid,
        pidStart: readProcessStartTime(pid, platform),
        cliVersion: config.cliVersion,
        entryPath: config.entryPath,
        logPath,
        baseDir: config.baseDir,
        ...(tmuxSession ? { tmuxSession } : {}),
        startedAt,
      };
      await writeRecord(recordPath, record);
      return {
        installed: true,
        running: true,
        mode,
        pid,
        installedVersion: config.cliVersion,
        logPath,
        recordPath,
        ...(tmuxSession ? { tmuxSession } : {}),
        killUserProcessesWarning: killUserProcesses && mode === "setsid",
      } satisfies DetachedServiceStatus;
    },
    catch: (cause) =>
      new DetachedServiceError({
        detail:
          cause instanceof Error
            ? cause.message
            : "Could not start detached user-space ntpo service.",
        cause,
      }),
  });
});

export const restartDetachedService = Effect.fn("detachedService.restart")(function* (
  config: DetachedServiceConfig,
) {
  const recordPath = detachedServiceRecordPath(config.baseDir);
  const existing = yield* Effect.promise(() => readRecord(recordPath));
  if (!existing) return null;
  return yield* installDetachedService(config, {
    preferTmuxBridge: existing.mode === "tmux",
    preserveRestartMarker: true,
  });
});

export const uninstallDetachedService = Effect.fn("detachedService.uninstall")(function* (
  baseDir: string,
) {
  const platform = yield* HostProcess.Platform;
  return yield* Effect.promise(async () => {
    const recordPath = detachedServiceRecordPath(baseDir);
    const existing = await readRecord(recordPath);
    if (!existing) return false;
    await stopRecordedProcess(existing, platform);
    await NodeFSP.unlink(recordPath).catch(() => {});
    return true;
  });
});

export function formatDetachedServiceStatus(status: DetachedServiceStatus): string {
  const modeLabel =
    status.mode === "tmux"
      ? `detached (tmux bridge: ${status.tmuxSession ?? "unknown"})`
      : "detached (user-space daemon, no systemd/linger required)";
  const lines = [
    "ntpo service",
    `  Status: ${status.running ? "running" : "stopped"} · ntpo@${status.installedVersion ?? "unknown"} (${modeLabel})`,
    ...(status.pid !== undefined ? [`  PID: ${status.pid}`] : []),
    `  Record: ${status.recordPath}`,
    `  Logs: ${status.logPath}`,
  ];
  if (status.killUserProcessesWarning) {
    lines.push(
      "  [kill-user-processes] /etc/systemd/logind.conf sets KillUserProcesses=yes. Without linger, SSH logout may terminate plain detached processes; install tmux and run `ntpo service install --detached --tmux-bridge` or ask an admin to enable linger.",
    );
  }
  if (!status.running) {
    lines.push("  Next: Run `ntpo service restart` or `ntpo service install --detached`.");
  }
  return lines.join("\n");
}
