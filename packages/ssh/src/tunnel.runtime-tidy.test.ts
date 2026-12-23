import { assert, describe, it } from "@effect/vitest";
import * as NetService from "@ntpo/shared/Net";
import * as NodeServices from "@ntpo/shared/testing/nodeServicesWithCrypto";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { HttpClient } from "effect/http";
import { ChildProcessSpawner } from "effect/process";
import * as SshAuth from "./auth.ts";
import {
  arch,
  ARCHIVE,
  commandArgs,
  isRemoteLaunch,
  makeRunningProcess,
  makeSuccessfulProcess,
  makeUploadFixture,
  platform,
  testHttpClient,
  testNetService,
  uploadTarget,
} from "./tunnel.fixture.ts";
import * as SshTunnel from "./tunnel.ts";

// A host whose tidy-up after an install starts and then never finishes.
const slowTidyHost = Effect.gen(function* () {
  const { directory } = yield* makeUploadFixture();
  const tidyStarted = yield* Deferred.make<void>();
  const tidyEnded = yield* Deferred.make<void>();
  const spawner = ChildProcessSpawner.make((command) =>
    Effect.gen(function* () {
      const args = commandArgs(command);
      if (args.includes("-N")) return makeRunningProcess(() => undefined);
      if (args.includes("ntpo-runtime-cleanup")) {
        yield* Effect.addFinalizer(() => Deferred.succeed(tidyEnded, undefined));
        yield* Deferred.succeed(tidyStarted, undefined);
        return { ...makeSuccessfulProcess(""), exitCode: Effect.never };
      }
      if (isRemoteLaunch(args))
        return makeSuccessfulProcess(
          `{"status":"ready","selectedVersion":"${ARCHIVE.archiveVersion}","remotePort":3773,"serverKind":"managed"}`,
        );
      return makeSuccessfulProcess(
        args.includes("-l") && !args.includes("-c")
          ? JSON.stringify({ platform, arch, ready: false })
          : "",
      );
    }),
  );
  const layer = Layer.mergeAll(
    NodeServices.layer,
    Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, spawner),
    Layer.succeed(HttpClient.HttpClient, testHttpClient),
    Layer.succeed(NetService.NetService, testNetService),
    SshAuth.SshPasswordPrompt.disabledLayer,
    SshTunnel.SshEnvironmentManager.layer({
      resolveCliRunner: Effect.succeed({ ...ARCHIVE, archiveDirectory: directory }),
    }),
  );
  return { tidyStarted, tidyEnded, layer };
});

describe("SSH runtime tidy-up", () => {
  it.effect("opens the connection while the tidy-up after an install is still running", () =>
    Effect.gen(function* () {
      const { tidyStarted, tidyEnded, layer } = yield* slowTidyHost;
      yield* Effect.gen(function* () {
        const manager = yield* SshTunnel.SshEnvironmentManager;
        const result = yield* manager.ensureEnvironment(uploadTarget);
        assert.isFalse("type" in result);
        yield* Deferred.await(tidyStarted);
        assert.isFalse(yield* Deferred.isDone(tidyEnded));
      }).pipe(Effect.provide(layer), Effect.scoped);
      // Closing the app ends the tidy-up instead of leaving its SSH command behind.
      yield* Deferred.await(tidyEnded);
    }).pipe(Effect.provide(NodeServices.layer), Effect.scoped),
  );

  it.effect("regression: disconnecting a device ends its tidy-up while the app stays open", () =>
    Effect.gen(function* () {
      const { tidyStarted, tidyEnded, layer } = yield* slowTidyHost;
      yield* Effect.gen(function* () {
        const manager = yield* SshTunnel.SshEnvironmentManager;
        yield* manager.ensureEnvironment(uploadTarget);
        yield* Deferred.await(tidyStarted);
        yield* manager.disconnectEnvironment(uploadTarget);
        yield* Deferred.await(tidyEnded);
      }).pipe(Effect.provide(layer), Effect.scoped);
    }).pipe(Effect.provide(NodeServices.layer), Effect.scoped),
  );
});
