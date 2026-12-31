// @effect-diagnostics nodeBuiltinImport:off -- tests exercise real local Unix sockets and temporary paths.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as McpProviderSessions from "@ntpo/provider-core/server/McpProviderSessions";
import type * as PtyAdapter from "@ntpo/shared/PtyAdapter";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Scope from "effect/Scope";
import { afterEach } from "vite-plus/test";
import * as DesktopStopIntentReader from "../desktopStopIntent.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as RuntimeDrain from "../runtimeDrain.ts";
import { makeDetachedPtyAdapter } from "./DetachedPtyAdapter.ts";
import {
  startDetachedPtyHostServer,
  type DetachedPtyHostHandle,
  type HostPtyLike,
  type HostPtySpawner,
} from "./DetachedPtyHost.ts";
import { DetachedOutputBuffer } from "./DetachedPtyProtocol.ts";
import * as TerminalManager from "./Manager.ts";

class FakeHostPty implements HostPtyLike {
  readonly pid: number;
  readonly writes: string[] = [];
  readonly resizes: Array<{ cols: number; rows: number }> = [];
  killed = false;
  killSignal: string | undefined;
  onWriteHook: ((data: string) => void) | undefined;
  onResizeHook: ((cols: number, rows: number) => void) | undefined;
  onKillHook: (() => void) | undefined;
  private readonly dataListeners = new Set<(data: string) => void>();
  private readonly exitListeners = new Set<
    (event: { exitCode: number; signal?: number }) => void
  >();

  constructor(pid: number) {
    this.pid = pid;
  }

  write(data: string): void {
    this.writes.push(data);
    this.onWriteHook?.(data);
  }

  resize(cols: number, rows: number): void {
    this.resizes.push({ cols, rows });
    this.onResizeHook?.(cols, rows);
  }

  kill(signal?: string): void {
    this.killed = true;
    this.killSignal = signal;
    this.onKillHook?.();
  }

  emitData(chunk: string): void {
    for (const listener of this.dataListeners) listener(chunk);
  }

  emitExit(exitCode: number, signal?: number): void {
    const event = signal === undefined ? { exitCode } : { exitCode, signal };
    for (const listener of this.exitListeners) listener(event);
  }

  onData(callback: (data: string) => void): { dispose(): void } {
    this.dataListeners.add(callback);
    return { dispose: () => this.dataListeners.delete(callback) };
  }

  onExit(callback: (event: { exitCode: number; signal?: number }) => void): { dispose(): void } {
    this.exitListeners.add(callback);
    return { dispose: () => this.exitListeners.delete(callback) };
  }
}

const activeHandles: DetachedPtyHostHandle[] = [];
const tempDirs: string[] = [];

function makeTempWorkspace(): { dir: string; socketPath: string; recordPath: string } {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "ntpo-dpty-"));
  tempDirs.push(dir);
  return {
    dir,
    socketPath: NodePath.join(dir, "h.sock"),
    recordPath: NodePath.join(dir, "host.json"),
  };
}

afterEach(async () => {
  while (activeHandles.length > 0) {
    const handle = activeHandles.pop();
    if (handle) await handle.close();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) NodeFS.rmSync(dir, { recursive: true, force: true });
  }
});

it("bounds DetachedOutputBuffer without splitting UTF-8 characters", () => {
  const buffer = new DetachedOutputBuffer(10);
  // Each Korean syllable is 3 UTF-8 bytes; 4 syllables = 12 bytes > 10 bytes.
  buffer.append("가나다라");
  const drained = buffer.drain();
  assert.isAtMost(Buffer.byteLength(drained, "utf8"), 10);
  assert.equal(drained, "나다라");
  assert.equal(buffer.sizeBytes(), 0);
});

