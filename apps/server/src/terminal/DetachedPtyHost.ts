// @effect-diagnostics nodeBuiltinImport:off globalTimers:off globalDate:off -- standalone non-Effect PTY host daemon manages Unix sockets, node-pty processes, and retention timers.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeModule from "node:module";
import * as NodeNet from "node:net";
import * as NodePath from "node:path";
import { guardErrors } from "@ntpo/shared/errorGuards";
import {
  DETACHED_MISSED_OUTPUT_MAX_BYTES,
  DETACHED_PTY_MAX_FRAME_BYTES,
  DETACHED_PTY_PROTOCOL_VERSION,
  DetachedOutputBuffer,
  encodeFrame,
  parseFrame,
  type DetachedAttachReplyPayload,
  type DetachedHostRecord,
  type DetachedPtyClientMessage,
  type DetachedPtyExitEvent,
  type DetachedPtyHostMessage,
  type DetachedSessionSummary,
} from "./DetachedPtyProtocol.ts";

const DEFAULT_EXITED_RETENTION_MS = 10 * 60 * 1_000;
const DEFAULT_IDLE_SHUTDOWN_MS = 60 * 1_000;

export interface HostPtyLike {
  readonly pid: number;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(signal?: string): void;
  onData(callback: (data: string) => void): { dispose(): void };
  onExit(callback: (event: { exitCode: number; signal?: number }) => void): { dispose(): void };
}

export type HostPtySpawner = (
  shell: string,
  args: string[],
  options: {
    cwd: string;
    cols: number;
    rows: number;
    env: Record<string, string>;
    name: string;
  },
) => HostPtyLike;

export interface DetachedPtyHostOptions {
  readonly socketPath: string;
  readonly recordPath: string;
  readonly token: string;
  readonly spawner?: HostPtySpawner;
  readonly exitedRetentionMs?: number;
  readonly idleShutdownMs?: number;
  readonly missedOutputMaxBytes?: number;
  readonly onDetach?: (sessionKey: string) => void;
  readonly onShutdown?: () => void;
}

interface ManagedSession {
  readonly sessionKey: string;
  readonly pid: number;
  readonly shell: string;
  readonly cwd: string;
  cols: number;
  rows: number;
  pty: HostPtyLike | null;
  disposeData: (() => void) | null;
  disposeExit: (() => void) | null;
  attachedClient: NodeNet.Socket | null;
  readonly missedBuffer: DetachedOutputBuffer;
  exitEvent: DetachedPtyExitEvent | null;
  killRequested: boolean;
  retentionTimer: ReturnType<typeof setTimeout> | null;
}

export interface DetachedPtyHostHandle {
  readonly socketPath: string;
  readonly recordPath: string;
  readonly token: string;
  readonly close: () => Promise<void>;
  readonly sessionCount: () => number;
}

const requireForNodePty = NodeModule.createRequire(import.meta.url);

function loadDefaultPtySpawner(): HostPtySpawner {
  const nodePty = requireForNodePty("node-pty") as typeof import("node-pty");
  return (shell, args, options) => {
    const nativeProcess = nodePty.spawn(shell, args, options);
    // Prevent unhandled 'error' events from crashing the shared PTY host.
    if ("on" in nativeProcess && typeof (nativeProcess as { on?: unknown }).on === "function") {
      (nativeProcess as unknown as { on(event: "error", cb: (error: Error) => void): void }).on(
        "error",
        (error: Error) => {
          const code = "code" in error && typeof error.code === "string" ? error.code : "";
          if (["EAGAIN", "errno 5", "EIO"].some((tolerated) => code.includes(tolerated))) return;
          try {
            nativeProcess.kill();
          } catch {}
        },
      );
    }
    return nativeProcess;
  };
}

