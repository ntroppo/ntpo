import * as AuxiliarySqlite from "./storage/AuxiliarySqlite.ts";
import { vi } from "vite-plus/test";
// @effect-diagnostics nodeBuiltinImport:off - seeds other homes' databases as their servers write them, and reads Windows 8.3 names.
import * as NodeChildProcess from "node:child_process";
import * as NodeOS from "node:os";
import * as NodeSqlite from "node:sqlite";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as HostProcess from "@ntpo/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";

import { CHANNEL_STATE_COPY_MARKER_FILE_NAME } from "@ntpo/contracts";

import { otherHomeReason, ownWorktreeRoots, readOtherHomeBindings } from "./otherNtpoHomes.ts";

const withHome = <A, E>(
  run: (
    home: string,
  ) => Effect.Effect<A, E, FileSystem.FileSystem | Path.Path | AuxiliarySqlite.AuxiliarySqlite>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const home = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-homes-" }));
    return yield* run(home).pipe(
      Effect.provideService(HostProcess.HomeDirectory, home),
      Effect.provideService(HostProcess.Environment, {}),
    );
  }).pipe(Effect.provide(AuxiliarySqlite.layer), Effect.scoped, Effect.provide(NodeServices.layer));

const seedDatabase = (file: string, worktreePaths: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fs.makeDirectory(path.dirname(file), { recursive: true });
    const db = new NodeSqlite.DatabaseSync(file);
    db.exec(
      "PRAGMA journal_mode=WAL; CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, payload_json TEXT)",
    );
    for (const [index, worktreePath] of worktreePaths.entries()) {
      db.prepare("INSERT INTO orchestration_v2_projection_threads VALUES (?, ?)").run(
        `thread-${index}`,
        JSON.stringify({ worktreePath }),
      );
    }
    db.close();
  });

/**
 * The same existing folder under another spelling: its 8.3 short name on Windows, which is how
 * TEMP and some settings name it, and a symlink at `link` elsewhere.
 */
const alias = (target: string, link: string) =>
  Effect.gen(function* () {
    if (HostProcess.Platform.defaultValue() === "win32") {
      const short = NodeChildProcess.execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          `(New-Object -ComObject Scripting.FileSystemObject).GetFolder('${target}').ShortPath`,
        ],
        { encoding: "utf8" },
      ).trim();
      assert.notEqual(short.toLowerCase(), target.toLowerCase(), `no 8.3 name for ${target}`);
      return short;
    }
    yield* (yield* FileSystem.FileSystem).symlink(target, link);
    return link;
  });

/**
 * withHome on the system volume on Windows, where a real install's home and TEMP have 8.3 names;
 * CI keeps TEMP on a volume that has none.
 */
const withAliasableHome = <A, E>(
  run: (
    home: string,
  ) => Effect.Effect<A, E, FileSystem.FileSystem | Path.Path | AuxiliarySqlite.AuxiliarySqlite>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory =
      HostProcess.Platform.defaultValue() === "win32"
        ? path.join(NodeOS.homedir(), "AppData", "Local", "Temp")
        : undefined;
    const home = yield* fs.realPath(
      yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-homes-", directory }),
    );
    return yield* run(home).pipe(
      Effect.provideService(HostProcess.HomeDirectory, home),
      Effect.provideService(HostProcess.Environment, {}),
    );
  }).pipe(Effect.provide(AuxiliarySqlite.layer), Effect.scoped, Effect.provide(NodeServices.layer));

