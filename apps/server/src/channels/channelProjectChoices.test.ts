import { assert, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ServerSettings from "../serverSettings.ts";
import { makeChannelProjectChoices } from "./channelProjectChoices.ts";

const layer = Layer.mergeAll(
  ServerConfig.layerTest(process.cwd(), { prefix: "ntpo-project-choices-" }),
  ServerSettings.layerTest(),
  Layer.mock(ThreadManagement.ThreadManagementService)({
    listProjectThreads: () => Effect.succeed([]),
  }),
).pipe(Layer.provideMerge(NodeServices.layer));

it.effect(
  "offers projects a person means and leaves out folders of projects and NTPO worktrees",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const config = yield* ServerConfig.ServerConfig;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "ntpo-project-choices-tree-" });
      const dir = (...parts: Array<string>) =>
        fs
          .makeDirectory(path.join(root, ...parts), { recursive: true })
          .pipe(Effect.as(path.join(root, ...parts)));
      // The issue's list: a home folder, an org folder, repositories, and a ntpo worktree.
      const home = yield* dir("jun");
      const org = yield* dir("jun", "developer", "ntroppo");
      const ntpo = yield* dir("jun", "developer", "ntroppo", "ntpo");
      yield* dir("jun", "developer", "ntroppo", "ntpo", ".git");
      const nested = yield* dir("jun", "developer", "ntroppo", "ntpo", "apps", "site");
      const widget = yield* dir("jun", "developer", "widget");
      const worktree = path.join(config.worktreesDir, "ntpo", "fix-bundle-c-ssh-runtime");
      yield* fs.makeDirectory(worktree, { recursive: true });
      const project = (id: string, workspaceRoot: string) => ({ id, title: id, workspaceRoot });
      const choices = yield* makeChannelProjectChoices;
      const asked = yield* choices.question(
        [
          project("jun", home),
          project("ntroppo", org),
          project("ntroppo/ntpo", ntpo),
          project("site", nested),
          project("widget", widget),
          project("fix-bundle-c-ssh-runtime", worktree),
        ],
        true,
      );
      // A repository holding a nested project stays; plain folders holding projects do not.
      assert.deepStrictEqual(asked.choices, [
        "ntroppo/ntpo",
        "site",
        "widget",
        "This machine (no project)",
      ]);
      assert.notInclude(asked.text, "fix-bundle-c-ssh-runtime");
    }).pipe(Effect.scoped, Effect.provide(layer)),
);

it.effect("falls back to every project when none would be left", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const config = yield* ServerConfig.ServerConfig;
    const worktree = path.join(config.worktreesDir, "ntpo", "only-worktree");
    yield* fs.makeDirectory(worktree, { recursive: true });
    const choices = yield* makeChannelProjectChoices;
    const asked = yield* choices.question(
      [{ id: "only-worktree", title: "only-worktree", workspaceRoot: worktree }],
      false,
    );
    assert.deepStrictEqual(asked.choices, ["only-worktree"]);
  }).pipe(Effect.provide(layer)),
);
