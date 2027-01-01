import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { deleteClaudeSession } from "./claudeSessionDeletion.ts";

it.live(
  "deletes one Claude session from the given home, and succeeds when it is already gone",
  () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const home = yield* fileSystem.makeTempDirectoryScoped({ prefix: "ntpo-claude-delete-" });
      const project = path.join(home, "projects", "-work");
      const sessionId = "11111111-2222-4333-8444-555555555555";
      const other = "99999999-2222-4333-8444-555555555555";
      yield* fileSystem.makeDirectory(path.join(project, sessionId, "subagents"), {
        recursive: true,
      });
      for (const id of [sessionId, other])
        yield* fileSystem.writeFileString(path.join(project, `${id}.jsonl`), "{}\n");
      const environment = { ...process.env, CLAUDE_CONFIG_DIR: home };
      yield* deleteClaudeSession({ sessionId, environment });
      assert.deepEqual(yield* fileSystem.readDirectory(project), [`${other}.jsonl`]);
      yield* deleteClaudeSession({ sessionId, environment });
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
