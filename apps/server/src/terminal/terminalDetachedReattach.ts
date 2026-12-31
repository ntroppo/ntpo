import type * as PtyAdapter from "@ntpo/shared/PtyAdapter";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as DesktopStopIntentReader from "../desktopStopIntent.ts";
import * as RuntimeDrain from "../runtimeDrain.ts";
import type { BoundedTerminalHistory } from "./BoundedTerminalHistory.ts";
import * as terminalHistoryReplay from "./terminalHistoryReplay.ts";

export interface ReattachableSession {
  readonly threadId: string;
  readonly terminalId: string;
  readonly cwd: string;
  readonly cols: number;
  readonly rows: number;
  readonly history: BoundedTerminalHistory;
  pendingHistoryControlSequence: string;
  process: PtyAdapter.PtyProcess | null;
  shell: string | null;
  pid: number | null;
  status: "starting" | "running" | "exited" | "error";
  exitCode: number | null;
  exitSignal: number | null;
  eventSequence: number;
  unsubscribeData: (() => void) | null;
  unsubscribeExit: (() => void) | null;
  processEventDrainRunning: boolean;
}

export const tryReattachDetachedSession = Effect.fn("terminal.tryReattachDetachedSession")(
  function* <S extends ReattachableSession>(input: {
    readonly ptyAdapter: PtyAdapter.PtyAdapter["Service"];
    readonly sessionKey: string;
    readonly session: S;
    readonly cols: number;
    readonly rows: number;
    readonly persistHistory: (
      threadId: string,
      terminalId: string,
      history: BoundedTerminalHistory,
    ) => Effect.Effect<void>;
    readonly modifyState: <A>(fn: (state: unknown) => readonly [A, unknown]) => Effect.Effect<A>;
    readonly advanceSequence: (session: S) => { readonly sequence: number };
    readonly enqueueEvent: (
      session: S,
      pid: number,
      event:
        | { readonly type: "output"; readonly data: string }
        | { readonly type: "exit"; readonly event: PtyAdapter.PtyExitEvent },
    ) => boolean;
    readonly drainEvents: (session: S, pid: number) => void;
    readonly publishStarted: (session: S, sequence: number) => Effect.Effect<void>;
    readonly publishExited: (
      session: S,
      sequence: number,
      exited: PtyAdapter.PtyExitEvent,
    ) => Effect.Effect<void>;
  }): Effect.fn.Return<boolean> {
    if (input.ptyAdapter.reattach === undefined) return false;
    const reattachedOption = yield* input.ptyAdapter
      .reattach(input.sessionKey)
      .pipe(Effect.orElseSucceed(() => Option.none<PtyAdapter.ReattachedPty>()));
    if (Option.isNone(reattachedOption)) return false;

    const reattached = reattachedOption.value;
    if (reattached.cwd !== input.session.cwd) {
      reattached.process.kill();
      return false;
    }

    if (reattached.missedOutput.length > 0) {
      const sanitized = terminalHistoryReplay.sanitizeTerminalHistoryChunk(
        input.session.pendingHistoryControlSequence,
        reattached.missedOutput,
      );
      input.session.pendingHistoryControlSequence = sanitized.pendingControlSequence;
      if (sanitized.visibleText.length > 0) {
        input.session.history.append(sanitized.visibleText);
        yield* input.persistHistory(
          input.session.threadId,
          input.session.terminalId,
          input.session.history,
        );
      }
    }

    const exited = reattached.exited;
    if (exited !== undefined) {
      let seq = input.session.eventSequence;
      yield* input.modifyState((state) => {
        input.session.shell = reattached.shell;
        input.session.pid = null;
        input.session.process = null;
        input.session.status = "exited";
        input.session.exitCode = exited.exitCode;
        input.session.exitSignal = exited.signal;
        seq = input.advanceSequence(input.session).sequence;
        return [undefined, state] as const;
      });
      yield* input.publishExited(input.session, seq, exited);
      return true;
    }

    const processPid = reattached.process.pid;
    let eventsActivated = false;
    let seq = input.session.eventSequence;
    yield* input.modifyState((state) => {
      input.session.process = reattached.process;
      input.session.shell = reattached.shell;
      input.session.pid = processPid;
      input.session.status = "running";
      input.session.unsubscribeData = reattached.process.onData((data) => {
        if (!input.enqueueEvent(input.session, processPid, { type: "output", data })) return;
        if (eventsActivated) input.drainEvents(input.session, processPid);
      });
      input.session.unsubscribeExit = reattached.process.onExit((event) => {
        if (!input.enqueueEvent(input.session, processPid, { type: "exit", event })) return;
        if (eventsActivated) input.drainEvents(input.session, processPid);
      });
      seq = input.advanceSequence(input.session).sequence;
      return [undefined, state] as const;
    });
    if (reattached.cols !== input.cols || reattached.rows !== input.rows) {
      reattached.process.resize(input.cols, input.rows);
    }
    yield* input.publishStarted(input.session, seq);
    eventsActivated = true;
    if (input.session.processEventDrainRunning) input.drainEvents(input.session, processPid);
    return true;
  },
);