it.live("survives detach, buffers missed output, and reattaches seamlessly", () =>
  Effect.gen(function* () {
    const { dir, socketPath, recordPath } = makeTempWorkspace();
    const spawned = new Map<number, FakeHostPty>();
    let nextPid = 4100;
    const host = yield* Effect.promise(() =>
      startDetachedPtyHostServer({
        socketPath,
        recordPath,
        token: NodeCrypto.randomBytes(32).toString("hex"),
        idleShutdownMs: 0,
        spawner: () => {
          const pty = new FakeHostPty(nextPid++);
          spawned.set(pty.pid, pty);
          return pty;
        },
      }),
    );
    activeHandles.push(host);

    const adapter1 = yield* makeDetachedPtyAdapter({ recordPath, socketPath });
    const proc1 = yield* adapter1.spawn({
      sessionKey: "thread-1:term-1",
      shell: "/bin/sh",
      cwd: dir,
      cols: 80,
      rows: 24,
      env: { TERM: "xterm-256color" },
    });
    const fakePty = spawned.get(proc1.pid)!;
    assert.isDefined(fakePty);

    const beforeDelivered = yield* Deferred.make<string>();
    proc1.onData((chunk) => {
      Deferred.doneUnsafe(beforeDelivered, Exit.succeed(chunk));
    });
    fakePty.emitData("before-restart\n");
    assert.equal(yield* Deferred.await(beforeDelivered), "before-restart\n");

    // Simulate server restart: detach handle without killing the underlying PTY.
    proc1.detach?.();
    // Synchronize the detach frame through a subsequent RPC before emitting offline output.
    const probeAfterDetach = yield* adapter1.reattach!("nonexistent");
    assert.isTrue(Option.isNone(probeAfterDetach));
    assert.equal(fakePty.killed, false);

    // Output produced while server is offline is retained by the detached host.
    fakePty.emitData("during-restart-1\n");
    fakePty.emitData("during-restart-2\n");

    // New server adapter connects and reattaches to the surviving session.
    const adapter2 = yield* makeDetachedPtyAdapter({ recordPath, socketPath });
    const reattachedOption = yield* adapter2.reattach!("thread-1:term-1");
    assert.isTrue(Option.isSome(reattachedOption));
    const reattached = Option.getOrThrow(reattachedOption);
    assert.equal(reattached.process.pid, proc1.pid);
    assert.equal(reattached.missedOutput, "during-restart-1\nduring-restart-2\n");

    const afterDelivered = yield* Deferred.make<string>();
    const writeDelivered = yield* Deferred.make<string>();
    const resizeDelivered = yield* Deferred.make<{ cols: number; rows: number }>();
    const killDelivered = yield* Deferred.make<void>();
    fakePty.onWriteHook = (data) => Deferred.doneUnsafe(writeDelivered, Exit.succeed(data));
    fakePty.onResizeHook = (cols, rows) =>
      Deferred.doneUnsafe(resizeDelivered, Exit.succeed({ cols, rows }));
    fakePty.onKillHook = () => Deferred.doneUnsafe(killDelivered, Exit.void);

    reattached.process.onData((chunk) => {
      Deferred.doneUnsafe(afterDelivered, Exit.succeed(chunk));
    });
    reattached.process.write("echo hi\n");
    reattached.process.resize(120, 40);
    fakePty.emitData("after-restart\n");

    assert.equal(yield* Deferred.await(afterDelivered), "after-restart\n");
    assert.equal(yield* Deferred.await(writeDelivered), "echo hi\n");
    assert.deepEqual(yield* Deferred.await(resizeDelivered), { cols: 120, rows: 40 });

    // Explicit quit shuts down host and kills managed PTYs.
    yield* adapter2.shutdownHost!();
    yield* Deferred.await(killDelivered);
    assert.equal(fakePty.killed, true);
  }),
);

it.live("retains exit code and missed output when a PTY exits while detached", () =>
  Effect.gen(function* () {
    const { dir, socketPath, recordPath } = makeTempWorkspace();
    let fakePty: FakeHostPty | undefined;
    const host = yield* Effect.promise(() =>
      startDetachedPtyHostServer({
        socketPath,
        recordPath,
        token: NodeCrypto.randomBytes(32).toString("hex"),
        idleShutdownMs: 0,
        spawner: () => {
          fakePty = new FakeHostPty(5200);
          return fakePty;
        },
      }),
    );
    activeHandles.push(host);

    const adapter1 = yield* makeDetachedPtyAdapter({ recordPath, socketPath });
    const proc1 = yield* adapter1.spawn({
      sessionKey: "thread-exit:term-1",
      shell: "/bin/sh",
      cwd: dir,
      cols: 80,
      rows: 24,
      env: {},
    });
    proc1.detach?.();
    yield* adapter1.reattach!("nonexistent");

    fakePty!.emitData("final-error-line\n");
    fakePty!.emitExit(42, undefined);

    const adapter2 = yield* makeDetachedPtyAdapter({ recordPath, socketPath });
    const reattachedOption = yield* adapter2.reattach!("thread-exit:term-1");
    assert.isTrue(Option.isSome(reattachedOption));
    const reattached = Option.getOrThrow(reattachedOption);
    assert.equal(reattached.missedOutput, "final-error-line\n");
    assert.deepEqual(reattached.exited, { exitCode: 42, signal: null });
  }),
);

