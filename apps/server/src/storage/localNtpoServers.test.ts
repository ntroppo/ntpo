import * as AuxiliarySqlite from "./AuxiliarySqlite.ts";
import { vi } from "vite-plus/test";
import * as NodeSqlite from "node:sqlite";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as HostProcess from "@ntpo/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as ProcessRunner from "../processRunner.ts";
import * as LocalNtpoServers from "./localNtpoServers.ts";
import { databasesByPid, looksLikeNtpoServer } from "./localNtpoServers.ts";

describe("local NTPO server discovery", () => {
  it("recognises the server entry points the desktop app, dev runner and service start", () => {
    expect(
      looksLikeNtpoServer(
        "/Users/me/.ntpo/runtime/ntpo/versions/0.1.2/ntpo serve --host 127.0.0.1 --port 3774 --base-dir /Users/me/.ntpo",
      ),
    ).toBe(true);
    expect(
      looksLikeNtpoServer(
        "/Applications/NTPO.app/Contents/MacOS/NTPO /Applications/NTPO.app/Contents/Resources/app/apps/server/dist/bin.mjs --bootstrap-fd 3",
      ),
    ).toBe(true);
    expect(looksLikeNtpoServer("node /work/ntpo/apps/server/src/bin.ts serve --port 1")).toBe(true);
    // Every way the CLI runs a server: no subcommand, only flags, or start.
    for (const command of [
      "/usr/local/bin/ntpo start --base-dir /srv/ntpo-home",
      "/usr/local/bin/ntpo --base-dir /srv/ntpo-home",
      "ntpo",
      "C:\\Tools\\ntpo.exe start",
      "node /usr/local/lib/node_modules/ntpo/dist/bin.mjs --port 3774",
    ])
      expect(looksLikeNtpoServer(command), command).toBe(true);
    for (const command of [
      "/usr/local/bin/ntpo thread start --title x",
      "/usr/local/bin/ntpo storage --dry-run",
      "/Applications/NTPO.app/Contents/MacOS/NTPO",
    ])
      expect(looksLikeNtpoServer(command), command).toBe(false);
    // Helpers, test runners and editors that only mention a ntpo path are not servers.
    expect(
      looksLikeNtpoServer(
        "/Applications/NTPO.app/Contents/Frameworks/NTPO Helper (Renderer).app --type=renderer",
      ),
    ).toBe(false);
    expect(looksLikeNtpoServer("node /work/ntpo/node_modules/.bin/vitest run")).toBe(false);
    expect(
      looksLikeNtpoServer(
        "/Applications/NTPO.app/Contents/MacOS/NTPO /Applications/NTPO.app/Contents/Resources/app.asar/apps/server/dist/bin.mjs cua-lease-proxy --control c",
      ),
    ).toBe(false);
  });

  it("reads which database each process holds open from lsof field output", () => {
    const output = [
      "p101",
      "f19",
      "i39914287",
      "n/Users/me/.ntpo/desktop/userdata/statev2.sqlite",
      "f20",
      "i39914288",
      "n/Users/me/.ntpo/desktop/userdata/statev2.sqlite-wal",
      "p202",
      "f3",
      "n/dev/null",
      "p303",
      "f9",
      "n/Users/me/.ntpo/userdata/statev2.sqlite",
    ].join("\n");
    expect([...databasesByPid(output)]).toEqual([
      [
        101,
        [
          {
            path: "/Users/me/.ntpo/desktop/userdata/statev2.sqlite",
            inode: "39914287",
            deleted: false,
          },
        ],
      ],
      [303, [{ path: "/Users/me/.ntpo/userdata/statev2.sqlite", inode: null, deleted: false }]],
    ]);
  });

  it.live(
    "respects the preview desktop home's bindings while it exists, and skips it once gone",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const home = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-homes-" }),
        );
        const previewHome = path.join(home, ".ntpo", "desktop-nightly");
        const preview = path.join(previewHome, "userdata", "statev2.sqlite");
        yield* fs.makeDirectory(path.dirname(preview), { recursive: true });
        // The preview copy's threads point at stable's worktrees by absolute path.
        const stableWorktree = path.join(home, ".ntpo", "desktop", "worktrees", "ntpo", "feature");
        const db = new NodeSqlite.DatabaseSync(preview);
        db.exec(
          "CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, payload_json TEXT);" +
            "CREATE TABLE projection_projects (workspace_root TEXT, deleted_at TEXT);",
        );
        db.prepare("INSERT INTO orchestration_v2_projection_threads VALUES (?, ?)").run(
          "thread-preview",
          JSON.stringify({ worktreePath: stableWorktree }),
        );
        db.close();
        const own = path.join(home, ".ntpo", "desktop", "userdata", "statev2.sqlite");
        const check = Effect.gen(function* () {
          const servers = yield* LocalNtpoServers.LocalNtpoServers;
          const found = yield* servers.otherServers(own);
          expect(found.databases).toEqual([preview]);
          expect(found.worktreePaths).toEqual([stableWorktree]);

          yield* fs.remove(previewHome, { recursive: true });
          const gone = yield* servers.otherServers(own);
          expect(gone.databases).toEqual([]);
          expect(gone.worktreePaths).toEqual([]);
          expect(gone.unverified.some((reason) => reason.includes("desktop-nightly"))).toBe(false);
        });
        yield* check.pipe(
          Effect.provide(
            LocalNtpoServers.layer.pipe(
              Layer.provide(AuxiliarySqlite.layer),
              // This platform never lists processes, so only the known homes are read.
              Layer.provide(Layer.mock(ProcessRunner.ProcessRunner)({})),
            ),
          ),
          Effect.provideService(HostProcess.HomeDirectory, home),
          Effect.provideService(HostProcess.Platform, "win32"),
          Effect.provideService(HostProcess.Environment, {}),
        );
      }).pipe(Effect.provide(NodeServices.layer), Effect.scoped),
  );

  it.live("counts a database it cannot reach as unchecked, never as absent", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const home = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-homes-" }));
      const own = path.join(home, ".ntpo", "desktop", "userdata", "statev2.sqlite");
      // A known home whose folder lost its permissions while its server keeps the database open.
      const locked = path.join(home, ".ntpo", "userdata");
      const lockedDatabase = path.join(locked, "statev2.sqlite");
      yield* fs.makeDirectory(locked, { recursive: true });
      new NodeSqlite.DatabaseSync(lockedDatabase).close();
      // A database a running server holds open that this check cannot find on disk.
      const held = path.join(home, "custom", ".ntpo", "userdata", "statev2.sqlite");
      const output = (stdout: string): ProcessRunner.ProcessRunOutput => ({
        stdout,
        stderr: "",
        code: ChildProcessSpawner.ExitCode(0),
        timedOut: false,
        stdoutTruncated: false,
        stderrTruncated: false,
        stdoutInvalidUtf8: false,
        stderrInvalidUtf8: false,
      });
      const runner = Layer.mock(ProcessRunner.ProcessRunner)({
        run: (input) =>
          Effect.succeed(
            input.command === "ps"
              ? output("  4242     1   501 Sat Oct 25 10:00:00 2026 /usr/local/bin/ntpo serve\n")
              : output("p4242\nn" + held + "\n"),
          ),
      });
      yield* fs.chmod(locked, 0o000);
      const found = yield* Effect.gen(function* () {
        return yield* (yield* LocalNtpoServers.LocalNtpoServers).otherServers(own);
      }).pipe(
        Effect.provide(
          LocalNtpoServers.layer.pipe(Layer.provide(AuxiliarySqlite.layer), Layer.provide(runner)),
        ),
        Effect.provideService(HostProcess.HomeDirectory, home),
        Effect.provideService(HostProcess.Platform, "darwin"),
        Effect.provideService(HostProcess.UserId, 501),
        Effect.provideService(HostProcess.Environment, {}),
        Effect.ensuring(fs.chmod(locked, 0o755).pipe(Effect.orDie)),
      );
      expect(found.databases).toEqual([]);
      for (const database of [lockedDatabase, held])
        expect(
          found.unverified.some((reason) => reason.includes(database)),
          database,
        ).toBe(true);
    }).pipe(Effect.provide(NodeServices.layer), Effect.scoped),
  );

  it.live("never reads a different file for a database a server holds open after deletion", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const home = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-homes-" }));
      const own = path.join(home, ".ntpo", "desktop", "userdata", "statev2.sqlite");
      // A replacement at the path the server opened: it holds none of that server's bindings.
      const database = path.join(home, "custom", ".ntpo", "userdata", "statev2.sqlite");
      yield* fs.makeDirectory(path.dirname(database), { recursive: true });
      const replacement = new NodeSqlite.DatabaseSync(database);
      replacement.exec(
        "CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, payload_json TEXT);" +
          "CREATE TABLE projection_projects (workspace_root TEXT, deleted_at TEXT);",
      );
      replacement.close();
      const output = (stdout: string): ProcessRunner.ProcessRunOutput => ({
        stdout,
        stderr: "",
        code: ChildProcessSpawner.ExitCode(0),
        timedOut: false,
        stdoutTruncated: false,
        stderrTruncated: false,
        stdoutInvalidUtf8: false,
        stderrInvalidUtf8: false,
      });
      const runner = Layer.mock(ProcessRunner.ProcessRunner)({
        run: (input) =>
          Effect.succeed(
            input.command === "ps"
              ? output("  4242     1   501 Sat Oct 25 10:00:00 2026 node dist/bin.mjs\n")
              : output("p4242\nf7\ni1\nn" + database + "\n"),
          ),
      });
      const folder = yield* fs.stat(home);
      // Linux names a deleted file a process still holds as "<path> (deleted)".
      const linuxProc: FileSystem.FileSystem = {
        ...fs,
        readDirectory: (target, options) =>
          target === "/proc"
            ? Effect.succeed(["4242"])
            : target === "/proc/4242/fd"
              ? Effect.succeed(["7"])
              : fs.readDirectory(target, options),
        stat: (target) =>
          target === "/proc/4242"
            ? Effect.succeed({ ...folder, uid: Option.some(501) })
            : fs.stat(target),
        readLink: (target) =>
          target === "/proc/4242/fd/7"
            ? Effect.succeed(database + " (deleted)")
            : fs.readLink(target),
      };
      for (const platform of ["darwin", "linux"] as const) {
        const found = yield* Effect.gen(function* () {
          return yield* (yield* LocalNtpoServers.LocalNtpoServers).otherServers(own);
        }).pipe(
          Effect.provide(
            LocalNtpoServers.layer.pipe(
              Layer.provide(AuxiliarySqlite.layer),
              Layer.provide(runner),
            ),
          ),
          Effect.provideService(HostProcess.HomeDirectory, home),
          Effect.provideService(HostProcess.Platform, platform),
          Effect.provideService(HostProcess.UserId, 501),
          Effect.provideService(HostProcess.Environment, {}),
          Effect.provideService(FileSystem.FileSystem, platform === "linux" ? linuxProc : fs),
        );
        expect(found.databases, platform).toEqual([]);
        expect(
          found.unverified.some((reason) => reason.includes(database)),
          platform,
        ).toBe(true);
      }
    }).pipe(Effect.provide(NodeServices.layer), Effect.scoped),
  );

  it.live("counts a database a server holds open after it was renamed as unchecked", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const home = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-homes-" }));
      const own = path.join(home, ".ntpo", "desktop", "userdata", "statev2.sqlite");
      // A server started through a wrapper whose command line names no ntpo entry point. Its
      // database was renamed while it runs; its write-ahead log keeps the name it opened.
      const database = path.join(home, "custom", ".ntpo", "userdata", "statev2.sqlite");
      const renamed = database + ".bak";
      const wal = database + "-wal";
      const output = (stdout: string): ProcessRunner.ProcessRunOutput => ({
        stdout,
        stderr: "",
        code: ChildProcessSpawner.ExitCode(0),
        timedOut: false,
        stdoutTruncated: false,
        stderrTruncated: false,
        stdoutInvalidUtf8: false,
        stderrInvalidUtf8: false,
      });
      const runner = Layer.mock(ProcessRunner.ProcessRunner)({
        run: (input) =>
          Effect.succeed(
            input.command === "ps"
              ? output("  4242     1   501 Sat Oct 25 10:00:00 2026 node wrapper.js\n")
              : output("p4242\nf7\ni1\nn" + renamed + "\nf8\ni2\nn" + wal + "\n"),
          ),
      });
      const folder = yield* fs.stat(home);
      const linuxProc: FileSystem.FileSystem = {
        ...fs,
        readDirectory: (target, options) =>
          target === "/proc"
            ? Effect.succeed(["4242"])
            : target === "/proc/4242/fd"
              ? Effect.succeed(["7", "8"])
              : fs.readDirectory(target, options),
        stat: (target) =>
          target === "/proc/4242"
            ? Effect.succeed({ ...folder, uid: Option.some(501) })
            : fs.stat(target),
        readLink: (target) =>
          target === "/proc/4242/fd/7"
            ? Effect.succeed(renamed)
            : target === "/proc/4242/fd/8"
              ? Effect.succeed(wal)
              : fs.readLink(target),
      };
      for (const platform of ["darwin", "linux"] as const) {
        const found = yield* Effect.gen(function* () {
          return yield* (yield* LocalNtpoServers.LocalNtpoServers).otherServers(own);
        }).pipe(
          Effect.provide(
            LocalNtpoServers.layer.pipe(
              Layer.provide(AuxiliarySqlite.layer),
              Layer.provide(runner),
            ),
          ),
          Effect.provideService(HostProcess.HomeDirectory, home),
          Effect.provideService(HostProcess.Platform, platform),
          Effect.provideService(HostProcess.UserId, 501),
          Effect.provideService(HostProcess.Environment, {}),
          Effect.provideService(FileSystem.FileSystem, platform === "linux" ? linuxProc : fs),
        );
        expect(
          found.unverified.some((reason) => reason.includes(database)),
          platform,
        ).toBe(true);
      }
    }).pipe(Effect.provide(NodeServices.layer), Effect.scoped),
  );
});