describe("otherNtpoHomes", () => {
  it.effect("shows stable's cleanup the worktrees a preview copy still binds, and back", () =>
    withHome((home) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const fs = yield* FileSystem.FileSystem;
        const shared = path.join(home, ".ntpo", "desktop", "worktrees", "repo", "feature");
        yield* fs.makeDirectory(shared, { recursive: true });
        const stableDb = path.join(home, ".ntpo", "desktop", "userdata", "statev2.sqlite");
        const previewDb = path.join(home, ".ntpo", "desktop-nightly", "userdata", "statev2.sqlite");
        yield* seedDatabase(stableDb, [shared]);
        yield* seedDatabase(previewDb, [shared]);

        const fromStable = yield* readOtherHomeBindings({ ownDatabase: stableDb });
        assert.isTrue(fromStable.worktreePaths.has(shared));
        assert.deepEqual(fromStable.unreadable, []);
        const fromPreview = yield* readOtherHomeBindings({ ownDatabase: previewDb });
        assert.isTrue(fromPreview.worktreePaths.has(shared));
      }),
    ),
  );

  it.effect("reports another home's database it cannot read, so nothing is removed", () =>
    withHome((home) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const fs = yield* FileSystem.FileSystem;
        const stableDb = path.join(home, ".ntpo", "desktop", "userdata", "statev2.sqlite");
        yield* seedDatabase(stableDb, []);
        const broken = path.join(home, ".ntpo", "desktop-nightly", "userdata", "statev2.sqlite");
        yield* fs.makeDirectory(path.dirname(broken), { recursive: true });
        yield* fs.writeFileString(broken, "not a database");

        const bindings = yield* readOtherHomeBindings({ ownDatabase: stableDb });
        assert.deepEqual(bindings.unreadable, [broken]);
      }),
    ),
  );

  it.effect(
    "treats another home it cannot check as unreadable, so cleanup keeps every worktree",
    () =>
      withHome((home) =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const fs = yield* FileSystem.FileSystem;
          const stableDb = path.join(home, ".ntpo", "desktop", "userdata", "statev2.sqlite");
          yield* seedDatabase(stableDb, []);
          const previewDb = path.join(
            home,
            ".ntpo",
            "desktop-nightly",
            "userdata",
            "statev2.sqlite",
          );
          const bindings = yield* readOtherHomeBindings({ ownDatabase: stableDb }).pipe(
            Effect.provideService(FileSystem.FileSystem, {
              ...fs,
              exists: (target) =>
                target === previewDb
                  ? Effect.fail(
                      PlatformError.systemError({
                        _tag: "PermissionDenied",
                        module: "FileSystem",
                        method: "exists",
                        pathOrDescriptor: target,
                      }),
                    )
                  : fs.exists(target),
            }),
          );
          assert.deepEqual(bindings.unreadable, [previewDb]);
        }),
      ),
  );

  it.effect("keeps each app's automatic cleanup inside its own worktree folder", () =>
    withHome((home) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const stable = path.join(home, ".ntpo", "desktop");
        const preview = path.join(home, ".ntpo", "desktop-nightly");
        const roots = [path.join(stable, "worktrees"), path.join(preview, "worktrees")];

        // A preview copy keeps stable's settings, including a worktree folder set there.
        assert.deepEqual(yield* ownWorktreeRoots({ roots, baseDir: preview }), [roots[1]]);
        // Stable's own folder sits inside ~/.ntpo, which is another home, yet it stays its own.
        assert.deepEqual(yield* ownWorktreeRoots({ roots, baseDir: stable }), [roots[0]]);
        // A folder outside every ntpo home stays a root for whichever app configured it.
        const custom = path.join(home, "worktrees");
        assert.deepEqual(yield* ownWorktreeRoots({ roots: [custom], baseDir: preview }), [custom]);
      }),
    ),
  );
  it.effect(
    "keeps a preview copy's automatic cleanup inside its own home, whatever its settings name",
    () =>
      withHome((home) =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const fs = yield* FileSystem.FileSystem;
          const preview = path.join(home, ".ntpo", "desktop-nightly");
          yield* fs.makeDirectory(preview, { recursive: true });
          yield* fs.writeFileString(path.join(preview, CHANNEL_STATE_COPY_MARKER_FILE_NAME), "{}");
          // A custom folder copied from stable's settings holds stable's worktrees too.
          const roots = [path.join(home, "worktrees"), path.join(preview, "worktrees")];
          assert.deepEqual(yield* ownWorktreeRoots({ roots, baseDir: preview }), [roots[1]]);
        }),
      ),
  );

  it.effect(
    "judges each app's worktree folder the same when its home arrives by another name",
    () =>
      withAliasableHome((home) =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          const fs = yield* FileSystem.FileSystem;
          const roots = [
            path.join(home, ".ntpo", "desktop", "worktrees"),
            path.join(home, ".ntpo", "desktop-nightly", "worktrees"),
          ];
          for (const root of roots) yield* fs.makeDirectory(root, { recursive: true });
          const named = yield* alias(home, path.join(home, "home-alias"));
          const judge = (app: string) =>
            ownWorktreeRoots({ roots, baseDir: path.join(named, ".ntpo", app) }).pipe(
              Effect.provideService(HostProcess.HomeDirectory, named),
            );

          assert.deepEqual(yield* judge("desktop-nightly"), [roots[1]]);
          assert.deepEqual(yield* judge("desktop"), [roots[0]]);
        }),
      ),
  );

  it.effect("drops another app's worktree folder when its root is named through an alias", () =>
    withAliasableHome((home) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const fs = yield* FileSystem.FileSystem;
        const stableRoot = path.join(home, ".ntpo", "desktop", "worktrees");
        yield* fs.makeDirectory(stableRoot, { recursive: true });
        const named = yield* alias(stableRoot, path.join(home, "stable-worktrees"));
        const preview = path.join(home, ".ntpo", "desktop-nightly");

        assert.deepEqual(yield* ownWorktreeRoots({ roots: [named], baseDir: preview }), []);
      }),
    ),
  );

  it.effect("keeps a worktree another app's database records under another spelling", () =>
    withAliasableHome((home) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const fs = yield* FileSystem.FileSystem;
        const shared = path.join(home, ".ntpo", "desktop", "worktrees", "repo", "feature");
        yield* fs.makeDirectory(shared, { recursive: true });
        const named = yield* alias(shared, path.join(home, "feature-alias"));
        const previewDb = path.join(home, ".ntpo", "desktop-nightly", "userdata", "statev2.sqlite");
        yield* seedDatabase(previewDb, [named]);

        const bindings = yield* readOtherHomeBindings({
          ownDatabase: path.join(home, ".ntpo", "desktop", "userdata", "statev2.sqlite"),
        });
        assert.deepEqual(bindings.unreadable, []);
        assert.equal(
          otherHomeReason(path, bindings, shared),
          "another NTPO app on this machine uses this worktree",
        );
      }),
    ),
  );
});

