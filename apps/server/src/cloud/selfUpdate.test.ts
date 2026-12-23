import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  ServerSelfUpdateError,
  ServerSelfUpdateProgressEvent,
  type ServerSelfUpdateResult,
  ThreadId,
} from "@ntpo/contracts";
import * as Cause from "effect/Cause";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";

import * as ServerSelfUpdate from "./selfUpdate.ts";

const encodeUpdateError = Schema.encodeSync(ServerSelfUpdateError);
const decodeUpdateError = Schema.decodeUnknownSync(ServerSelfUpdateError);
const encodeProgressEvent = Schema.encodeSync(ServerSelfUpdateProgressEvent);
const decodeProgressEvent = Schema.decodeUnknownSync(ServerSelfUpdateProgressEvent);

const makeProgressHarness = Effect.fn("test.make_update_progress_harness")(function* (
  update: ServerSelfUpdate.ServerSelfUpdate["Service"]["update"],
) {
  const queue = yield* Queue.unbounded<
    ServerSelfUpdateProgressEvent,
    ServerSelfUpdateError | Cause.Done
  >();
  const selfUpdate = ServerSelfUpdate.ServerSelfUpdate.of({
    capability: "boot-service",
    isUpdating: Effect.succeed(false),
    prepare: () => Effect.void,
    update,
    commitDesktopUpdate: () => Effect.never,
  });
  const run = Effect.suspend(() =>
    ServerSelfUpdate.runUpdateProgressProducer(queue, selfUpdate, { targetVersion: "1.1.0" }),
  );
  return { queue, run };
});

const expectProgressFailure = Effect.fn("test.expect_update_progress_failure")(function* (
  queue: Queue.Queue<ServerSelfUpdateProgressEvent, ServerSelfUpdateError | Cause.Done>,
) {
  expect(yield* Queue.offer(queue, { type: "progress", stage: "downloading" })).toBe(false);
  const exit = yield* Queue.collect(queue).pipe(Effect.exit);
  expect(Exit.isFailure(exit)).toBe(true);
  if (Exit.isSuccess(exit)) return yield* Effect.die("Expected update progress failure");
  expect(Cause.hasFails(exit.cause)).toBe(true);
  expect(Cause.hasDies(exit.cause)).toBe(false);
  expect(Cause.hasInterrupts(exit.cause)).toBe(false);
  return yield* Effect.failCause(exit.cause).pipe(Effect.flip);
});

it.effect.each(["before progress", "after progress", "synchronous throw"] as const)(
  "closes update progress with the existing error on a producer defect: %s",
  (scenario) =>
    Effect.gen(function* () {
      let starts = 0;
      const h = yield* makeProgressHarness((_input, reportProgress = () => Effect.void) => {
        starts += 1;
        const defect = new Error("synthetic private path /fixture/secret and credential");
        if (scenario === "synchronous throw") throw defect;
        return (scenario === "after progress" ? reportProgress("downloading") : Effect.void).pipe(
          Effect.andThen(Effect.die(defect)),
        );
      });
      yield* h.run.pipe(Effect.exit);
      expect(yield* Queue.offer(h.queue, { type: "progress", stage: "installing" })).toBe(false);
      if (scenario === "after progress") {
        expect(yield* Queue.take(h.queue)).toEqual({ type: "progress", stage: "downloading" });
      }
      const error = yield* expectProgressFailure(h.queue);
      expect(error.reason).toBe(
        "The update progress producer exited unexpectedly. Check update status before retrying.",
      );
      expect(error.cause).toBeUndefined();
      const encoded = encodeUpdateError(error);
      expect(decodeUpdateError(encoded).reason).toBe(error.reason);
      expect(JSON.stringify(encoded)).not.toContain("/fixture/secret");
      expect(starts).toBe(1);
    }),
);