export function readLinuxBootId(): string | null {
  try {
    const value = NodeFS.readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
    return value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

function timingSafeTokenMatch(expected: string, actual: string): boolean {
  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(actual, "utf8");
  if (expectedBuf.length !== actualBuf.length) return false;
  return NodeCrypto.timingSafeEqual(expectedBuf, actualBuf);
}

function safeWriteFrame(socket: NodeNet.Socket, message: DetachedPtyHostMessage): boolean {
  if (socket.destroyed || !socket.writable) return false;
  try {
    socket.write(encodeFrame(message));
    return true;
  } catch {
    return false;
  }
}

async function writeAtomicRecord(recordPath: string, record: DetachedHostRecord): Promise<void> {
  const dir = NodePath.dirname(recordPath);
  await NodeFSP.mkdir(dir, { recursive: true, mode: 0o700 });
  const tempPath = `${recordPath}.${process.pid}.${NodeCrypto.randomBytes(6).toString("hex")}.tmp`;
  await NodeFSP.writeFile(tempPath, `${JSON.stringify(record)}\n`, { mode: 0o600 });
  await NodeFSP.rename(tempPath, recordPath);
}

export async function startDetachedPtyHostServer(
  options: DetachedPtyHostOptions,
): Promise<DetachedPtyHostHandle> {
  const spawner = options.spawner ?? loadDefaultPtySpawner();
  const exitedRetentionMs = options.exitedRetentionMs ?? DEFAULT_EXITED_RETENTION_MS;
  const idleShutdownMs = options.idleShutdownMs ?? DEFAULT_IDLE_SHUTDOWN_MS;
  const missedOutputMaxBytes = options.missedOutputMaxBytes ?? DETACHED_MISSED_OUTPUT_MAX_BYTES;

  const socketDir = NodePath.dirname(options.socketPath);
  await NodeFSP.mkdir(socketDir, { recursive: true, mode: 0o700 });
  await NodeFSP.chmod(socketDir, 0o700).catch(() => {});
  await NodeFSP.unlink(options.socketPath).catch(() => {});

  const sessions = new Map<string, ManagedSession>();
  const clients = new Set<NodeNet.Socket>();
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let closing = false;

  const clearIdleTimer = () => {
    if (idleTimer !== null) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  };

  const scheduleIdleCheck = () => {
    clearIdleTimer();
    if (closing || idleShutdownMs <= 0) return;
    if (sessions.size === 0 && clients.size === 0) {
      idleTimer = setTimeout(() => {
        if (sessions.size === 0 && clients.size === 0) {
          void closeHost();
        }
      }, idleShutdownMs);
      idleTimer.unref();
    }
  };

  const disposeSessionHandles = (session: ManagedSession) => {
    session.disposeData?.();
    session.disposeData = null;
    session.disposeExit?.();
    session.disposeExit = null;
    if (session.retentionTimer !== null) {
      clearTimeout(session.retentionTimer);
      session.retentionTimer = null;
    }
  };

  const killManagedSession = (session: ManagedSession, signal?: string) => {
    const pty = session.pty;
    session.pty = null;
    disposeSessionHandles(session);
    sessions.delete(session.sessionKey);
    if (pty) {
      try {
        pty.kill(signal);
      } catch {}
    }
    scheduleIdleCheck();
  };

  const handleMessage = (
    socket: NodeNet.Socket,
    authenticated: { value: boolean },
    raw: unknown,
  ) => {
    if (
      typeof raw !== "object" ||
      raw === null ||
      typeof (raw as { type?: unknown }).type !== "string"
    ) {
      return;
    }
    const message = raw as DetachedPtyClientMessage;

    if (!authenticated.value) {
      if (message.type !== "hello" || typeof message.token !== "string") {
        socket.destroy();
        return;
      }
      if (!timingSafeTokenMatch(options.token, message.token)) {
        socket.destroy();
        return;
      }
      authenticated.value = true;
      safeWriteFrame(socket, {
        type: "ready",
        pid: process.pid,
        protocolVersion: DETACHED_PTY_PROTOCOL_VERSION,
      });
      return;
    }

    switch (message.type) {
      case "hello": {
        safeWriteFrame(socket, {
          type: "ready",
          pid: process.pid,
          protocolVersion: DETACHED_PTY_PROTOCOL_VERSION,
        });
        return;
      }
      case "spawn": {
        const previous = sessions.get(message.sessionKey);
        if (previous) {
          killManagedSession(previous);
        }
        try {
          const pty = spawner(message.shell, [...message.args], {
            cwd: message.cwd,
            cols: message.cols,
            rows: message.rows,
            env: { ...message.env },
            name: "xterm-256color",
          });
          const session: ManagedSession = {
            sessionKey: message.sessionKey,
            pid: pty.pid,
            shell: message.shell,
            cwd: message.cwd,
            cols: message.cols,
            rows: message.rows,
            pty,
            disposeData: null,
            disposeExit: null,
            attachedClient: socket,
            missedBuffer: new DetachedOutputBuffer(missedOutputMaxBytes),
            exitEvent: null,
            killRequested: false,
            retentionTimer: null,
          };
          const dataDisp = pty.onData((chunk) => {
            if (
              session.attachedClient &&
              safeWriteFrame(session.attachedClient, {
                type: "data",
                sessionKey: session.sessionKey,
                chunk,
              })
            ) {
              return;
            }
            session.attachedClient = null;
            session.missedBuffer.append(chunk);
          });
          const exitDisp = pty.onExit((event) => {
            const normalized: DetachedPtyExitEvent = {
              exitCode: event.exitCode,
              signal: event.signal ?? null,
            };
            session.pty = null;
            session.exitEvent = normalized;
            session.disposeData?.();
            session.disposeData = null;
            session.disposeExit?.();
            session.disposeExit = null;
            if (
              session.attachedClient &&
              safeWriteFrame(session.attachedClient, {
                type: "exit",
                sessionKey: session.sessionKey,
                exitCode: normalized.exitCode,
                signal: normalized.signal,
              })
            ) {
              sessions.delete(session.sessionKey);
              scheduleIdleCheck();
              return;
            }
            session.attachedClient = null;
            if (session.killRequested) {
              sessions.delete(session.sessionKey);
              scheduleIdleCheck();
              return;
            }
            // Retain exit code and missed tail while detached so a restarted server observes it.
            session.retentionTimer = setTimeout(() => {
              if (sessions.get(session.sessionKey) === session) {
                sessions.delete(session.sessionKey);
                scheduleIdleCheck();
              }
            }, exitedRetentionMs);
            session.retentionTimer.unref();
          });
          session.disposeData = () => dataDisp.dispose();
          session.disposeExit = () => exitDisp.dispose();
          sessions.set(message.sessionKey, session);
          clearIdleTimer();
          safeWriteFrame(socket, {
            type: "reply",
            requestId: message.requestId,
            ok: true,
            payload: { pid: pty.pid },
          });
        } catch (cause) {
          safeWriteFrame(socket, {
            type: "reply",
            requestId: message.requestId,
            ok: false,
            error: cause instanceof Error ? cause.message : String(cause),
          });
        }
        return;
      }
      case "attach": {
        const session = sessions.get(message.sessionKey);
        // A killed session lingers until its PTY exits; reopening must start a new shell.
        if (!session || session.killRequested) {
          safeWriteFrame(socket, {
            type: "reply",
            requestId: message.requestId,
            ok: true,
            payload: { found: false } satisfies DetachedAttachReplyPayload,
          });
          return;
        }
        const missedOutput = session.missedBuffer.drain();
        if (session.exitEvent !== null) {
          const exited = session.exitEvent;
          disposeSessionHandles(session);
          sessions.delete(session.sessionKey);
          scheduleIdleCheck();
          safeWriteFrame(socket, {
            type: "reply",
            requestId: message.requestId,
            ok: true,
            payload: {
              found: true,
              pid: session.pid,
              shell: session.shell,
              cwd: session.cwd,
              cols: session.cols,
              rows: session.rows,
              missedOutput,
              exited,
            } satisfies DetachedAttachReplyPayload,
          });
          return;
        }
        session.attachedClient = socket;
        safeWriteFrame(socket, {
          type: "reply",
          requestId: message.requestId,
          ok: true,
          payload: {
            found: true,
            pid: session.pid,
            shell: session.shell,
            cwd: session.cwd,
            cols: session.cols,
            rows: session.rows,
            missedOutput,
            exited: null,
          } satisfies DetachedAttachReplyPayload,
        });
        return;
      }
      case "detach": {
        const session = sessions.get(message.sessionKey);
        if (session && session.attachedClient === socket) {
          session.attachedClient = null;
          options.onDetach?.(message.sessionKey);
        }
        return;
      }
      case "write": {
        const session = sessions.get(message.sessionKey);
        if (session?.pty) {
          try {
            session.pty.write(message.data);
          } catch {}
        }
        return;
      }
      case "resize": {
        const session = sessions.get(message.sessionKey);
        if (session?.pty) {
          session.cols = message.cols;
          session.rows = message.rows;
          try {
            session.pty.resize(message.cols, message.rows);
          } catch {}
        }
        return;
      }
      case "kill": {
        const session = sessions.get(message.sessionKey);
        if (!session) return;
        if (session.pty === null) {
          disposeSessionHandles(session);
          sessions.delete(session.sessionKey);
          scheduleIdleCheck();
          return;
        }
        // Keep the session until onExit so escalated signals reach the same PTY.
        session.killRequested = true;
        try {
          session.pty.kill(message.signal);
        } catch {}
        return;
      }
      case "list": {
        const summaries: DetachedSessionSummary[] = [...sessions.values()].map((session) => ({
          sessionKey: session.sessionKey,
          pid: session.pid,
          shell: session.shell,
          cwd: session.cwd,
          cols: session.cols,
          rows: session.rows,
          alive: session.pty !== null,
          exitEvent: session.exitEvent,
        }));
        safeWriteFrame(socket, {
          type: "reply",
          requestId: message.requestId,
          ok: true,
          payload: { sessions: summaries },
        });
        return;
      }
      case "shutdown": {
        safeWriteFrame(socket, {
          type: "reply",
          requestId: message.requestId,
          ok: true,
        });
        void closeHost();
        return;
      }
    }
  };

  const server = guardErrors(
    NodeNet.createServer((rawSocket) => {
      const socket = guardErrors(rawSocket, () => {
        socket.destroy();
      });
      clients.add(socket);
      clearIdleTimer();
      const authenticated = { value: false };
      let buffer = "";

      socket.setEncoding("utf8");
      socket.on("data", (chunk: string) => {
        buffer += chunk;
        if (Buffer.byteLength(buffer, "utf8") > DETACHED_PTY_MAX_FRAME_BYTES) {
          socket.destroy();
          return;
        }
        let newlineIndex = buffer.indexOf("\n");
        while (newlineIndex !== -1) {
          const line = buffer.slice(0, newlineIndex);
          buffer = buffer.slice(newlineIndex + 1);
          if (line.length > 0) {
            try {
              handleMessage(socket, authenticated, parseFrame(line));
            } catch {
              socket.destroy();
              return;
            }
          }
          newlineIndex = buffer.indexOf("\n");
        }
      });

      const onDisconnect = () => {
        clients.delete(socket);
        // Detach without killing any PTY so sessions survive server restarts/crashes.
        for (const session of sessions.values()) {
          if (session.attachedClient === socket) {
            session.attachedClient = null;
            options.onDetach?.(session.sessionKey);
          }
        }
        scheduleIdleCheck();
      };
      socket.once("close", onDisconnect);
    }),
    () => {
      void closeHost();
    },
  );

  const closeHost = async () => {
    if (closing) return;
    closing = true;
    clearIdleTimer();
    for (const session of sessions.values()) {
      killManagedSession(session);
    }
    for (const client of clients) {
      client.destroy();
    }
    clients.clear();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await NodeFSP.unlink(options.socketPath).catch(() => {});
    await NodeFSP.unlink(options.recordPath).catch(() => {});
    options.onShutdown?.();
  };

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.socketPath, () => {
      server.off("error", reject);
      resolve();
    });
  });

  await NodeFSP.chmod(options.socketPath, 0o600).catch(() => {});

  const record: DetachedHostRecord = {
    version: 1,
    pid: process.pid,
    socketPath: options.socketPath,
    token: options.token,
    bootId: readLinuxBootId(),
    startedAt: new Date().toISOString(),
  };
  await writeAtomicRecord(options.recordPath, record);
  scheduleIdleCheck();

  return {
    socketPath: options.socketPath,
    recordPath: options.recordPath,
    token: options.token,
    close: closeHost,
    sessionCount: () => sessions.size,
  };
}

function parseCliFlag(argv: ReadonlyArray<string>, name: string): string | undefined {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : undefined;
}

export async function runDetachedPtyHostMain(argv: ReadonlyArray<string>): Promise<void> {
  const socketPath = parseCliFlag(argv, "--socket");
  const recordPath = parseCliFlag(argv, "--record");
  if (!socketPath || !recordPath) {
    process.stderr.write("Missing required --socket or --record flag for __pty-host.\n");
    process.exitCode = 1;
    return;
  }
  const token = NodeCrypto.randomBytes(32).toString("hex");
  const host = await startDetachedPtyHostServer({
    socketPath,
    recordPath,
    token,
    onShutdown: () => {
      process.exit(0);
    },
  });
  const handleSignal = () => {
    void host.close().finally(() => process.exit(0));
  };
  process.once("SIGTERM", handleSignal);
  process.once("SIGINT", handleSignal);
}
