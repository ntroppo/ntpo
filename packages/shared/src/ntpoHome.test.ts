import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { resolveNtpoHome } from "./ntpoHome.ts";

it.layer(NodeServices.layer)("resolveNtpoHome", (it) => {
  it.effect("is .ntpo even when NTPO or NTPO state sits beside it", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped();
      for (const dir of [".t3/userdata", ".ntpo/userdata", ".ntpo/dev"]) {
        yield* fs.makeDirectory(path.join(root, dir), { recursive: true });
      }
      assert.equal(yield* resolveNtpoHome(root), path.join(root, ".ntpo"));
    }),
  );
});
