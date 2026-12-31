// @effect-diagnostics nodeBuiltinImport:off globalTimers:off globalDate:off -- DetachedPtyAdapter manages low-level Unix socket handshake/RPC timeouts and detached spawn readiness polling.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeNet from "node:net";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeSea from "node:sea";
import { guardChild, guardErrors } from "@ntpo/shared/errorGuards";
import * as HostProcess from "@ntpo/shared/HostProcess";
import * as PtyAdapter from "@ntpo/shared/PtyAdapter";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Semaphore from "effect/Semaphore";
import * as ServerConfig from "../config.ts";
import { readLinuxBootId } from "./DetachedPtyHost.ts";
import {
  DETACHED_PTY_MAX_FRAME_BYTES,
  encodeFrame,
  isValidDetachedHostRecord,
  parseFrame,
  type DetachedAttachReplyPayload,
  type DetachedHostRecord,
  type DetachedPtyClientMessage,
  type DetachedPtyHostMessage,
  type DetachedSpawnReplyPayload,
} from "./DetachedPtyProtocol.ts";
import * as NodePtyAdapter from "./NodePtyAdapter.ts";

export const DETACHED_PTY_ENV = "NTPO_DETACHED_PTY";
const HOST_CONNECT_TIMEOUT_MS = 3_000;
const HOST_SPAWN_READY_TIMEOUT_MS = 8_000;
const HOST_RPC_TIMEOUT_MS = 10_000;

export interface DetachedPtyLaunchCommand {
  readonly command: string;
  readonly args: ReadonlyArray<string>;
}

function defaultHostLaunchCommand(socketPath: string, recordPath: string): DetachedPtyLaunchCommand {
  const hostFlags = ["__pty-host", "--socket", socketPath, "--record", recordPath];
  if (NodeSea.isSea()) {
    return { command: process.execPath, args: hostFlags };
  }
  const entry = process.argv[1];
  if (entry && entry.length > 0) {
    return { command: process.execPath, args: [entry, ...hostFlags] };
  }
  return { command: process.execPath, args: hostFlags };
}

export function deriveDetachedPtyPaths(stateDir: string, uid?: number): {
  readonly recordPath: string;
  readonly socketPath: string;
} {
  const hash = NodeCrypto.createHash("sha256").update(NodePath.resolve(stateDir)).digest("hex").slice(0, 16);
  const userTag = uid !== undefined ? String(uid) : "u";
  // Keep Unix socket path short (<104 bytes on macOS/Linux).
  const socketDir = NodePath.join(NodeOS.tmpdir(), `ntpo-pty-${userTag}`);
  return {
    recordPath: NodePath.join(stateDir, "pty-host", "host.json"),
    socketPath: NodePath.join(socketDir, `${hash}.sock`),
  };
}

class DetachedPtyProcess implements PtyAdapter.PtyProcess {
  readonly pid: number;
  private readonly sessionKey: string;
  private readonly client: DetachedHostConnection;
  private readonly dataListeners = new Set<(data: string) => void>();
  private readonly exitListeners = new Set<(event: PtyAdapter.PtyExitEvent) => void>();
  private exitEvent: PtyAdapter.PtyExitEvent | undefined;
  private detached = false;

  constructor(
    pid: number,
    sessionKey: string,
    client: DetachedHostConnection,
    initialExit?: PtyAdapter.PtyExitEvent,
  ) {
    this.pid = pid;
    this.sessionKey = sessionKey;
    this.client = client;
    if (initialExit) {
      this.exitEvent = initialExit;
    }
  }

  emitData(chunk: string): void {
    if (this.detached || this.exitEvent) return;
    for (const listener of this.dataListeners) listener(chunk);
  }

  emitExit(event: PtyAdapter.PtyExitEvent): void {
    if (this.exitEvent || this.detached) return;
    this.exitEvent = event;
    for (const listener of this.exitListeners) listener(event);
    this.exitListeners.clear();
    this.dataListeners.clear();
  }

  write(data: string): void {
    if (this.detached || this.exitEvent) return;
    this.client.send({ type: "write", sessionKey: this.sessionKey, data });
  }

  resize(cols: number, rows: number): void {
    if (this.detached || this.exitEvent) return;
    this.client.send({ type: "resize", sessionKey: this.sessionKey, cols, rows });
  }

  kill(signal?: string): void {
    if (this.detached) return;
    this.client.unregisterProcess(this.sessionKey, this);
    this.client.send({
      type: "kill",
      sessionKey: this.sessionKey,
      ...(signal !== undefined ? { signal } : {}),
    });
  }

  detach(): void {
    if (this.detached) return;
    this.detached = true;
    this.dataListeners.clear();
    this.exitListeners.clear();
    this.client.unregisterProcess(this.sessionKey, this);
    this.client.send({ type: "detach", sessionKey: this.sessionKey });
  }

