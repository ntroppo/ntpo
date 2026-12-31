// @effect-diagnostics nodeBuiltinImport:off -- paths and temporary folders stay plain here.
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Scope from "effect/Scope";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import type * as ProcessRunner from "../processRunner.ts";
import { STATUS_UPSTREAM_REFRESH_ENV } from "../vcs/statusRefreshEnvironment.ts";
import { refReadings, type GitHubSkillSource } from "./SkillSource.ts";

export type SkillSourceFailure =
  | "invalid-source"
  | "not-found"
  | "offline"
  | "git-missing"
  | "no-skills"
  | "too-large"
  | "changed"
  | "failed";

export class SkillSourceError extends Data.TaggedError("SkillSourceError")<{
  readonly reason: SkillSourceFailure;
  readonly cause?: unknown;
}> {}

const TREE_OUTPUT_BYTES = 32 * 1024 * 1024;
const ENV = {
  ...STATUS_UPSTREAM_REFRESH_ENV,
  GIT_LFS_SKIP_SMUDGE: "1",
  GIT_SSH_COMMAND: "ssh -oBatchMode=yes",
  LC_ALL: "C",
  GIT_DIR: undefined,
  GIT_WORK_TREE: undefined,
  GIT_INDEX_FILE: undefined,
  GIT_OBJECT_DIRECTORY: undefined,
  GIT_ALTERNATE_OBJECT_DIRECTORIES: undefined,
} satisfies NodeJS.ProcessEnv;

function fetchFailure(stderr: string): SkillSourceFailure {
  if (/could(?:n't| not) find remote ref|not our ref|unadvertised object/i.test(stderr))
    return "not-found";
  // GitHub asks for a sign-in instead of saying that a repository is missing or private.
  if (/repository .*not found|could not read Username|Authentication failed|404/i.test(stderr))
    return "not-found";
  if (/could not resolve|unable to access|timed out|connection (?:refused|reset)/i.test(stderr))
    return "offline";
  return "failed";
}

export interface RepositoryEntry {
  readonly mode: string;
  readonly type: string;
  readonly hash: string;
  readonly path: string;
}

function parseTree(output: string): RepositoryEntry[] {
  return output.split("\0").flatMap((line) => {
    const match = /^(\d+) (\w+) ([0-9a-f]+)\t([\s\S]+)$/.exec(line);
    if (!match) return [];
    const [, mode = "", type = "", hash = "", path = ""] = match;
    return [{ mode, type, hash, path }];
  });
}

const escapePattern = (path: string) => path.replace(/[\\*?[\] ]/g, "\\$&");

export interface SkillRepository {
  readonly directory: string;
  /** The source with the branch and folder the address turned out to mean. */
  readonly source: GitHubSkillSource;
  readonly revision: string;
  /** The hash of a folder's whole content, or undefined when the folder is not there. */
  readonly treeOf: (path: string) => Effect.Effect<string | undefined, SkillSourceError>;
  readonly entries: Effect.Effect<ReadonlyArray<RepositoryEntry>, SkillSourceError>;
  /** Downloads and writes only these files or folders, `/`-terminated for folders. */
  readonly checkout: (paths: ReadonlyArray<string>) => Effect.Effect<void, SkillSourceError>;
}

/**
 * Fetches one commit without file contents, then only the contents that are asked for. Nothing
 * from the repository runs: no hooks, no filters, no submodules, and links become plain files.
 */
export const openSkillRepository = Effect.fn("SkillRepository.open")(function* (
  runner: ProcessRunner.ProcessRunner["Service"],
  remote: (repository: string) => string,
  source: GitHubSkillSource,
  revision?: string,
): Effect.fn.Return<SkillRepository, SkillSourceError, Scope.Scope> {
  const directory = yield* Effect.acquireRelease(
    Effect.tryPromise({
      try: () => NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "ntpo-skill-")),
      catch: (cause) => new SkillSourceError({ reason: "failed", cause }),
    }),
    (path) =>
      Effect.promise(() => NodeFSP.rm(path, { recursive: true, force: true, maxRetries: 3 })).pipe(
        Effect.ignoreCause({ log: true }),
      ),
  );
  const run = (args: ReadonlyArray<string>, stdin?: string) =>
    runner
      .run({
        command: "git",
        args: [
          "-c",
          `core.hooksPath=${NodePath.join(directory, ".git", "no-hooks")}`,
          "-c",
          "core.symlinks=false",
          "-c",
          "core.autocrlf=false",
          "-c",
          "core.longpaths=true",
          "-c",
          "core.fsmonitor=false",
          "-c",
          "submodule.recurse=false",
          ...args,
        ],
        cwd: directory,
        env: ENV,
        timeout: "60 seconds",
        maxOutputBytes: TREE_OUTPUT_BYTES,
        ...(stdin === undefined ? {} : { stdin }),
      })
      .pipe(
        Effect.mapError(
          (cause) =>
            new SkillSourceError({
              reason:
                cause._tag === "ProcessSpawnError"
                  ? "git-missing"
                  : cause._tag === "ProcessTimeoutError"
                    ? "offline"
                    : cause._tag === "ProcessOutputLimitError"
                      ? "too-large"
                      : "failed",
              cause,
            }),
        ),
      );
  const git = Effect.fnUntraced(function* (args: ReadonlyArray<string>, stdin?: string) {
    const result = yield* run(args, stdin);
    if (result.code !== 0)
      return yield* new SkillSourceError({
        reason: fetchFailure(result.stderr),
        cause: result.stderr.slice(0, 2_000),
      });
    return result.stdout;
  });

  yield* git(["init", "-q", "--template="]);
  yield* git(["remote", "add", "origin", remote(source.repository)]);
  const fetch = (ref: string) =>
    git(["fetch", "-q", "--depth=1", "--no-tags", "--filter=blob:none", "origin", ref]);
  const treeOf = Effect.fnUntraced(function* (path: string) {
    const result = yield* run([
      "rev-parse",
      "--verify",
      "-q",
      path === "" ? "FETCH_HEAD^{tree}" : `FETCH_HEAD:${path}`,
    ]);
    return result.code === 0 ? result.stdout.trim() : undefined;
  });

  let opened = source;
  if (revision !== undefined) yield* fetch(revision);
  else {
    let missing: SkillSourceError | undefined;
    for (const reading of refReadings(source)) {
      const attempt = yield* fetch(reading.ref).pipe(
        Effect.as(undefined),
        Effect.catchTags({
          SkillSourceError: (error) =>
            error.reason === "not-found" ? Effect.succeed(error) : Effect.fail(error),
        }),
      );
      missing = attempt;
      if (attempt) continue;
      opened = reading;
      break;
    }
    if (missing) return yield* missing;
  }
  if ((yield* treeOf(opened.path)) === undefined)
    return yield* new SkillSourceError({ reason: "not-found" });

  return {
    directory,
    source: opened,
    revision: (yield* git(["rev-parse", "FETCH_HEAD"])).trim(),
    treeOf,
    entries: git(["ls-tree", "-r", "-t", "-z", "FETCH_HEAD"]).pipe(Effect.map(parseTree)),
    checkout: Effect.fnUntraced(function* (paths: ReadonlyArray<string>) {
      // Sparse checkout downloads the contents in one request; naming paths fetches one by one.
      const patterns = paths.map((path) => `/${path === "" ? "*" : escapePattern(path)}`);
      yield* git(["sparse-checkout", "set", "--no-cone", "--stdin"], `${patterns.join("\n")}\n`);
      yield* git(["checkout", "-q", "--detach", "FETCH_HEAD"]);
    }),
  };
});
