import { assert } from "@effect/vitest";
import type { SshWorkspaceError } from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Git from "../vcs/GitVcsDriver.ts";

export const rejected = Effect.fn("SshWorkspaceSync.test.rejected")(function* <A>(
  effect: Effect.Effect<A, SshWorkspaceError>,
  stage: SshWorkspaceError["stage"],
  code: SshWorkspaceError["code"],
) {
  const error = yield* Effect.flip(effect);
  assert.deepInclude(error, { stage, code });
});

export const withGitEnvironment = (git: Git.GitVcsDriver["Service"], env: NodeJS.ProcessEnv) =>
  Git.GitVcsDriver.of({
    ...git,
    execute: (input) => git.execute({ ...input, env: { ...input.env, ...env } }),
  });

export const configureGit = Effect.fn("SshWorkspaceSync.test.configureGit")(function* (
  cwd: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.writeFileString(
    path.join(cwd, ".git", "config"),
    "\n[core]\n\texcludesfile = /dev/null\n[user]\n\tname = Test\n\temail = test@test.invalid\n",
    { flag: "a" },
  );
});