  onData(callback: (data: string) => void): () => void {
    if (this.detached || this.exitEvent) return () => {};
    this.dataListeners.add(callback);
    return () => {
      this.dataListeners.delete(callback);
    };
  }

  onExit(callback: (event: PtyAdapter.PtyExitEvent) => void): () => void {
    if (this.exitEvent) {
      callback(this.exitEvent);
      return () => {};
    }
    if (this.detached) return () => {};
    this.exitListeners.add(callback);
    return () => {
      this.exitListeners.delete(callback);
    };
  }
}

interface PendingRpc {
  readonly resolve: (payload: unknown) => void;
  readonly reject: (error: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

class DetachedHostConnection {
  private readonly socket: NodeNet.Socket;
  private readonly pending = new Map<string, PendingRpc>();
  private readonly processes = new Map<string, DetachedPtyProcess>();
  private readonly onClosed: () => void;
  private closed = false;
  private requestCounter = 0;

  constructor(socket: NodeNet.Socket, onClosed: () => void) {
    this.socket = socket;
    this.onClosed = onClosed;
  }

  get isOpen(): boolean {
    return !this.closed && !this.socket.destroyed;
  }

  registerProcess(sessionKey: string, proc: DetachedPtyProcess): void {
    this.processes.set(sessionKey, proc);
  }

  unregisterProcess(sessionKey: string, proc: DetachedPtyProcess): void {
    if (this.processes.get(sessionKey) === proc) {
      this.processes.delete(sessionKey);
    }
  }

  send(message: DetachedPtyClientMessage): void {
    if (!this.isOpen) return;
    try {
      this.socket.write(encodeFrame(message));
    } catch {}
  }

  request<T>(build: (requestId: string) => DetachedPtyClientMessage): Promise<T> {
    if (!this.isOpen) {
      return Promise.reject(new Error("Detached PTY host connection is closed."));
    }
    const requestId = `req-${++this.requestCounter}`;
    const message = build(requestId);
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error(`Detached PTY host request timed out (${message.type}).`));
      }, HOST_RPC_TIMEOUT_MS);
      timer.unref();
      this.pending.set(requestId, {
        resolve: (value) => resolve(value as T),
        reject,
        timer,
      });
      try {
        this.socket.write(encodeFrame(message));
      } catch (cause) {
        clearTimeout(timer);
        this.pending.delete(requestId);
        reject(cause instanceof Error ? cause : new Error(String(cause)));
      }
    });
  }

  handleMessage(message: DetachedPtyHostMessage): void {
    switch (message.type) {
      case "ready":
        return;
      case "reply": {
        const waiter = this.pending.get(message.requestId);
        if (!waiter) return;
        this.pending.delete(message.requestId);
        clearTimeout(waiter.timer);
        if (message.ok) {
          waiter.resolve(message.payload);
        } else {
          waiter.reject(new Error(message.error));
        }
        return;
      }
      case "data": {
        this.processes.get(message.sessionKey)?.emitData(message.chunk);
        return;
      }
      case "exit": {
        const proc = this.processes.get(message.sessionKey);
        if (!proc) return;
        this.processes.delete(message.sessionKey);
        proc.emitExit({ exitCode: message.exitCode, signal: message.signal });
        return;
      }
    }
  }

  handleDisconnect(): void {
    if (this.closed) return;
    this.closed = true;
    for (const [, waiter] of this.pending) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error("Detached PTY host disconnected."));
    }
    this.pending.clear();
    // Only non-detached processes observe an unexpected host loss as an exit.
    const active = [...this.processes.values()];
    this.processes.clear();
    for (const proc of active) {
      proc.emitExit({ exitCode: 1, signal: null });
    }
    this.onClosed();
  }

  closeSocket(): void {
    this.closed = true;
    for (const [, waiter] of this.pending) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error("Detached PTY host connection closed."));
    }
    this.pending.clear();
    this.processes.clear();
    this.socket.destroy();
  }
}