it.live("never reads or reports a ntpo or t3 server's database", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const home = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-homes-" }));
    const own = path.join(home, ".ntpo", "desktop", "userdata", "statev2.sqlite");
    const foreign = [".ntpo", ".t3"].map((name) =>
      path.join(home, name, "userdata", "statev2.sqlite"),
    );
    for (const database of foreign) {
      yield* fs.makeDirectory(path.dirname(database), { recursive: true });
      new NodeSqlite.DatabaseSync(database).close();
    }
    const output = (stdout: string): ProcessRunner.ProcessRunOutput => ({
      stdout,
      stderr: "",
      code: ChildProcessSpawner.ExitCode(0),
      timedOut: false,
      stdoutTruncated: false,
      stderrTruncated: false,
      stdoutInvalidUtf8: false,
      stderrInvalidUtf8: false,
    });
    const runner = Layer.mock(ProcessRunner.ProcessRunner)({
      run: (input) =>
        Effect.succeed(
          input.command === "ps"
            ? output(
                "  4242     1   501 Sat Oct 25 10:00:00 2026 /usr/local/bin/ntpo serve\n" +
                  "  4343     1   501 Sat Oct 25 10:00:00 2026 /usr/local/bin/t3 serve\n",
              )
            : output(`p4242\nn${foreign[0]}\np4343\nn${foreign[1]}\n`),
        ),
    });
    using prepare = vi.spyOn(NodeSqlite.DatabaseSync.prototype, "prepare");
    const found = yield* Effect.gen(function* () {
      return yield* (yield* LocalNtpoServers.LocalNtpoServers).otherServers(own);
    }).pipe(
      Effect.provide(
        LocalNtpoServers.layer.pipe(Layer.provide(AuxiliarySqlite.layer), Layer.provide(runner)),
      ),
      Effect.provideService(HostProcess.HomeDirectory, home),
      Effect.provideService(HostProcess.Platform, "darwin"),
      Effect.provideService(HostProcess.UserId, 501),
      Effect.provideService(HostProcess.Environment, {}),
    );
    expect(found).toEqual({ databases: [], worktreePaths: [], projectRoots: [], unverified: [] });
    expect(prepare.mock.calls).toHaveLength(0);
  }).pipe(Effect.provide(NodeServices.layer), Effect.scoped),
);