it.live(
  "TerminalManager detaches on restart and reattaches cleanly in the next server instance",
  () =>
    Effect.gen(function* () {
      const { dir, socketPath, recordPath } = makeTempWorkspace();
      const logsDir = NodePath.join(dir, "logs");
      NodeFS.mkdirSync(logsDir, { recursive: true });
      let spawnCount = 0;
      let fakePty: FakeHostPty | undefined;
      const killDelivered = yield* Deferred.make<void>();
      const detachDelivered = yield* Deferred.make<void>();
      const host = yield* Effect.promise(() =>
        startDetachedPtyHostServer({
          socketPath,
          recordPath,
          token: NodeCrypto.randomBytes(32).toString("hex"),
          idleShutdownMs: 0,
          onDetach: () => Deferred.doneUnsafe(detachDelivered, Exit.void),
          spawner: () => {
            spawnCount += 1;
            fakePty = new FakeHostPty(6100 + spawnCount);
            fakePty.onKillHook = () => Deferred.doneUnsafe(killDelivered, Exit.void);
            return fakePty;
          },
        }),
      );
      activeHandles.push(host);

      const makeManager = (isRestart: boolean, scope: Scope.Scope) =>
        Effect.gen(function* () {
          const ptyAdapter = yield* makeDetachedPtyAdapter({ recordPath, socketPath });
          return yield* TerminalManager.makeWithOptions({
            logsDir,
            ptyAdapter,
            processKillGraceMs: 1,
          });
        }).pipe(
          Scope.provide(scope),
          Effect.provide(
            Layer.mergeAll(
              ProcessRunner.layer,
              McpProviderSessions.layer,
              DesktopStopIntentReader.layerNone,
              Layer.succeed(RuntimeDrain.RuntimeRestartMarker, {
                markRestart: Effect.void,
                isRestart: Effect.succeed(isRestart),
              }),
            ).pipe(Layer.provideMerge(NodeServices.layer)),
          ),
        );

      // First server instance opens a terminal, then shuts down with stopKind="restart".
      const scope1 = yield* Scope.make();
      const manager1 = yield* makeManager(true, scope1);
      const opened1 = yield* manager1.open({
        threadId: "thread-survive",
        terminalId: "default",
        cwd: dir,
        cols: 80,
        rows: 24,
      });
      assert.equal(opened1.status, "running");
      assert.equal(spawnCount, 1);

      yield* Scope.close(scope1, Exit.void);
      yield* Deferred.await(detachDelivered);
      assert.equal(fakePty!.killed, false);

      // Emit output while server is down.
      fakePty!.emitData("survived-restart-output\n");

      // Second server instance opens the same terminal and adopts the surviving PTY without spawning a second shell.
      const scope2 = yield* Scope.make();
      const manager2 = yield* makeManager(false, scope2);
      const opened2 = yield* manager2.open({
        threadId: "thread-survive",
        terminalId: "default",
        cwd: dir,
        cols: 80,
        rows: 24,
      });
      assert.equal(spawnCount, 1);
      assert.equal(opened2.status, "running");
      assert.equal(opened2.pid, opened1.pid);
      assert.include(opened2.history, "survived-restart-output\n");

      // Closing second server with stopKind="quit" kills the PTY and shuts down the host.
      yield* Scope.close(scope2, Exit.void);
      yield* Deferred.await(killDelivered);
      assert.equal(fakePty!.killed, true);
    }),
);

const startHost = (options: { readonly spawner?: HostPtySpawner }) =>
  Effect.gen(function* () {
    const { dir, socketPath, recordPath } = makeTempWorkspace();
    const host = yield* Effect.promise(() =>
      startDetachedPtyHostServer({
        socketPath,
        recordPath,
        token: NodeCrypto.randomBytes(32).toString("hex"),
        idleShutdownMs: 0,
        ...options,
      }),
    );
    activeHandles.push(host);
    const adapter = yield* makeDetachedPtyAdapter({ recordPath, socketPath });
    return { dir, host, adapter };
  });

