import { ExecutionEnvironmentDescriptor, type DesktopEnvironmentBootstrap } from "@ntpo/contracts";
import { NTPO_ENVIRONMENT_PATH } from "@ntpo/contracts/legacyT3Names";
import { NTPO_HOME_DIR_NAME } from "@ntpo/shared/ntpoHome";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { HttpClient } from "effect/http";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import * as DesktopAppSettings from "../settings/DesktopAppSettings.ts";

export const HEADLESS_LOCAL_ENVIRONMENT_ID = "headless";
const LABEL = "Headless server";
const POLL_INTERVAL = "5 seconds";
const DESCRIPTOR_TIMEOUT = "2 seconds";
const SESSION_TTL = "30d";
const SESSION_RENEW_MARGIN_MS = 24 * 60 * 60 * 1000;
const FAILED_ISSUE_RETRY_MS = 5 * 60 * 1000;

const EXACT_VERSION =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u;

const RuntimeRecord = Schema.Struct({
  pid: Schema.Number,
  port: Schema.Number,
  origin: Schema.String,
  startedAt: Schema.String,
  instanceId: Schema.optionalKey(Schema.String),
  devUrl: Schema.optionalKey(Schema.String),
  serverVersion: Schema.optionalKey(Schema.String),
});
const decodeRuntimeRecord = Schema.decodeUnknownOption(Schema.fromJsonString(RuntimeRecord));

const IssuedSession = Schema.Struct({ token: Schema.String, expiresAt: Schema.String });
const decodeIssuedSession = Schema.decodeUnknownOption(Schema.fromJsonString(IssuedSession));

export interface HeadlessServerRuntime {
  readonly pid: number;
  readonly startedAt: string;
  readonly instanceId: string;
  readonly serverVersion: string;
  readonly httpBaseUrl: string;
  readonly wsBaseUrl: string;
}

function parseHeadlessServerRuntime(text: string): Option.Option<HeadlessServerRuntime> {
  return Option.flatMap(decodeRuntimeRecord(text), (record) => {
    if (
      !Number.isSafeInteger(record.pid) ||
      record.pid <= 0 ||
      !Number.isSafeInteger(record.port) ||
      record.port < 1 ||
      record.port > 65535 ||
      record.devUrl !== undefined ||
      record.instanceId === undefined ||
      record.instanceId.trim() === "" ||
      record.serverVersion === undefined ||
      !EXACT_VERSION.test(record.serverVersion)
    )
      return Option.none();
    const origin = URL.parse(record.origin);
    if (
      origin === null ||
      origin.protocol !== "http:" ||
      !["127.0.0.1", "localhost"].includes(origin.hostname) ||
      Number(origin.port || "80") !== record.port
    )
      return Option.none();
    return Option.some({
      pid: record.pid,
      startedAt: record.startedAt,
      instanceId: record.instanceId,
      serverVersion: record.serverVersion,
      httpBaseUrl: `http://127.0.0.1:${record.port}/`,
      wsBaseUrl: `ws://127.0.0.1:${record.port}/`,
    });
  });
}

const processExists = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (cause) {
    return cause instanceof Error && "code" in cause && cause.code === "EPERM";
  }
};

export function sameDirectory(
  a: string,
  b: string,
  platform: NodeJS.Platform,
  path: Path.Path,
): boolean {
  if (platform !== "win32") return path.resolve(a) === path.resolve(b);
  const key = (value: string) =>
    path
      .resolve(value)
      .replace(/[\\/]+/gu, "\\")
      .replace(/\\$/u, "")
      .toLowerCase();
  return key(a) === key(b);
}

interface Attached {
  readonly identity: string;
  readonly runtime: HeadlessServerRuntime;
  readonly token: string;
  readonly expiresAt: string;
  readonly expiresAtMs: number;
}

