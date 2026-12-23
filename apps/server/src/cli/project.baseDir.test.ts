import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

const runProject = Effect.fn("project.baseDir.test.runProject")(function* (
  home: string,
  args: ReadonlyArray<string>,
) {
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const entrypoint = yield* path.fromFileUrl(new URL("../bin.ts", import.meta.url));
  const child = yield* spawner.spawn(
    ChildProcess.make(process.execPath, [entrypoint, "project", ...args], {
      env: {
        HOME: home,
        USERPROFILE: home,
        NTPO_HOME: path.join(home, "default-state"),
        PATH: process.env.PATH,
      },
    }),
  );
  return yield* Effect.all(
    {
      exitCode: child.exitCode.pipe(Effect.map(Number)),
      stdout: child.stdout.pipe(Stream.decodeText(), Stream.mkString),
      stderr: child.stderr.pipe(Stream.decodeText(), Stream.mkString),
    },
    { concurrency: "unbounded" },
  );
}, Effect.scoped);

describe("project data-directory selection", () => {
  it.live.each(["list", "read", "create", "update", "delete"])(
    "rejects --base-dir for registry project %s before looking up credentials",
    (verb) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-project-base-dir-" });
        const baseDir = path.join(home, "explicit-state");
        for (const flags of [["--base-dir", baseDir], ["--base-dir=" + baseDir]]) {
          for (const outputFlags of [[], ["--json"]]) {
            const result = yield* runProject(home, [verb, ...flags, ...outputFlags]);
            expect(result).toEqual({
              exitCode: 2,
              stdout: "",
              stderr: "Unknown flag --base-dir.\n",
            });
          }
        }
        expect(yield* fs.exists(baseDir)).toBe(false);
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live.each([false, true])(
    "adds, renames, and removes operator projects with explicit location %s",
    (explicit) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-project-operator-" });
        const workspace = path.join(home, "workspace");
        const baseDir = path.join(home, "explicit-state");
        const flags = explicit ? ["--base-dir", baseDir] : [];
        yield* fs.makeDirectory(workspace);

        const added = yield* runProject(home, ["add", workspace, ...flags]);
        expect(added.exitCode).toBe(0);
        expect(added.stdout).toMatch(/^Added project \S+ \(workspace\) at .+\.\n$/u);

        const renamed = yield* runProject(home, ["rename", workspace, "Renamed", ...flags]);
        expect(renamed.exitCode).toBe(0);
        expect(renamed.stdout).toMatch(/^Renamed project \S+ to Renamed\.\n$/u);

        const removed = yield* runProject(home, ["remove", workspace, ...flags]);
        expect(removed.exitCode).toBe(0);
        expect(removed.stdout).toMatch(/^Removed project \S+ \(Renamed\)\.\n$/u);
        expect(yield* fs.exists(baseDir)).toBe(explicit);
        expect(yield* fs.exists(path.join(home, "default-state"))).toBe(!explicit);
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});
