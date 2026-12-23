import * as NodeServices from "@effect/platform-node/NodeServices";
import * as HostProcess from "@ntpo/shared/HostProcess";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";

import { createDevRunnerEnv } from "./dev-runner.ts";

it.layer(NodeServices.layer)("dev-runner home", (it) => {
  it.effect("expands a home-relative ntpo home the way the server does", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const homeFor = (ntpoHome: string) =>
        createDevRunnerEnv({
          mode: "dev",
          baseEnv: {},
          serverOffset: 0,
          webOffset: 0,
          ntpoHome,
          browser: undefined,
          autoBootstrapProjectFromCwd: undefined,
          logWebSocketEvents: undefined,
          host: undefined,
          port: undefined,
          devUrl: undefined,
        }).pipe(
          Effect.provideService(HostProcess.HomeDirectory, "/home/dev"),
          Effect.map((env) => env.NTPO_HOME),
        );

      assert.equal(yield* homeFor("~/ntpo-dev"), path.join("/home/dev", "ntpo-dev"));
      assert.equal(yield* homeFor("~"), "/home/dev");
      assert.equal(yield* homeFor("~\\ntpo-dev"), path.join("/home/dev", "ntpo-dev"));
      assert.equal(yield* homeFor("  ~/ntpo-dev  "), path.join("/home/dev", "ntpo-dev"));
      assert.equal(yield* homeFor("~someone/ntpo-dev"), path.resolve("~someone/ntpo-dev"));
      assert.equal(yield* homeFor("relative/ntpo-dev"), path.resolve("relative/ntpo-dev"));
      assert.equal(yield* homeFor("/tmp/ntpo-dev"), path.resolve("/tmp/ntpo-dev"));
    }),
  );
});
