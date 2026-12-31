// @effect-diagnostics nodeBuiltinImport:off -- tests exercise real local Unix sockets and temporary paths.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as McpProviderSessions from "@ntpo/provider-core/server/McpProviderSessions";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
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
