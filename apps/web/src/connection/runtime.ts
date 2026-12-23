import { Connection } from "@ntpo/client-runtime/connection";
import { ShellSnapshotLoader } from "@ntpo/client-runtime/state/shell";
import {
  BoundedThreadSnapshotLoader,
  ThreadHistoryController,
} from "@ntpo/client-runtime/state/threads";
import { PullRequestDiffLoader } from "@ntpo/client-runtime/state/pull-requests";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { Atom } from "effect/reactivity";

import { isHostedStaticApp } from "../hostedPairing";
import { isLocalEnvironmentDisabled } from "../localEnvironment";
import { resolveInitialServerAuthGateState } from "../environments/primary/auth";

import * as Runtime from "../lib/runtime";
import * as BackgroundActivityReporter from "../lib/backgroundActivityReporter";
import * as ConnectionPlatform from "./platform";
import * as CatalogHost from "./catalogHost";

const layerProvidedConnectionPlatform = ConnectionPlatform.layer.pipe(Layer.provide(Runtime.layer));

const layerSnapshotLoader = Layer.mergeAll(
  BoundedThreadSnapshotLoader.layer,
  ShellSnapshotLoader.layer,
  ThreadHistoryController.layer,
  PullRequestDiffLoader.layer,
);

type ConnectionLayerSource =
  | typeof Connection.layer
  | typeof layerSnapshotLoader
  | typeof Runtime.layer
  | typeof ConnectionPlatform.layer
  | typeof BackgroundActivityReporter.layerObserver
  | typeof BackgroundActivityReporter.layer;

const layerProvidedClientConnection = layerSnapshotLoader.pipe(
  Layer.provideMerge(
    Connection.layerWithOptions({
      drainIo: Effect.callback<void>((resume) => {
        const channel = new MessageChannel();
        const close = () => {
          channel.port1.close();
          channel.port2.close();
        };
        channel.port1.onmessage = () => {
          close();
          resume(Effect.void);
        };
        channel.port2.postMessage(undefined);
        return Effect.sync(close);
      }),
      environmentThemes: true,
      usageLimitSources: true,
      usageLimitsCommand: true,
    }),
  ),
  Layer.provideMerge(
    Layer.mergeAll(
      Runtime.layer,
      layerProvidedConnectionPlatform,
      BackgroundActivityReporter.layerObserver,
    ),
  ),
);

const layerConnection = Layer.merge(BackgroundActivityReporter.layer, CatalogHost.layer).pipe(
  Layer.provideMerge(layerProvidedClientConnection),
);

const layerForPage = Layer.unwrap(
  Effect.gen(function* () {
    const hostedPairingHost =
      window.location.pathname === "/pair"
        ? new URL(window.location.href).searchParams.get("host")?.trim()
        : undefined;
    if (
      !hostedPairingHost &&
      window.desktopBridge === undefined &&
      !isHostedStaticApp() &&
      !isLocalEnvironmentDisabled()
    ) {
      const auth = yield* Effect.promise(resolveInitialServerAuthGateState);
      if (auth.status === "requires-auth") return yield* Effect.never;
    }
    return layerConnection;
  }),
);

export const connectionAtomRuntime: Atom.AtomRuntime<
  Layer.Success<ConnectionLayerSource>,
  Layer.Error<ConnectionLayerSource>
> = Atom.runtime(layerForPage);
