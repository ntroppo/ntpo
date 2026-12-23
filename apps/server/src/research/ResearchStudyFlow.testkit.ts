import {
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthStandardClientScopes,
  ProjectId,
} from "@ntpo/contracts";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import * as Layer from "effect/Layer";
import * as RpcTest from "effect/rpc/RpcTest";
import { onMainListenerAuth } from "../auth/connectionContext.testkit.ts";
import { EnvironmentAuth } from "../auth/EnvironmentAuth.ts";
import * as RpcAuthorization from "../auth/RpcAuthorization.ts";
import { SocketSession } from "../auth/SessionSocketLifetime.ts";
import { RpcInstrumentation } from "../observability/RpcInstrumentation.ts";
import { make as makeProcessRunner } from "../processRunner.ts";
import { http } from "./ResearchAllocation.testkit.ts";
import { makeResearchRpcHandlers, ServerWsResearchRpcGroup } from "./ResearchRpcHandlers.ts";

export const pairDesktopSession = Effect.gen(function* () {
  const auth = onMainListenerAuth(yield* EnvironmentAuth);
  const storeMod = yield* Effect.promise(() => import("../auth/SessionStore.ts"));
  const store = yield* storeMod.SessionStore;
  const pair = yield* auth.issuePairingCredential({
    scopes: [...AuthStandardClientScopes],
    label: "ntpo desktop",
  });
  const browser = yield* auth.createBrowserSession(pair.credential, { deviceType: "desktop" });
  const request = http({ cookie: store.cookieName + "=" + browser.sessionToken });
  return yield* auth.authenticateBrowserSession(request);
});

export const pairForeignSession = Effect.gen(function* () {
  const auth = onMainListenerAuth(yield* EnvironmentAuth);
  const storeMod = yield* Effect.promise(() => import("../auth/SessionStore.ts"));
  const store = yield* storeMod.SessionStore;
  const pair = yield* auth.issuePairingCredential({
    scopes: [...AuthStandardClientScopes],
  });
  const browser = yield* auth.createBrowserSession(pair.credential, { deviceType: "desktop" });
  const request = http({ cookie: store.cookieName + "=" + browser.sessionToken });
  return yield* auth.authenticateBrowserSession(request);
});

export const rpcClient = (session: Effect.Success<typeof pairDesktopSession> | null) =>
  Effect.gen(function* () {
    const handlers = yield* makeResearchRpcHandlers().pipe(
      Effect.provideService(SocketSession, session),
    );
    return yield* RpcTest.makeClient(ServerWsResearchRpcGroup).pipe(
      Effect.provide(
        Layer.mergeAll(
          ServerWsResearchRpcGroup.toLayer(handlers),
          RpcAuthorization.layer([AuthOrchestrationReadScope, AuthOrchestrationOperateScope]),
          Layer.succeed(
            RpcInstrumentation,
            RpcInstrumentation.of((effect) => effect),
          ),
        ),
      ),
    );
  });

export const setupInput = (pid: ProjectId) => ({
  projectId: pid,
  hypothesis: "인덱스 탐색이 선형 탐색보다 빠르다",
  metric: "median_ms",
  metricUnit: "ms",
  metricDirection: "lower_is_better" as const,
  baselineCommand: "node baseline.mjs",
  experimentCommand: "node experiment.mjs",
  targets: [
    { targetId: "local-machine", label: "로컬 장비", mode: "local" as const, allowed: true },
    { targetId: "ssh-loopback", label: "SSH 루프백", mode: "ssh" as const, allowed: true },
  ],
  budgetUnit: "cpu_ms" as const,
  budgetCeiling: 100,
  expiryMinutes: 60,
  policy: "fast-result" as const,
  coordinatorMode: "local" as const,
});

export const awaitFile = Effect.fn("ResearchStudyTest.awaitFile")(function* (file: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  // Install the watcher before the initial check so a fast run cannot finish in between.
  const ready = yield* Deferred.make<void>();
  const changes = fs.watch(path.dirname(file), {
    onReady: () => Deferred.doneUnsafe(ready, Effect.void),
  });
  yield* Stream.merge(Stream.fromEffect(Deferred.await(ready)), changes).pipe(
    Stream.filterEffect(() => fs.exists(file)),
    Stream.runHead,
  );
});

export const studyRepository = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const tmp = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-study-" });
  const workDir = path.join(tmp, "Lee's 원본 프로젝트");
  yield* fs.makeDirectory(workDir);
  const runner = yield* makeProcessRunner();
  const git = Effect.fn("ResearchStudyTest.git")(function* (...args: string[]) {
    const result = yield* runner.run({ command: "git", cwd: workDir, args });
    if (result.code !== 0) throw new Error(result.stderr);
    return result.stdout;
  });
  yield* git("init", "--quiet");
  yield* fs.writeFileString(path.join(workDir, "input.txt"), "original");
  yield* git("add", "input.txt");
  yield* git(
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.invalid",
    "-c",
    "commit.gpgSign=false",
    "commit",
    "-qm",
    "initial",
  );
  return { tmp, workDir, git };
});