export class DesktopHeadlessServer extends Context.Service<
  DesktopHeadlessServer,
  {
    readonly bootstrap: Effect.Effect<Option.Option<DesktopEnvironmentBootstrap>>;

    readonly refresh: Effect.Effect<void>;
  }
>()("@ntpo/desktop/backend/DesktopHeadlessServer") {}

export const makeWith = Effect.fn("DesktopHeadlessServer.make")(function* (options: {
  readonly attachEnabled: Effect.Effect<boolean>;
}) {
  const environment = yield* DesktopEnvironment.DesktopEnvironment;
  const fs = yield* FileSystem.FileSystem;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const http = yield* HttpClient.HttpClient;
  const path = environment.path;
  const ntpoHome = path.join(environment.homeDirectory, NTPO_HOME_DIR_NAME);
  const runtimeFile = path.join(ntpoHome, "userdata", "server-runtime.json");
  const environmentIdFile = path.join(ntpoHome, "userdata", "environment-id");
  const runtimeBinary = environment.platform === "win32" ? "ntpo.exe" : "ntpo";
  const realPath = (value: string) => fs.realPath(value).pipe(Effect.orElseSucceed(() => value));

  const enabled =
    !environment.isDevelopment &&
    !sameDirectory(
      yield* realPath(environment.stateDir),
      yield* realPath(path.join(ntpoHome, "userdata")),
      environment.platform,
      path,
    );

  const attached = yield* Ref.make(Option.none<Attached>());
  const failed = yield* Ref.make(Option.none<{ identity: string; atMs: number }>());

  const verifyListener = Effect.fn("DesktopHeadlessServer.verifyListener")(function* (
    runtime: HeadlessServerRuntime,
  ) {
    const environmentId = (yield* fs.readFileString(environmentIdFile)).trim();
    const response = yield* http
      .get(new URL(NTPO_ENVIRONMENT_PATH, runtime.httpBaseUrl).href)
      .pipe(Effect.timeout(DESCRIPTOR_TIMEOUT));
    if (response.status !== 200)
      return yield* Effect.fail(`descriptor answered ${response.status}`);
    const descriptor = yield* response.json.pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(ExecutionEnvironmentDescriptor)),
      Effect.timeout(DESCRIPTOR_TIMEOUT),
    );
    if (
      descriptor.environmentId !== environmentId ||
      descriptor.instanceId !== runtime.instanceId ||
      descriptor.serverVersion !== runtime.serverVersion
    )
      return yield* Effect.fail("the listener is not the server its runtime record names");
  });

  const issueSession = (runtime: HeadlessServerRuntime) =>
    Effect.scoped(
      Effect.gen(function* () {
        const runtimeDir = path.join(
          ntpoHome,
          "runtime",
          "ntpo",
          "versions",
          runtime.serverVersion,
        );
        const marker = yield* fs.readFileString(path.join(runtimeDir, ".install-complete"));
        if (marker.trim() !== runtime.serverVersion)
          return yield* Effect.fail("runtime binary is not installed");
        const handle = yield* spawner.spawn(
          ChildProcess.make(
            path.join(runtimeDir, runtimeBinary),
            [
              "auth",
              "session",
              "issue",
              "--base-dir",
              ntpoHome,
              "--subject",
              "desktop-local",
              "--label",
              "ntpo desktop on this device",
              "--ttl",
              SESSION_TTL,
              "--json",
            ],
            { stdin: "ignore", stderr: "ignore" },
          ),
        );
        const [stdout, exitCode] = yield* Effect.all(
          [handle.stdout.pipe(Stream.decodeText(), Stream.mkString), handle.exitCode],
          { concurrency: "unbounded" },
        );
        if (exitCode !== 0) return yield* Effect.fail(`session issue exited with ${exitCode}`);
        const session = decodeIssuedSession(stdout.slice(stdout.indexOf("{")));
        if (Option.isNone(session)) return yield* Effect.fail("session issue printed no session");
        const expiresAtMs = Date.parse(session.value.expiresAt);
        if (!Number.isFinite(expiresAtMs))
          return yield* Effect.fail("session issue printed no expiry");
        return { token: session.value.token, expiresAt: session.value.expiresAt, expiresAtMs };
      }),
    );

  const serialized = yield* Semaphore.make(1);
  const refresh = Effect.gen(function* () {
    if (!enabled) return;
    if (!(yield* options.attachEnabled)) {
      yield* Ref.set(attached, Option.none());
      return;
    }
    const runtime = yield* fs.readFileString(runtimeFile).pipe(
      Effect.map(parseHeadlessServerRuntime),
      Effect.orElseSucceed(() => Option.none<HeadlessServerRuntime>()),
    );
    if (Option.isNone(runtime) || !processExists(runtime.value.pid)) {
      yield* Ref.set(attached, Option.none());
      return;
    }

    const identity = `${runtime.value.instanceId}|${runtime.value.pid}|${runtime.value.startedAt}|${runtime.value.httpBaseUrl}`;
    const now = yield* Clock.currentTimeMillis;
    const current = yield* Ref.get(attached);
    const lastFailure = yield* Ref.get(failed);
    const backingOff =
      Option.isSome(lastFailure) &&
      lastFailure.value.identity === identity &&
      now - lastFailure.value.atMs < FAILED_ISSUE_RETRY_MS;
    const holding = Option.isSome(current) && current.value.identity === identity;

    if (backingOff && !holding) return;
    const reject = Effect.gen(function* () {
      yield* Ref.set(failed, Option.some({ identity, atMs: now }));
      yield* Ref.set(attached, Option.none());
    });
    const verified = (stage: string) =>
      verifyListener(runtime.value).pipe(
        Effect.tapError((cause) =>
          Effect.logWarning("Not attaching the headless ntpo server.", { stage, cause }),
        ),
        Effect.isSuccess,
      );
    if (!(yield* verified("before session"))) return yield* reject;
    if (backingOff || (holding && current.value.expiresAtMs - now > SESSION_RENEW_MARGIN_MS))
      return;
    const issued = yield* issueSession(runtime.value).pipe(
      Effect.tapError((cause) =>
        Effect.logWarning("Could not attach the headless ntpo server.", {
          serverVersion: runtime.value.serverVersion,
          cause,
        }),
      ),
      Effect.option,
    );
    if (Option.isNone(issued)) {
      yield* Ref.set(failed, Option.some({ identity, atMs: now }));
      if (Option.isSome(current) && current.value.identity !== identity)
        yield* Ref.set(attached, Option.none());
      return;
    }
    if (!(yield* verified("before publishing"))) return yield* reject;
    yield* Ref.set(failed, Option.none());
    yield* Ref.set(attached, Option.some({ identity, runtime: runtime.value, ...issued.value }));
  }).pipe(serialized.withPermits(1));

  if (enabled)
    yield* refresh.pipe(Effect.repeat(Schedule.spaced(POLL_INTERVAL)), Effect.forkScoped);

  return DesktopHeadlessServer.of({
    refresh,
    bootstrap: Ref.get(attached).pipe(
      Effect.map(
        Option.map((value): DesktopEnvironmentBootstrap => ({
          id: HEADLESS_LOCAL_ENVIRONMENT_ID,
          label: LABEL,
          runningDistro: null,
          httpBaseUrl: value.runtime.httpBaseUrl,
          wsBaseUrl: value.runtime.wsBaseUrl,
          accessToken: value.token,
          accessTokenExpiresAt: value.expiresAt,
        })),
      ),
    ),
  });
});

export const make = Effect.gen(function* () {
  const settings = yield* DesktopAppSettings.DesktopAppSettings;
  return yield* makeWith({
    attachEnabled: settings.get.pipe(Effect.map((value) => value.headlessServerAttachEnabled)),
  });
});

export const layer = Layer.effect(DesktopHeadlessServer, make);