function connectAndHandshake(
  record: DetachedHostRecord,
  onClosed: () => void,
): Promise<DetachedHostConnection> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = "";
    let connection: DetachedHostConnection | null = null;

    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      socket.destroy();
      reject(error);
    };

    const socket = guardErrors(NodeNet.connect({ path: record.socketPath }), (cause: Error) => {
      if (!settled) {
        fail(cause);
      } else {
        connection?.handleDisconnect();
      }
    });

    const timeout = setTimeout(() => {
      fail(new Error("Timed out connecting to detached PTY host."));
    }, HOST_CONNECT_TIMEOUT_MS);
    timeout.unref();

    socket.setEncoding("utf8");
    socket.once("connect", () => {
      try {
        socket.write(encodeFrame({ type: "hello", token: record.token }));
      } catch (cause) {
        fail(cause instanceof Error ? cause : new Error(String(cause)));
      }
    });

    socket.on("data", (chunk: string) => {
      buffer += chunk;
      if (Buffer.byteLength(buffer, "utf8") > DETACHED_PTY_MAX_FRAME_BYTES) {
        if (!settled) fail(new Error("Detached PTY host frame exceeded limit."));
        else socket.destroy();
        return;
      }
      let newlineIndex = buffer.indexOf("\n");
      while (newlineIndex !== -1) {
        const line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);
        if (line.length > 0) {
          let parsed: DetachedPtyHostMessage;
          try {
            parsed = parseFrame(line) as DetachedPtyHostMessage;
          } catch (cause) {
            if (!settled) fail(cause instanceof Error ? cause : new Error(String(cause)));
            else socket.destroy();
            return;
          }
          if (!settled) {
            if (parsed.type === "ready") {
              settled = true;
              clearTimeout(timeout);
              connection = new DetachedHostConnection(socket, onClosed);
              resolve(connection);
            } else {
              fail(new Error("Unexpected handshake response from detached PTY host."));
              return;
            }
          } else {
            connection?.handleMessage(parsed);
          }
        }
        newlineIndex = buffer.indexOf("\n");
      }
    });

    socket.once("close", () => {
      if (!settled) {
        fail(new Error("Detached PTY host closed before handshake completed."));
      } else {
        connection?.handleDisconnect();
      }
    });
  });
}

