import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { DEFAULT_SERVER_SETTINGS, EnvironmentId, ServerSelfUpdateError } from "@ntpo/contracts";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as Queue from "effect/Queue";
import { HttpClient, HttpClientResponse } from "effect/http";
import * as HttpClientError from "effect/http/HttpClientError";
import { TestClock } from "effect/testing";
import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as ServerActivation from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as ServerSelfUpdate from "./selfUpdate.ts";
import * as ServiceLauncherClient from "./serviceLauncherClient.ts";
import * as SshRuntimeAutoUpdate from "./sshRuntimeAutoUpdate.ts";
import type { ServiceUpdateRecord } from "./serviceProtocol.ts";
import * as AutoUpdate from "./autoUpdate.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const publishedAt = "2026-10-01T00:00:00Z";
const published = Date.parse(publishedAt);
const stable = "1.1.0";
const preview = "1.1.0-preview.20261001.2";
const release = (version: string, date: string | undefined = publishedAt) => ({
  tag_name: `v${version}`,
  ...(date === undefined ? {} : { published_at: date }),
});

it.each([0, 99])("rollout bucket %s opens exactly at its deadline", (bucket) => {
  const deadline = published + 48 * HOUR + (bucket / 100) * 72 * HOUR;
  const eligible = (now: number) => AutoUpdate.isRolloutEligible({ bucket, publishedAt, now });
  expect(eligible(deadline - 1)).toBe(false);
  expect(eligible(deadline)).toBe(true);
  expect(eligible(deadline + 1)).toBe(true);
});

it.each([undefined, "", "invalid-date"])("never rolls out a release with date %s", (date) => {
  expect(
    AutoUpdate.isRolloutEligible({
      bucket: 0,
      publishedAt: date,
      now: published + 1_000 * HOUR,
    }),
  ).toBe(false);
});

