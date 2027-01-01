import createRecoveryIndexes from "../persistence/Migrations/OrchestrationV2/RecoveryIndexes.ts";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { DEFAULT_SERVER_SETTINGS, type OrchestrationV2StoredEvent } from "@ntpo/contracts";
import * as HostProcess from "@ntpo/shared/HostProcess";
import * as NodeSqliteClient from "@ntpo/shared/nodeSqliteClient";
import * as Deferred from "effect/Deferred";
import * as Ref from "effect/Ref";
import * as Layer from "effect/Layer";
import * as Sink from "effect/Sink";
import * as SqlClient from "effect/sql/SqlClient";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as OrchestrationEventStore from "../persistence/OrchestrationEventStore.ts";
import * as Settings from "../serverSettings.ts";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as KeepAwake from "./KeepAwake.ts";

describe("KeepAwake.holdWhileWanted", () => {
  it.effect("leaves an idle host alone and releases the hold when the server scope ends", () =>
    Effect.gen(function* () {
      const wanted = yield* Queue.unbounded<boolean>();
      const transitions = yield* Queue.unbounded<"held" | "released">();
      const hold = Effect.acquireRelease(Queue.offer(transitions, "held"), () =>
        Queue.offer(transitions, "released"),
      ).pipe(Effect.andThen(Effect.never), Effect.scoped);

      yield* Effect.scoped(
        Effect.gen(function* () {
          yield* KeepAwake.holdWhileWanted(Stream.fromQueue(wanted), hold).pipe(Effect.forkScoped);
          yield* Queue.offer(wanted, false);
          yield* TestClock.adjust("120 seconds");
          expect(yield* Queue.size(transitions)).toBe(0);
          yield* Queue.offer(wanted, true);
          expect(yield* Queue.take(transitions)).toBe("held");
        }),
      );

      expect(yield* Queue.take(transitions)).toBe("released");
    }),
  );

  it.effect("keeps one hold across a gap shorter than the grace and releases after it", () =>
    Effect.gen(function* () {
      const wanted = yield* Queue.unbounded<boolean>();
      const transitions = yield* Queue.unbounded<"held" | "released">();
      const hold = Effect.acquireRelease(Queue.offer(transitions, "held"), () =>
        Queue.offer(transitions, "released"),
      ).pipe(Effect.andThen(Effect.never), Effect.scoped);
      yield* KeepAwake.holdWhileWanted(Stream.fromQueue(wanted), hold, "60 seconds").pipe(
        Effect.forkScoped,
      );

      yield* Queue.offer(wanted, true);
      expect(yield* Queue.take(transitions)).toBe("held");

      yield* Queue.offer(wanted, false);
      yield* TestClock.adjust("30 seconds");
      yield* Queue.offer(wanted, true);
      yield* TestClock.adjust("120 seconds");
      expect(yield* Queue.size(transitions)).toBe(0);

      yield* Queue.offer(wanted, false);
      yield* TestClock.adjust("120 seconds");
      expect(yield* Queue.take(transitions)).toBe("released");
      expect(yield* Queue.size(transitions)).toBe(0);
    }),
  );

  it.effect(
    "upgrades from idle to display, downgrades back to idle, and releases display after grace or on disable",
    () =>
      Effect.gen(function* () {
        const wanted = yield* Queue.unbounded<KeepAwake.KeepAwakeWanted>();
        const transitions = yield* Queue.unbounded<string>();
        const hold = (level: KeepAwake.KeepAwakeAssertion) =>
          Effect.acquireRelease(Queue.offer(transitions, `held:${level}`), () =>
            Queue.offer(transitions, `released:${level}`),
          ).pipe(Effect.andThen(Effect.never), Effect.scoped);
        yield* KeepAwake.holdWhileWanted(Stream.fromQueue(wanted), hold, "60 seconds").pipe(
          Effect.forkScoped,
        );

        yield* Queue.offer(wanted, "idle");
        expect(yield* Queue.take(transitions)).toBe("held:idle");

        yield* Queue.offer(wanted, "display");
        expect(yield* Queue.take(transitions)).toBe("released:idle");
        expect(yield* Queue.take(transitions)).toBe("held:display");

        yield* Queue.offer(wanted, "idle");
        expect(yield* Queue.take(transitions)).toBe("released:display");
        expect(yield* Queue.take(transitions)).toBe("held:idle");

        yield* Queue.offer(wanted, "display");
        expect(yield* Queue.take(transitions)).toBe("released:idle");
        expect(yield* Queue.take(transitions)).toBe("held:display");

        yield* Queue.offer(wanted, false);
        yield* TestClock.adjust("30 seconds");
        expect(yield* Queue.size(transitions)).toBe(0);
        yield* TestClock.adjust("30 seconds");
        expect(yield* Queue.take(transitions)).toBe("released:display");

        yield* Queue.offer(wanted, "display");
        expect(yield* Queue.take(transitions)).toBe("held:display");
        yield* Queue.offer(wanted, "disabled");
        expect(yield* Queue.take(transitions)).toBe("released:display");
        expect(yield* Queue.size(transitions)).toBe(0);
      }),
  );
});

