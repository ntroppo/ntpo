/**
 * Connects to a real SSH host the way the desktop app does, and checks that this alone installs and
 * starts the runtime. Run: node packages/ssh/src/hostInstall.smoke.ts <ssh alias> <version> <archives>
 */
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeHttpClient from "@effect/platform-node/NodeHttpClient";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NetService from "@ntpo/shared/Net";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { HttpClient } from "effect/http";

import * as SshAuth from "./auth.ts";
import * as SshTunnel from "./tunnel.ts";

const [alias = "", archiveVersion = "", bundledArchiveDirectory = ""] = process.argv.slice(2);
const target = { alias, hostname: alias, username: null, port: null };

const connect = Effect.fn("hostInstallSmoke.connect")(function* () {
  const manager = yield* SshTunnel.SshEnvironmentManager;
  const http = yield* HttpClient.HttpClient;
  const result = yield* manager.ensureEnvironment(target, { issuePairingToken: true });
  if (!("httpBaseUrl" in result)) return yield* Effect.die(`${alias} is not ready: ${result.type}`);
  const response = yield* http.get(result.httpBaseUrl);
  if (response.status !== 200) return yield* Effect.die(`${alias} answered ${response.status}`);
  yield* Console.log(`PASS ${alias}: installed, started and answered through the SSH tunnel`);
});

const manager = SshTunnel.SshEnvironmentManager.layer({
  leaveRemoteServerRunning: true,
  resolveCliRunner: Effect.succeed({
    archiveVersion,
    ownRuntimeVersion: archiveVersion,
    bundledArchiveDirectory,
    attachAppServer: true,
    refreshOwnedRuntimeOnFirstConnection: true,
  }),
});

connect().pipe(
  Effect.scoped,
  Effect.provide(
    manager.pipe(
      Layer.provideMerge(
        Layer.mergeAll(
          NodeCrypto.layer,
          NodeHttpClient.layerUndici,
          NetService.layer,
          SshAuth.SshPasswordPrompt.disabledLayer,
        ),
      ),
      Layer.provideMerge(NodeServices.layer),
    ),
  ),
  NodeRuntime.runMain,
);