const spawnNodeScript = Effect.fnUntraced(function* (
  adapter: PtyAdapter.PtyAdapter["Service"],
  cwd: string,
  script: string,
) {
  const proc = yield* adapter.spawn({
    sessionKey: "thread-kill:term-1",
    shell: process.execPath,
    args: ["-e", script],
    cwd,
    cols: 80,
    rows: 24,
    env: { ...process.env },
  });
  // A failed assertion must not leave a signal-trapping process behind.
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      if (isAlive(proc.pid)) process.kill(proc.pid, "SIGKILL");
    }),
  );
  const exited = yield* Deferred.make<PtyAdapter.PtyExitEvent>();
  proc.onExit((event) => Deferred.doneUnsafe(exited, Exit.succeed(event)));
  const output = yield* Queue.unbounded<string>();
  proc.onData((chunk) => Queue.offerUnsafe(output, chunk));
  let seen = "";
  const awaitOutput = Effect.fnUntraced(function* (marker: string) {
    while (!seen.includes(marker)) seen += yield* Queue.take(output);
  });
  return { proc, exited, awaitOutput };
});

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

it.live("escalates to SIGKILL when a real process traps SIGHUP and SIGTERM", () =>
  Effect.gen(function* () {
    const { dir, host, adapter } = yield* startHost({});
    const { proc, exited, awaitOutput } = yield* spawnNodeScript(
      adapter,
      dir,
      "process.on('SIGHUP', () => process.stdout.write('GOT_HUP\\n')); process.on('SIGTERM', () => process.stdout.write('GOT_TERM\\n')); process.stdout.write('READY\\n'); setInterval(() => {}, 1000);",
    );
    yield* awaitOutput("READY");

    proc.kill("SIGHUP");
    yield* awaitOutput("GOT_HUP");
    proc.kill("SIGTERM");
    yield* awaitOutput("GOT_TERM");
    assert.isTrue(isAlive(proc.pid));
    assert.isFalse(yield* Deferred.isDone(exited));

    proc.kill("SIGKILL");
    assert.equal((yield* Deferred.await(exited)).signal, 9);
    assert.isFalse(isAlive(proc.pid));
    assert.equal(host.sessionCount(), 0);
  }).pipe(Effect.scoped),
);

it.live("delivers the exit of a real process that honours SIGTERM", () =>
  Effect.gen(function* () {
    const { dir, host, adapter } = yield* startHost({});
    const { proc, exited, awaitOutput } = yield* spawnNodeScript(
      adapter,
      dir,
      "process.stdout.write('READY\\n'); setInterval(() => {}, 1000);",
    );
    yield* awaitOutput("READY");

    proc.kill("SIGTERM");
    assert.equal((yield* Deferred.await(exited)).signal, 15);
    assert.isFalse(isAlive(proc.pid));
    assert.equal(host.sessionCount(), 0);
  }).pipe(Effect.scoped),
);

it.live("drops a killed session instead of retaining it when no client is attached", () =>
  Effect.gen(function* () {
    const pty = new FakeHostPty(7100);
    const { dir, host, adapter } = yield* startHost({ spawner: () => pty });
    const proc = yield* adapter.spawn({
      sessionKey: "thread-gone:term-1",
      shell: "/bin/sh",
      cwd: dir,
      cols: 80,
      rows: 24,
      env: {},
    });
    proc.kill("SIGTERM");
    proc.detach?.();
    // The RPC reply proves the host has handled the earlier kill and detach frames.
    yield* adapter.reattach!("nonexistent");
    assert.equal(pty.killSignal, "SIGTERM");
    assert.equal(host.sessionCount(), 1);

    pty.emitExit(0, 15);
    assert.equal(host.sessionCount(), 0);
  }),
);

it.live("a reopened terminal gets a new PTY that the old handle's escalation cannot kill", () =>
  Effect.gen(function* () {
    const ptys: FakeHostPty[] = [];
    const { dir, adapter } = yield* startHost({
      spawner: () => {
        const pty = new FakeHostPty(8100 + ptys.length);
        ptys.push(pty);
        return pty;
      },
    });
    const input = {
      sessionKey: "thread-reopen:term-1",
      shell: "/bin/sh",
      cwd: dir,
      cols: 80,
      rows: 24,
      env: {},
    };
    const first = yield* adapter.spawn(input);
    first.kill("SIGTERM");
    assert.isTrue(Option.isNone(yield* adapter.reattach!(input.sessionKey)));

    const second = yield* adapter.spawn(input);
    first.kill("SIGKILL");
    yield* adapter.reattach!("nonexistent");
    assert.equal(second.pid, 8101);
    assert.isFalse(ptys[1]!.killed);
  }),
);