it.effect("uses the first four SHA256 bytes with a colon separator", () =>
  Effect.gen(function* () {
    // SHA256('env:1.1.0') starts with 4d87eb7e, whose uint32 big endian value is bucket 78.
    expect(yield* AutoUpdate.rolloutBucket("env", "1.1.0")).toBe(78);
    expect(yield* AutoUpdate.rolloutBucket("env", "1.1.0")).not.toBe(
      yield* AutoUpdate.rolloutBucket("env", "1.1.1"),
    );
  }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
);

const makeHarness = Effect.fn("test.auto_update.harness")(function* (
  options: {
    readonly ownVersion?: string;
    readonly capability?: "boot-service" | "desktop-managed" | null;
    readonly lastUpdate?: ServiceUpdateRecord;
    readonly activated?: boolean;
    /** Run as a client-launched SSH runtime instead of under the service launcher. */
    readonly sshRuntime?: boolean;
    readonly sshRuntimeService?: SshRuntimeAutoUpdate.SshRuntimeAutoUpdate["Service"];
  } = {},
) {
  const fs = yield* FileSystem.FileSystem;
  const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-auto-update-" });
  const config = yield* ServerConfig.ServerConfig.pipe(
    Effect.provide(ServerConfig.layerTest(process.cwd(), baseDir)),
  );
  const events = yield* Queue.unbounded<ReadonlyArray<unknown>>();
  const requests = yield* Queue.unbounded<number>();
  const logs: ReadonlyArray<unknown>[] = [];
  const state = {
    enabled: true,
    updating: false,
    busy: false,
    failedPreparation: false,
    activationError: false,
    reply: "ok" as "ok" | "invalid" | "network",
    releases: [release("99.0.0-preview.20261001.9"), release(preview), release(stable)],
    requests: 0,
    prepared: [] as string[],
    updates: [] as Parameters<ServerSelfUpdate.ServerSelfUpdate["Service"]["update"]>[],
    sshOwned: true,
    sshBusy: false,
    sshFailedTarget: undefined as string | undefined,
    sshActivations: [] as string[],
    sshCleared: 0,
  };
  const prepareStarted = yield* Deferred.make<void>();
  const preparationGate = yield* Deferred.make<void>();
  let holdPreparation = false;
  const prepare = (targetVersion: string) =>
    Effect.gen(function* () {
      state.prepared.push(targetVersion);
      yield* Deferred.succeed(prepareStarted, undefined);
      if (holdPreparation) yield* Deferred.await(preparationGate);
      if (state.failedPreparation)
        return yield* new ServerSelfUpdateError({ reason: "checksum mismatch" });
    });
  const sshRuntime = SshRuntimeAutoUpdate.SshRuntimeAutoUpdate.of({
    supported: options.sshRuntime === true,
    owned: Effect.sync(() => state.sshOwned),
    replacedInto: Effect.sync((): string | undefined => undefined),
    isUpdating: Effect.sync(() => state.updating),
    failedTarget: Effect.sync(() => state.sshFailedTarget),
    prepare,
    activate: (targetVersion) =>
      Effect.sync(() => {
        state.sshActivations.push(targetVersion);
        return state.sshBusy ? ("busy" as const) : ("requested" as const);
      }),
    clearPending: Effect.sync(() => {
      state.sshCleared++;
    }),
    admitDrain: () => Effect.succeed(true),
  });
  const selfUpdate = ServerSelfUpdate.ServerSelfUpdate.of({
    capability:
      options.sshRuntime === true
        ? null
        : options.capability === undefined
          ? "boot-service"
          : options.capability,
    isUpdating: Effect.sync(() => state.updating),
    prepare,
    update: (...args) =>
      Effect.gen(function* () {
        state.updates.push(args);
        if (state.busy)
          return yield* new ServerSelfUpdateError({
            reason: ServerSelfUpdate.SERVER_UPDATE_BUSY_REASON,
          });
        if (state.activationError)
          return yield* new ServerSelfUpdateError({ reason: "launcher unavailable" });
        state.updating = true;
        return {
          method: "boot-service" as const,
          targetVersion: args[0].targetVersion,
          updateId: "update-1",
        };
      }),
    commitDesktopUpdate: () => Effect.never,
  });
  const httpClient = HttpClient.make((request) =>
    Effect.gen(function* () {
      state.requests++;
      yield* Queue.offer(requests, state.requests);
      if (state.reply === "network")
        return yield* new HttpClientError.HttpClientError({
          reason: new HttpClientError.TransportError({ request, cause: new Error("offline") }),
        });
      return HttpClientResponse.fromWeb(
        request,
        Response.json(state.reply === "invalid" ? { bad: true } : state.releases),
      );
    }),
  );
  const logger = Logger.make(({ message }) => {
    const parts: ReadonlyArray<unknown> = Array.isArray(message) ? message : [message];
    logs.push(parts);
    Queue.offerUnsafe(events, parts);
  });
  const autoUpdate = yield* AutoUpdate.make({ ownVersion: options.ownVersion ?? "1.0.0" }).pipe(
    Effect.provideService(ServerSelfUpdate.ServerSelfUpdate, selfUpdate),
    Effect.provideService(
      SshRuntimeAutoUpdate.SshRuntimeAutoUpdate,
      options.sshRuntimeService ?? sshRuntime,
    ),
    Effect.provideService(ServiceLauncherClient.ServiceLauncherClient, {
      managed: true,
      ...(options.lastUpdate === undefined ? {} : { lastUpdate: options.lastUpdate }),
      requestUpdate: () => Effect.die("scheduler bypassed self-update"),
      prepareTrial: Effect.undefined,
    }),
    Effect.provide(
      Layer.mock(ServerSettings.ServerSettingsService)({
        getSettings: Effect.sync(() => ({
          ...DEFAULT_SERVER_SETTINGS,
          automaticServerUpdates: state.enabled,
        })),
      }),
    ),
    Effect.provideService(ServerEnvironment.ServerEnvironmentIdentity, {
      getEnvironmentId: Effect.succeed(EnvironmentId.make("env")),
    }),
    Effect.provideService(ServerConfig.ServerConfig, config),
    Effect.provideService(HttpClient.HttpClient, httpClient),
  );
  const activation = yield* Deferred.make<void>();
  if (options.activated !== false) yield* Deferred.succeed(activation, undefined);
  const fiber = yield* ServerActivation.forkParkedFiber(
    autoUpdate.run.pipe(Effect.provide(Logger.layer([logger], { mergeWithExisting: false }))),
  ).pipe(Effect.provideService(ServerActivation.ServerActivation, Deferred.await(activation)));
  const awaitEvent = Effect.fn("test.auto_update.await_event")(function* (name: string) {
    while (true) {
      const event = yield* Queue.take(events);
      if (event[0] === `server.auto_update.${name}`) return event;
    }
  });
  return {
    state,
    logs,
    fiber,
    activation,
    awaitEvent,
    awaitRequest: Queue.take(requests),
    prepareStarted,
    preparationGate,
    holdPreparation: () => {
      holdPreparation = true;
    },
  };
});

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))("server auto-update", (it) => {
  it.effect.each([{}, { sshRuntime: true }])(
    "never checks, prepares or activates a release while NTPO release updates are off (%o)",
    (options) =>
      Effect.gen(function* () {
        yield* TestClock.setTime(published + 10 * 24 * HOUR);
        const h = yield* makeHarness(options);
        yield* Fiber.join(h.fiber);
        yield* TestClock.adjust(24 * HOUR);
        expect(h.logs).toEqual([
          ["server.auto_update.skipped", { reason: "release-updates-disabled" }],
        ]);
        expect(h.state.requests).toBe(0);
        expect(h.state.prepared).toEqual([]);
        expect(h.state.updates).toEqual([]);
        expect(h.state.sshActivations).toEqual([]);
      }),
  );
});