it.effect("reads foreign worktree ownership without preparing SQL on the server thread", () =>
  withHome((home) =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const fs = yield* FileSystem.FileSystem;
      const foreign = path.join(home, ".ntpo", "desktop-nightly", "userdata", "statev2.sqlite");
      const checkout = path.join(home, "checkouts", "kept");
      yield* fs.makeDirectory(checkout, { recursive: true });
      yield* seedDatabase(foreign, [checkout]);
      using prepare = vi.spyOn(NodeSqlite.DatabaseSync.prototype, "prepare");
      const bindings = yield* readOtherHomeBindings({
        ownDatabase: path.join(home, ".ntpo", "desktop", "userdata", "statev2.sqlite"),
      });
      assert.isTrue(bindings.worktreePaths.has(checkout));
      assert.deepEqual(bindings.unreadable, []);
      assert.equal(prepare.mock.calls.length, 0);
    }),
  ),
);

it.effect("treats unsupported schemas and failed database opens as unreadable ownership", () =>
  withHome((home) =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const fs = yield* FileSystem.FileSystem;
      const preview = path.join(home, ".ntpo", "desktop-nightly", "userdata", "statev2.sqlite");
      yield* fs.makeDirectory(path.dirname(preview), { recursive: true });
      const seed = new NodeSqlite.DatabaseSync(preview);
      seed.close();
      const ownDatabase = path.join(home, "own.sqlite");
      const unsupported = yield* readOtherHomeBindings({ ownDatabase });
      assert.deepEqual(unsupported.unreadable, [preview]);
      assert.equal(unsupported.worktreePaths.size, 0);
      yield* fs.remove(preview);
      yield* fs.makeDirectory(preview);
      const failedOpen = yield* readOtherHomeBindings({ ownDatabase });
      assert.deepEqual(failedOpen.unreadable, [preview]);
      assert.equal(failedOpen.worktreePaths.size, 0);
    }),
  ),
);