export const shutdownTerminalSessions = Effect.fn("terminal.shutdownSessions")(function* <
  S extends Pick<ReattachableSession, "threadId" | "terminalId" | "history" | "process">,
>(input: {
  readonly intentReaderOption: Option.Option<
    DesktopStopIntentReader.DesktopStopIntentReader["Service"]
  >;
  readonly restartMarkerOption: Option.Option<RuntimeDrain.RuntimeRestartMarker["Service"]>;
  /** A service restart arrives as a plain SIGTERM; only its files tell it from a stop. */
  readonly checkServiceRestartPending?: Effect.Effect<boolean>;
  readonly ptyAdapter: PtyAdapter.PtyAdapter["Service"];
  readonly drainSessions: Effect.Effect<ReadonlyArray<S>>;
  readonly persistHistory: (
    threadId: string,
    terminalId: string,
    history: BoundedTerminalHistory,
  ) => Effect.Effect<void>;
  readonly flushPersist: (threadId: string, terminalId: string) => Effect.Effect<void>;
  readonly cleanupHandles: (session: S) => void;
  readonly clearKillFiber: (proc: PtyAdapter.PtyProcess) => Effect.Effect<void>;
  readonly runKillEscalation: (
    proc: PtyAdapter.PtyProcess,
    threadId: string,
    terminalId: string,
  ) => Effect.Effect<void>;
}) {
  const intent = Option.isSome(input.intentReaderOption)
    ? yield* input.intentReaderOption.value.atShutdown
    : Option.none();
  const marked = Option.isSome(input.restartMarkerOption)
    ? yield* input.restartMarkerOption.value.isRestart
    : false;
  let isRestart = RuntimeDrain.stopKind(marked, intent) === "restart";
  if (!isRestart && input.checkServiceRestartPending !== undefined) {
    // A failed check must not skip terminal cleanup.
    isRestart = yield* input.checkServiceRestartPending.pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning("Could not check for a pending service restart", { cause }).pipe(
          Effect.as(false),
        ),
      ),
    );
    if (isRestart && Option.isSome(input.restartMarkerOption)) {
      yield* input.restartMarkerOption.value.markRestart;
    }
  }
  const sessions = yield* input.drainSessions;

  yield* Effect.forEach(
    sessions,
    Effect.fn("terminal.cleanupSession")(function* (session: S) {
      yield* input
        .persistHistory(session.threadId, session.terminalId, session.history)
        .pipe(Effect.ignore);
      yield* input.flushPersist(session.threadId, session.terminalId).pipe(Effect.ignore);
      input.cleanupHandles(session);
      if (!session.process) return;
      yield* input.clearKillFiber(session.process);
      if (isRestart && session.process.detach !== undefined) {
        session.process.detach();
        return;
      }
      yield* input.runKillEscalation(session.process, session.threadId, session.terminalId);
    }),
    { concurrency: "unbounded", discard: true },
  );

  if (!isRestart && input.ptyAdapter.shutdownHost !== undefined) {
    yield* input.ptyAdapter.shutdownHost().pipe(Effect.ignore);
  }
});