it.effect("closes update progress when the held producer is interrupted", () =>
  Effect.gen(function* () {
    const entered = yield* Deferred.make<void>();
    const release = yield* Deferred.make<ServerSelfUpdateResult>();
    const h = yield* makeProgressHarness(() =>
      Deferred.succeed(entered, undefined).pipe(Effect.andThen(Deferred.await(release))),
    );
    const producer = yield* Effect.forkChild(h.run);
    yield* Deferred.await(entered);
    yield* Fiber.interrupt(producer);
    const error = yield* expectProgressFailure(h.queue);
    expect(error.reason).toBe(
      "The update progress producer exited unexpectedly. Check update status before retrying.",
    );
    expect(error.cause).toBeUndefined();
  }),
);

it.effect("closes update progress with the original typed error", () =>
  Effect.gen(function* () {
    const original = new ServerSelfUpdateError({ reason: "synthetic launcher rejection" });
    const h = yield* makeProgressHarness(() => Effect.fail(original));
    yield* h.run;
    expect(yield* expectProgressFailure(h.queue)).toBe(original);
  }),
);

it.effect.each([
  { targetVersion: "1.1.0", method: "boot-service", updateId: "synthetic-update-id" },
  { targetVersion: "1.1.0", method: "desktop-app", desktopUpdateToken: "synthetic-desktop-token" },
] satisfies ServerSelfUpdateResult[])(
  "closes update progress after exactly one complete event for $method",
  (result) =>
    Effect.gen(function* () {
      const h = yield* makeProgressHarness((_input, reportProgress = () => Effect.void) =>
        reportProgress("downloading").pipe(
          Effect.andThen(reportProgress("installing")),
          Effect.as(result),
        ),
      );
      yield* h.run;
      expect(yield* Queue.offer(h.queue, { type: "progress", stage: "downloading" })).toBe(false);
      const events = yield* Queue.collect(h.queue);
      expect(events).toEqual([
        { type: "progress", stage: "downloading" },
        { type: "progress", stage: "installing" },
        { type: "complete", result },
      ]);
      for (const event of events) {
        const encoded = encodeProgressEvent(event);
        expect(decodeProgressEvent(encoded)).toEqual(event);
      }
    }),
);

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))("server self update", (it) => {
  it.effect("marks running threads at the boot-service handoff", () =>
    Effect.gen(function* () {
      const events: string[] = [];
      const selfUpdate = yield* ServerSelfUpdate.withRunningThreadContinuation({
        mode: "web",
        selfUpdate: {
          capability: "boot-service",
          isUpdating: Effect.succeed(false),
          prepare: () => Effect.void,
          update: (_input, reportProgress = () => Effect.void) =>
            reportProgress("downloading").pipe(
              Effect.andThen(reportProgress("installing")),
              Effect.as({
                targetVersion: "1.1.0",
                method: "boot-service" as const,
                updateId: "update-id",
              }),
            ),
          commitDesktopUpdate: () => Effect.never,
        },
        prepare: Effect.sync(() => {
          events.push("prepare");
          return [ThreadId.make("thread-running")];
        }),
        clear: () => Effect.sync(() => void events.push("clear")),
      });

      yield* selfUpdate.update({ targetVersion: "1.1.0", continueRunningThreads: true }, (stage) =>
        Effect.sync(() => void events.push(stage)),
      );

      expect(events).toEqual(["downloading", "prepare", "installing"]);
    }),
  );

  it.effect("marks desktop threads only when the prepared update commits", () =>
    Effect.gen(function* () {
      const threadId = ThreadId.make("thread-running-desktop");
      const events: string[] = [];
      const commitError = new ServerSelfUpdateError({ reason: "install failed" });
      const selfUpdate = yield* ServerSelfUpdate.withRunningThreadContinuation({
        mode: "desktop",
        selfUpdate: {
          capability: "boot-service",
          isUpdating: Effect.succeed(false),
          prepare: () => Effect.void,
          update: (_input, reportProgress = () => Effect.void) =>
            reportProgress("installing").pipe(
              Effect.as({
                targetVersion: "1.2.0",
                method: "desktop-app" as const,
                desktopUpdateToken: "desktop-token",
              }),
            ),
          commitDesktopUpdate: () =>
            Effect.sync(() => events.push("commit")).pipe(Effect.andThen(Effect.fail(commitError))),
        },
        prepare: Effect.sync(() => {
          events.push("prepare");
          return [threadId];
        }),
        clear: (threadIds) => Effect.sync(() => void events.push(`clear:${threadIds.join(",")}`)),
      });

      yield* selfUpdate.update({ targetVersion: "1.2.0", continueRunningThreads: true }, (stage) =>
        Effect.sync(() => void events.push(stage)),
      );
      expect(events).toEqual(["installing"]);
      expect(yield* selfUpdate.commitDesktopUpdate("desktop-token").pipe(Effect.flip)).toBe(
        commitError,
      );
      expect(events).toEqual(["installing", "prepare", "commit", `clear:${threadId}`]);
      expect(yield* selfUpdate.commitDesktopUpdate("desktop-token").pipe(Effect.flip)).toBe(
        commitError,
      );
      expect(events).toEqual([
        "installing",
        "prepare",
        "commit",
        `clear:${threadId}`,
        "prepare",
        "commit",
        `clear:${threadId}`,
      ]);
    }),
  );

  it.effect("keeps continuation markers after the boot-service handoff is accepted", () =>
    Effect.gen(function* () {
      const events: string[] = [];
      const selfUpdate = yield* ServerSelfUpdate.withRunningThreadContinuation({
        mode: "web",
        selfUpdate: {
          capability: "boot-service",
          isUpdating: Effect.succeed(false),
          prepare: () => Effect.void,
          update: (
            _input,
            reportProgress = () => Effect.void,
            onHandoffAccepted = () => Effect.void,
          ) =>
            reportProgress("installing").pipe(
              Effect.andThen(onHandoffAccepted()),
              Effect.andThen(Effect.interrupt),
            ),
          commitDesktopUpdate: () => Effect.never,
        },
        prepare: Effect.sync(() => {
          events.push("prepare");
          return [ThreadId.make("thread-accepted-boot-handoff")];
        }),
        clear: () => Effect.sync(() => void events.push("clear")),
      });

      const exit = yield* selfUpdate
        .update({ targetVersion: "1.1.0", continueRunningThreads: true })
        .pipe(Effect.exit);

      expect(exit._tag).toBe("Failure");
      expect(events).toEqual(["prepare"]);
    }),
  );

  it.effect("clears continuation markers for mixed failure and interrupt causes", () =>
    Effect.gen(function* () {
      const events: string[] = [];
      const commitError = new ServerSelfUpdateError({ reason: "install failed" });
      const selfUpdate = yield* ServerSelfUpdate.withRunningThreadContinuation({
        mode: "desktop",
        selfUpdate: {
          capability: "boot-service",
          isUpdating: Effect.succeed(false),
          prepare: () => Effect.void,
          update: () =>
            Effect.succeed({
              targetVersion: "1.2.0",
              method: "desktop-app" as const,
              desktopUpdateToken: "failed-desktop-token",
            }),
          commitDesktopUpdate: (_requestId, onHandoffAccepted = () => Effect.void) =>
            onHandoffAccepted().pipe(
              Effect.andThen(
                Effect.failCause(
                  Cause.fromReasons([
                    Cause.makeFailReason(commitError),
                    Cause.makeInterruptReason(),
                  ]),
                ),
              ),
            ),
        },
        prepare: Effect.sync(() => [ThreadId.make("thread-failed-desktop-install")]),
        clear: () => Effect.sync(() => void events.push("clear")),
      });

      yield* selfUpdate.update({
        targetVersion: "1.2.0",
        continueRunningThreads: true,
      });
      const exit = yield* selfUpdate.commitDesktopUpdate("failed-desktop-token").pipe(Effect.exit);
      expect(exit._tag).toBe("Failure");
      if (exit._tag === "Failure") {
        expect(Cause.hasInterrupts(exit.cause)).toBe(true);
        expect(Cause.hasInterruptsOnly(exit.cause)).toBe(false);
      }
      expect(events).toEqual(["clear"]);
    }),
  );

  // regression: #5181 make remote updates rollback-safe

  // regression: #28198 a slow staged preflight on a loaded host no longer fails the update
});
