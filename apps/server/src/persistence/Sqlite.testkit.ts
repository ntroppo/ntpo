import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NodeSqliteClient from "@ntpo/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";

import * as Sqlite from "./Sqlite.ts";

const snapshot = Effect.runSync(
  Effect.cached(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-test-schema-" });
      const filename = path.join(directory, "schema.sqlite");
      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql`VACUUM INTO ${filename}`;
      }).pipe(Effect.provide(Sqlite.layerMemory));
      return yield* fs.readFile(filename);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  ),
);

export const copyTo = Effect.fn("TestSqlite.copyTo")(function* (filename: string) {
  const fs = yield* FileSystem.FileSystem;
  yield* fs.writeFile(filename, yield* snapshot, { flag: "wx" });
});

export const layer = Layer.unwrap(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-test-database-" });
    const filename = path.join(directory, "state.sqlite");
    yield* copyTo(filename);
    return Layer.effectDiscard(
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql`PRAGMA foreign_keys = ON`;
        yield* sql`PRAGMA journal_mode = WAL`;
        yield* sql`PRAGMA synchronous = NORMAL`;
      }),
    ).pipe(Layer.provideMerge(NodeSqliteClient.layer({ filename })));
  }).pipe(Effect.provide(NodeServices.layer)),
).pipe(Layer.orDie);
