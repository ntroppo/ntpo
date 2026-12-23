// @effect-diagnostics-next-line nodeBuiltinImport:off -- scoped ephemeral HTTP test servers.
import * as NodeHttp from "node:http";

import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { HttpRouter, HttpServer } from "effect/http";

import { attachMainListener } from "../auth/connectionContext.ts";

const onMainServer = <S extends NodeHttp.Server>(server: S): S => {
  attachMainListener(server);
  return server;
};

/** Serves `routes` on a loopback port the way the real server listens, and returns its origin. */
export const serve = Effect.fnUntraced(function* <E, R>(
  routes: Layer.Layer<never, E, R | HttpRouter.HttpRouter>,
) {
  const services = yield* Layer.build(
    HttpRouter.serve(routes, { disableListenLog: true, disableLogger: true }).pipe(
      Layer.provideMerge(
        NodeHttpServer.layer(() => onMainServer(NodeHttp.createServer()), {
          port: 0,
          host: "127.0.0.1",
          websocket: { perMessageDeflate: true },
        }),
      ),
    ),
  );
  return `${HttpServer.formatAddress(Context.get(services, HttpServer.HttpServer).address)}/`;
});
