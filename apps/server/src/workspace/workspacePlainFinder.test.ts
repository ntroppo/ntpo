import * as NodeServices from "@effect/platform-node/NodeServices";
import { FileFinder } from "@ff-labs/fff-node";
import { expect, it } from "@effect/vitest";
import * as HostProcess from "@ntpo/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { vi } from "vite-plus/test";

import * as VcsProcess from "../vcs/VcsProcess.ts";
import * as WorkspaceSearchIndex from "./WorkspaceSearchIndex.ts";

const testLayer = VcsProcess.layer.pipe(Layer.provideMerge(NodeServices.layer));

it.effect("lists and searches a repository on a host whose glibc cannot load fff", () =>
  Effect.scoped(
    Effect.gen(function* () {
      yield* Effect.acquireRelease(
        Effect.sync(() =>
          vi.spyOn(FileFinder, "ensureLoaded").mockImplementation(() => {
            throw new Error("libm.so.6: version `GLIBC_2.29' not found (required by libfff_c.so)");
          }),
        ),
        (spy) => Effect.sync(() => spy.mockRestore()),
      );
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-plain-finder-" });
      const write = (file: string, text: string) =>
        fs
          .makeDirectory(path.dirname(path.join(cwd, file)), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(path.join(cwd, file), text)));
      const vcsProcess = yield* VcsProcess.VcsProcess;
      yield* vcsProcess.run({ operation: "test.gitInit", command: "git", args: ["init"], cwd });
      yield* write(".gitignore", "build/\n");
      yield* write("build/model.py", "loss = 1\n");
      yield* write("src/model.py", "loss = 0.5\n");
      yield* write("src/train_model.py", "import model\n");
      yield* write("figures/loss.PNG", "");
      yield* fs.symlink(path.join(cwd, "src"), path.join(cwd, "linked"));

      const index = yield* WorkspaceSearchIndex.make(cwd);
      expect((yield* index.list()).entries.map((entry) => entry.path)).toEqual([
        ".gitignore",
        "figures",
        "figures/loss.PNG",
        "linked",
        "src",
        "src/model.py",
        "src/train_model.py",
      ]);
      expect((yield* index.search("model", 10, "file")).entries.map((entry) => entry.path)).toEqual(
        ["src/model.py", "src/train_model.py"],
      );
      expect((yield* index.search("*.py", 10)).entries).toHaveLength(2);
      expect((yield* index.search("", 10, undefined, true)).entries).toEqual([
        { path: "figures/loss.PNG", kind: "file" },
      ]);

      yield* write("src/evaluate.py", "");
      yield* index.refresh();
      expect((yield* index.search("evaluate", 10)).entries).toEqual([
        { path: "src/evaluate.py", kind: "file" },
      ]);

      const contents = yield* WorkspaceSearchIndex.make(cwd, "content");
      const found = yield* contents.searchContents({
        query: "loss",
        limit: 10,
        caseSensitive: false,
        wholeWord: false,
        useRegex: false,
      });
      expect(found.matches.map((match) => match.path)).toEqual(["src/model.py"]);
    }),
  ).pipe(Effect.provideService(HostProcess.Platform, "linux"), Effect.provide(testLayer)),
);