it.effect("reads foreign server bindings without parent-thread native statements", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const home = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-aux-" }));
    const foreign = path.join(home, ".ntpo", "desktop-nightly", "userdata", "statev2.sqlite");
    const checkout = path.join(home, "checkouts", "kept");
    yield* fs.makeDirectory(path.dirname(foreign), { recursive: true });
    const seed = new NodeSqlite.DatabaseSync(foreign);
    try {
      seed.exec(
        "CREATE TABLE orchestration_v2_projection_threads (payload_json TEXT); CREATE TABLE projection_projects (workspace_root TEXT, deleted_at TEXT)",
      );
      seed
        .prepare("INSERT INTO orchestration_v2_projection_threads VALUES (?)")
        .run(JSON.stringify({ worktreePath: checkout }));
      seed.prepare("INSERT INTO projection_projects VALUES (?, NULL)").run(home);
    } finally {
      seed.close();
    }
    using prepare = vi.spyOn(NodeSqlite.DatabaseSync.prototype, "prepare");
    const found = yield* Effect.gen(function* () {
      return yield* (yield* LocalNtpoServers.LocalNtpoServers).otherServers(
        path.join(home, "own.sqlite"),
      );
    }).pipe(
      Effect.provide(
        LocalNtpoServers.layer.pipe(
          Layer.provide(AuxiliarySqlite.layer),
          Layer.provide(Layer.mock(ProcessRunner.ProcessRunner)({})),
        ),
      ),
      Effect.provideService(HostProcess.HomeDirectory, home),
      Effect.provideService(HostProcess.Platform, "win32"),
      Effect.provideService(HostProcess.Environment, {}),
    );
    expect(found.worktreePaths).toEqual([checkout]);
    expect(found.projectRoots).toEqual([home]);
    expect(found.unverified).toHaveLength(1);
    expect(prepare.mock.calls).toHaveLength(0);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