async function readVerifiedRecord(recordPath: string): Promise<DetachedHostRecord | null> {
  try {
    const raw = await NodeFSP.readFile(recordPath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (!isValidDetachedHostRecord(parsed)) return null;
    const currentBootId = readLinuxBootId();
    if (currentBootId !== null && parsed.bootId !== null && parsed.bootId !== currentBootId) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface DetachedPtyAdapterOptions {
  readonly recordPath: string;
  readonly socketPath: string;
  readonly launchCommand?: (socketPath: string, recordPath: string) => DetachedPtyLaunchCommand;
  readonly fallback?: PtyAdapter.PtyAdapter["Service"];
}

export const makeDetachedPtyAdapter = Effect.fn("DetachedPtyAdapter.make")(function* (
  options: DetachedPtyAdapterOptions,
) {
  const connectLock = yield* Semaphore.make(1);
  let activeConnection: DetachedHostConnection | null = null;

    const tryConnectExisting = async (): Promise<DetachedHostConnection | null> => {
      const record = await readVerifiedRecord(options.recordPath);
      if (!record) return null;
      try {
        return await connectAndHandshake(record, () => {
          activeConnection = null;
        });
      } catch {
        return null;
      }
    };

    const spawnAndConnect = async (): Promise<DetachedHostConnection> => {
      await NodeFSP.unlink(options.recordPath).catch(() => {});
      await NodeFSP.mkdir(NodePath.dirname(options.recordPath), { recursive: true, mode: 0o700 });
      await NodeFSP.mkdir(NodePath.dirname(options.socketPath), { recursive: true, mode: 0o700 });

      const launch = (options.launchCommand ?? defaultHostLaunchCommand)(
        options.socketPath,
        options.recordPath,
      );
      const child = guardChild(
        NodeChildProcess.spawn(launch.command, [...launch.args], {
          detached: true,
          stdio: "ignore",
          env: process.env,
        }),
        () => {},
      );
      child.unref();

      const deadline = Date.now() + HOST_SPAWN_READY_TIMEOUT_MS;
      let lastError: unknown;
      while (Date.now() < deadline) {
        const record = await readVerifiedRecord(options.recordPath);
        if (record && record.socketPath === options.socketPath) {
          try {
            return await connectAndHandshake(record, () => {
              activeConnection = null;
            });
          } catch (cause) {
            lastError = cause;
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 60));
      }
      throw lastError ?? new Error("Timed out waiting for detached PTY host to start.");
    };

    const ensureConnection = (spawnIfMissing: boolean) =>
      connectLock.withPermits(1)(
        Effect.tryPromise({
          try: async () => {
            if (activeConnection?.isOpen) return activeConnection;
            const existing = await tryConnectExisting();
            if (existing) {
              activeConnection = existing;
              return existing;
            }
            if (!spawnIfMissing) return null;
            const started = await spawnAndConnect();
            activeConnection = started;
            return started;
          },
          catch: (cause) =>
            new PtyAdapter.PtySpawnError({
              adapter: "detached-pty",
              cause,
            }),
        }),
      );

    return PtyAdapter.PtyAdapter.of({
      spawn: Effect.fn("DetachedPtyAdapter.spawn")(function* (input) {
        const sessionKey = input.sessionKey ?? `ephemeral-${NodeCrypto.randomUUID()}`;
        const connResult = yield* Effect.result(ensureConnection(true));
        if (connResult._tag === "Failure") {
          if (options.fallback) {
            yield* Effect.logWarning(
              "Detached PTY host unavailable; falling back to in-process node-pty",
              { cause: connResult.failure },
            );
            return yield* options.fallback.spawn(input);
          }
          return yield* connResult.failure;
        }
        const conn = connResult.success;
        if (!conn) {
          return yield* new PtyAdapter.PtySpawnError({
            adapter: "detached-pty",
            shell: input.shell,
            cause: new Error("Failed to establish detached PTY host connection."),
          });
        }
        const env: Record<string, string> = {};
        for (const [key, value] of Object.entries(input.env)) {
          if (value !== undefined) env[key] = value;
        }
        const reply = yield* Effect.tryPromise({
          try: () =>
            conn.request<DetachedSpawnReplyPayload>((requestId) => ({
              type: "spawn",
              requestId,
              sessionKey,
              shell: input.shell,
              args: input.args ?? [],
              cwd: input.cwd,
              cols: input.cols,
              rows: input.rows,
              env,
            })),
          catch: (cause) =>
            new PtyAdapter.PtySpawnError({
              adapter: "detached-pty",
              shell: input.shell,
              cause,
            }),
        });
        const proc = new DetachedPtyProcess(reply.pid, sessionKey, conn);
        conn.registerProcess(sessionKey, proc);
        return proc;
      }),

      reattach: Effect.fn("DetachedPtyAdapter.reattach")(function* (sessionKey: string) {
        const connResult = yield* Effect.result(ensureConnection(false));
        if (connResult._tag === "Failure" || connResult.success === null) {
          return Option.none<PtyAdapter.ReattachedPty>();
        }
        const conn = connResult.success;
        const payload = yield* Effect.tryPromise({
          try: () =>
            conn.request<DetachedAttachReplyPayload>((requestId) => ({
              type: "attach",
              requestId,
              sessionKey,
            })),
          catch: (cause) =>
            new PtyAdapter.PtySpawnError({
              adapter: "detached-pty",
              cause,
            }),
        }).pipe(Effect.orElseSucceed((): DetachedAttachReplyPayload => ({ found: false })));

        if (
          !payload.found ||
          payload.pid === undefined ||
          payload.shell === undefined ||
          payload.cwd === undefined ||
          payload.cols === undefined ||
          payload.rows === undefined
        ) {
          return Option.none<PtyAdapter.ReattachedPty>();
        }

        const initialExit = payload.exited ?? undefined;
        const proc = new DetachedPtyProcess(payload.pid, sessionKey, conn, initialExit);
        if (!initialExit) {
          conn.registerProcess(sessionKey, proc);
        }
        return Option.some<PtyAdapter.ReattachedPty>({
          process: proc,
          shell: payload.shell,
          cwd: payload.cwd,
          cols: payload.cols,
          rows: payload.rows,
          missedOutput: payload.missedOutput ?? "",
          ...(initialExit ? { exited: initialExit } : {}),
        });
      }),

      shutdownHost: Effect.fn("DetachedPtyAdapter.shutdownHost")(function* () {
        const connResult = yield* Effect.result(ensureConnection(false));
        if (connResult._tag !== "Success" || connResult.success === null) return;
        const conn = connResult.success;
        yield* Effect.tryPromise({
          try: () => conn.request((requestId) => ({ type: "shutdown", requestId })),
          catch: () => undefined,
        }).pipe(Effect.ignore);
        conn.closeSocket();
        activeConnection = null;
      }),
    });
});

export const layer = Layer.effect(
  PtyAdapter.PtyAdapter,
  Effect.gen(function* () {
    const platform = yield* HostProcess.Platform;
    const environment = yield* HostProcess.Environment;
    const fallback = yield* PtyAdapter.PtyAdapter;
    const config = yield* Effect.serviceOption(ServerConfig.ServerConfig);

    const requested = environment[DETACHED_PTY_ENV]?.trim().toLowerCase();
    if (platform === "win32" || requested === "off" || requested === "0" || requested === "false") {
      return fallback;
    }
    if (Option.isNone(config)) {
      return fallback;
    }
    const uid = yield* HostProcess.UserId;
    const { recordPath, socketPath } = deriveDetachedPtyPaths(config.value.stateDir, uid);
    return yield* makeDetachedPtyAdapter({
      recordPath,
      socketPath,
      fallback,
    });
  }),
).pipe(Layer.provide(NodePtyAdapter.layer));