const runChanged = {
  sequence: 1,
  commandId: null,
  event: { type: "run.updated" },
} as OrchestrationV2StoredEvent;

const setupWatcher = Effect.fn("test.setupKeepAwake")(function* (
  initial: Partial<typeof DEFAULT_SERVER_SETTINGS> = {},
  spawnerOverride?: ChildProcessSpawner.ChildProcessSpawner["Service"],
  options?: {
    readonly platform?: NodeJS.Platform;
    readonly hasInitialRun?: boolean;
  },
) {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE orchestration_v2_projection_runs(status TEXT, thread_id TEXT)`;
  if (options?.hasInitialRun !== false) {
    yield* sql`INSERT INTO orchestration_v2_projection_runs VALUES ('running', 'fixture')`;
  }
  const settings = yield* Queue.unbounded<typeof DEFAULT_SERVER_SETTINGS>();
  const events = yield* Queue.unbounded<OrchestrationV2StoredEvent>();
  const transitions = yield* Queue.unbounded<"held" | "released">();
  const spawnedCommands = yield* Queue.unbounded<{
    readonly command: string;
    readonly args: ReadonlyArray<string>;
  }>();
  const cursorReads = yield* Ref.make(0);
  const subscriptions = yield* Ref.make(0);
  const watchingRuns = yield* Deferred.make<void>();
  const fakeSpawner = ChildProcessSpawner.make((command) =>
    Effect.acquireRelease(
      Effect.gen(function* () {
        if (command._tag === "StandardCommand") {
          yield* Queue.offer(spawnedCommands, {
            command: command.command,
            args: command.args.map((arg) => (typeof arg === "string" ? arg : String(arg))),
          });
        }
        yield* Queue.offer(transitions, "held");
      }),
      () => Queue.offer(transitions, "released"),
    ).pipe(
      Effect.as(
        ChildProcessSpawner.makeHandle({
          pid: ChildProcessSpawner.ProcessId(1),
          stdout: Stream.empty,
          stderr: Stream.empty,
          all: Stream.empty,
          exitCode: Effect.never,
          isRunning: Effect.succeed(true),
          kill: () => Effect.void,
          stdin: Sink.drain,
          getInputFd: () => Sink.drain,
          getOutputFd: () => Stream.empty,
          unref: Effect.succeed(Effect.void),
        }),
      ),
    ),
  );
  const deps = Layer.mergeAll(
    Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, spawnerOverride ?? fakeSpawner),
    Layer.succeed(SqlClient.SqlClient, sql),
    Layer.succeed(HostProcess.Platform, options?.platform ?? "darwin"),
    Layer.mock(OrchestrationEventStore.OrchestrationEventStore)({
      latestApplicationSequence: Ref.update(cursorReads, (n) => n + 1).pipe(Effect.as(0)),
      streamApplicationEvents: () =>
        Stream.unwrap(
          Effect.acquireRelease(
            Ref.update(subscriptions, (n) => n + 1).pipe(
              Effect.andThen(Deferred.succeed(watchingRuns, undefined)),
            ),
            () => Ref.update(subscriptions, (n) => n - 1),
          ).pipe(Effect.as(Stream.fromQueue(events))),
        ),
    }),
    Layer.mock(Settings.ServerSettingsService)({
      getSettings: Effect.succeed({
        ...DEFAULT_SERVER_SETTINGS,
        ...initial,
      }),
      subscribeChanges: Effect.succeed(Stream.fromQueue(settings)),
    }),
  );
  yield* Layer.build(KeepAwake.layer.pipe(Layer.provide(deps)));
  return {
    sql,
    transitions,
    spawnedCommands,
    settings,
    events,
    cursorReads,
    subscriptions,
    watchingRuns,
  };
});

const sqlite = NodeSqliteClient.layer({ filename: ":memory:" });

it.effect.each(["disable", "failed read"] as const)(
  "releases a running inhibitor immediately on %s",
  (reason) =>
    Effect.gen(function* () {
      const h = yield* setupWatcher();
      expect(yield* Queue.take(h.transitions)).toBe("held");
      if (reason === "disable") {
        yield* Queue.offer(h.settings, {
          ...DEFAULT_SERVER_SETTINGS,
          keepAwakeWhileAgentsWork: false,
        });
      } else {
        yield* h.sql`DROP TABLE orchestration_v2_projection_runs`;
        yield* Queue.offer(h.events, runChanged);
      }
      expect(yield* Queue.take(h.transitions)).toBe("released");
    }).pipe(Effect.provide(sqlite)),
);

it.live.skipIf(HostProcess.Platform.defaultValue() === "win32")(
  "reaps an inhibitor that ignores TERM",
  () =>
    Effect.gen(function* () {
      const realSpawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const spawned = yield* Deferred.make<ChildProcessSpawner.ChildProcessHandle>();
      const options = yield* Deferred.make<ChildProcess.Command>();
      const spawner = ChildProcessSpawner.make((command) =>
        Effect.gen(function* () {
          yield* Deferred.succeed(options, command);
          if (command._tag !== "StandardCommand" || command.options.forceKillAfter === undefined)
            return yield* Effect.die("inhibitor has no termination bound");
          const child = yield* realSpawner.spawn(
            ChildProcess.make(
              process.execPath,
              ["-e", "process.on('SIGTERM',()=>{});console.log('ready');setInterval(()=>{},1000)"],
              { ...command.options, stdout: "pipe" },
            ),
          );
          yield* child.stdout.pipe(Stream.decodeText(), Stream.splitLines, Stream.runHead);
          yield* Deferred.succeed(spawned, child);
          return child;
        }),
      );
      const child = yield* Effect.scoped(
        Effect.gen(function* () {
          yield* setupWatcher({}, spawner);
          const command = yield* Deferred.await(options);
          expect(
            command._tag === "StandardCommand" && command.options.forceKillAfter,
          ).toBeDefined();
          return yield* Deferred.await(spawned);
        }),
      );
      expect(yield* child.isRunning).toBe(false);
    }).pipe(Effect.provide(Layer.mergeAll(sqlite, NodeServices.layer))),
);

it.effect("seeks the recovery partial index for the active-run snapshot", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`CREATE TABLE orchestration_events(stream_id TEXT, application_event_version INT, aggregate_kind TEXT, event_type TEXT)`;
    yield* sql`CREATE TABLE orchestration_v2_projection_runs(status TEXT, thread_id TEXT)`;
    yield* sql`CREATE TABLE orchestration_v2_projection_runtime_requests(thread_id TEXT, status TEXT)`;
    yield* sql`CREATE TABLE orchestration_v2_projection_turn_items(thread_id TEXT, type TEXT, status TEXT)`;
    yield* createRecoveryIndexes;
    const plan = yield* sql.unsafe<{ detail: string }>(
      "EXPLAIN QUERY PLAN " + KeepAwake.ACTIVE_RUN_SNAPSHOT_SQL,
    );
    expect(plan.map((row) => row.detail)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(
          /SEARCH .* USING COVERING INDEX orchestration_v2_projection_runs_recovery_idx/,
        ),
      ]),
    );
  }).pipe(Effect.provide(sqlite)),
);

it.effect("takes its first activity snapshot when keep-awake is enabled", () =>
  Effect.gen(function* () {
    const h = yield* setupWatcher({ keepAwakeWhileAgentsWork: false });
    yield* TestClock.adjust("1 second");
    expect(yield* Ref.get(h.cursorReads)).toBe(0);
    yield* Queue.offer(h.settings, DEFAULT_SERVER_SETTINGS);
    expect(yield* Queue.take(h.transitions)).toBe("held");
    expect(yield* Ref.get(h.cursorReads)).toBe(1);
    yield* Queue.offer(h.settings, { ...DEFAULT_SERVER_SETTINGS, keepAwakeWhileAgentsWork: false });
    expect(yield* Queue.take(h.transitions)).toBe("released");
    expect(yield* Ref.get(h.subscriptions)).toBe(0);
  }).pipe(Effect.provide(sqlite)),
);

const display = { "display on": true, "display left alone": false } as const;
const inhibitors = [
  ["darwin", "display on", "caffeinate", "-d"],
  ["darwin", "display left alone", "caffeinate", "-i"],
  ["win32", "display on", "powershell.exe", "[uint32]2147483651"],
  ["win32", "display left alone", "powershell.exe", "[uint32]2147483649"],
  ["linux", "display on", "systemd-inhibit", "--what=idle:sleep"],
  ["linux", "display left alone", "systemd-inhibit", "--what=sleep"],
] as const;

it.effect.each(inhibitors)("on %s with %s runs %s %s", ([platform, screen, command, flag]) =>
  Effect.gen(function* () {
    const h = yield* setupWatcher({ keepDisplayAwake: display[screen] }, undefined, { platform });
    const spawned = yield* Queue.take(h.spawnedCommands);
    expect(spawned.command).toBe(command);
    expect(spawned.args.join(" ")).toContain(flag);
    expect(spawned.args.includes("-d")).toBe(platform === "darwin" && display[screen]);
  }).pipe(Effect.provide(sqlite)),
);

it.effect("always holds without any run and lets go once it returns to working only", () =>
  Effect.gen(function* () {
    const h = yield* setupWatcher({ keepAwakeAlways: true }, undefined, { hasInitialRun: false });
    expect(yield* Queue.take(h.transitions)).toBe("held");
    yield* TestClock.adjust("10 minutes");
    expect(yield* Queue.size(h.transitions)).toBe(0);
    expect(yield* Ref.get(h.cursorReads)).toBe(0);

    yield* Queue.offer(h.settings, DEFAULT_SERVER_SETTINGS);
    yield* Deferred.await(h.watchingRuns);
    yield* TestClock.adjust("1 second");
    yield* TestClock.adjust("60 seconds");
    expect(yield* Queue.take(h.transitions)).toBe("released");
  }).pipe(Effect.provide(sqlite)),
);

it.effect("an older client turning the switch off also ends always", () =>
  Effect.gen(function* () {
    const always = { ...DEFAULT_SERVER_SETTINGS, keepAwakeAlways: true };
    const h = yield* setupWatcher({ keepAwakeAlways: true });
    expect(yield* Queue.take(h.transitions)).toBe("held");
    yield* Queue.offer(h.settings, { ...always, keepAwakeWhileAgentsWork: false });
    expect(yield* Queue.take(h.transitions)).toBe("released");
  }).pipe(Effect.provide(sqlite)),
);

it.effect("switches the running inhibitor when the screen choice changes", () =>
  Effect.gen(function* () {
    const h = yield* setupWatcher();
    expect((yield* Queue.take(h.spawnedCommands)).args).not.toContain("-d");
    yield* Queue.offer(h.settings, { ...DEFAULT_SERVER_SETTINGS, keepDisplayAwake: true });
    expect((yield* Queue.take(h.spawnedCommands)).args).toContain("-d");
  }).pipe(Effect.provide(sqlite)),
);
