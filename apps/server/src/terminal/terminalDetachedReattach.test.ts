import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import type * as PtyAdapter from "@ntpo/shared/PtyAdapter";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as TestClock from "effect/testing/TestClock";
import {
  claimServiceRestart,
  desktopUpdateRestartMarkerActive,
  serviceRestartPending,
} from "../cloud/updateHandoff.ts";
import * as ServerConfig from "../config.ts";
import * as RuntimeDrain from "../runtimeDrain.ts";
import { BoundedTerminalHistory } from "./BoundedTerminalHistory.ts";
import { FakePtyAdapter, FakePtyProcess } from "./Manager.testkit.ts";
import { shutdownTerminalSessions } from "./terminalDetachedReattach.ts";

class DetachablePty extends FakePtyProcess {
  detached = false;
  detach(): void {
    this.detached = true;
  }
}

const layerTest = Layer.merge(
  ServerConfig.layerTest(process.cwd(), { prefix: "ntpo-terminal-restart-" }),
  RuntimeDrain.layerRestartMarker,
).pipe(Layer.provideMerge(NodeServices.layer));

/** Writes the marker at the test clock's start, so advancing the clock sets its age. */
const writeRestartMarker = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { baseDir } = yield* ServerConfig.ServerConfig;
  const marker = path.join(baseDir, "runtime", "desktop-update-restart");
  yield* fs.makeDirectory(path.dirname(marker), { recursive: true });
  yield* fs.writeFileString(marker, "");
  yield* fs.utimes(marker, 0, 0);
  return marker;
});

const shutDownOneTerminal = Effect.fn("test.shutDownOneTerminal")(function* (
  checkServiceRestartPending: Effect.Effect<boolean>,
) {
  const restartMarker = yield* RuntimeDrain.RuntimeRestartMarker;
  const pty = new DetachablePty(4100);
  const fakeAdapter = new FakePtyAdapter();
  let hostRunning = true;
  const ptyAdapter: PtyAdapter.PtyAdapter["Service"] = {
    spawn: (input) => fakeAdapter.spawn(input),
    shutdownHost: () =>
      Effect.sync(() => {
        hostRunning = false;
      }),
  };
  yield* shutdownTerminalSessions({
    intentReaderOption: Option.none(),
    restartMarkerOption: Option.some(restartMarker),
    checkServiceRestartPending,
    ptyAdapter,
    drainSessions: Effect.succeed([
      {
        threadId: "thread-1",
        terminalId: "default",
        history: new BoundedTerminalHistory(10, ""),
        process: pty,
      },
    ]),
    persistHistory: () => Effect.void,
    flushPersist: () => Effect.void,
    cleanupHandles: () => {},
    clearKillFiber: () => Effect.void,
    runKillEscalation: (proc) => Effect.sync(() => proc.kill("SIGTERM")),
  });
  return {
    detached: pty.detached,
    killed: pty.killed,
    hostRunning,
    markedRestart: yield* restartMarker.isRestart,
  };
});

const checkRestartFiles = Effect.gen(function* () {
  const context = yield* Effect.context<
    ServerConfig.ServerConfig | FileSystem.FileSystem | Path.Path
  >();
  return serviceRestartPending.pipe(Effect.provide(context));
});

it.effect("a service restart detaches terminals and leaves their host running", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const marker = yield* writeRestartMarker;
    assert.deepEqual(yield* shutDownOneTerminal(yield* checkRestartFiles), {
      detached: true,
      killed: false,
      hostRunning: true,
      markedRestart: true,
    });
    assert.equal(yield* fs.exists(marker), true);
  }).pipe(Effect.provide(layerTest)),
);

it.effect("an ordinary stop ends terminals and their host", () =>
  Effect.gen(function* () {
    assert.deepEqual(yield* shutDownOneTerminal(yield* checkRestartFiles), {
      detached: false,
      killed: true,
      hostRunning: false,
      markedRestart: false,
    });
  }).pipe(Effect.provide(layerTest)),
);

it.effect("a failed restart check still ends terminals and their host", () =>
  Effect.gen(function* () {
    const result = yield* shutDownOneTerminal(Effect.die(new Error("unreadable")));
    assert.equal(result.killed, true);
    assert.equal(result.hostRunning, false);
  }).pipe(Effect.provide(layerTest)),
);

it.effect("terminals survive when the cloud link consumed the restart marker first", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const marker = yield* writeRestartMarker;
    assert.equal(yield* claimServiceRestart, true);
    assert.equal(yield* fs.exists(marker), false);
    const result = yield* shutDownOneTerminal(yield* checkRestartFiles);
    assert.equal(result.detached, true);
    assert.equal(result.hostRunning, true);
  }).pipe(Effect.provide(layerTest)),
);

it.effect("checking the restart marker keeps the file and ignores a stale one", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const marker = yield* writeRestartMarker;
    yield* TestClock.adjust(Duration.seconds(59));
    assert.equal(yield* desktopUpdateRestartMarkerActive, true);
    assert.equal(yield* desktopUpdateRestartMarkerActive, true);
    yield* TestClock.adjust(Duration.seconds(1));
    assert.equal(yield* desktopUpdateRestartMarkerActive, false);
    assert.equal(yield* fs.exists(marker), true);
  }).pipe(Effect.provide(layerTest)),
);
