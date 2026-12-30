// @effect-diagnostics nodeBuiltinImport:off -- renames, links and modes need lstat and the raw calls.
import {
  NTPO_SKILL_NAME_PREFIX,
  type GlobalSkillOrigin,
  type SkillSourceContents,
  type SkillSourceEntry,
  type SkillSourceFile,
} from "@ntpo/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import type * as ProcessRunner from "../processRunner.ts";
import { readSkillEntries, readSkillHead, SKILL_FOLDER } from "./GlobalSkills.ts";
import { parseSkillFrontmatter } from "./SkillFrontmatter.ts";
import {
  openSkillRepository,
  SkillSourceError,
  type RepositoryEntry,
  type SkillRepository,
} from "./SkillRepository.ts";
import {
  describeSkillFiles,
  gitHubUrl,
  parseSkillSource,
  repositoryPath,
  skillFileKind,
  skillFolderName,
  type GitHubSkillSource,
} from "./SkillSource.ts";

const ORIGIN_FILE = ".ntpo-source.json";
const MAX_SKILLS = 100;
const MAX_FILES = 1_000;
const MAX_BYTES = 100 * 1024 * 1024;

const InstalledOrigin = Schema.Struct({
  repository: Schema.String,
  ref: Schema.String,
  path: Schema.String,
  revision: Schema.String,
  /** Content hash of the skill folder, so a commit elsewhere in the repository is no update. */
  tree: Schema.String,
});
type InstalledOrigin = typeof InstalledOrigin.Type;
const InstalledOriginJson = Schema.fromJsonString(InstalledOrigin);
const decodeOrigin = Schema.decodeUnknownOption(InstalledOriginJson);
const encodeOrigin = Schema.encodeSync(InstalledOriginJson);

type Installed =
  | { readonly kind: "github"; readonly folder: string; readonly origin: InstalledOrigin }
  | { readonly kind: "folder"; readonly folder: string; readonly location: string };

// One server holds one skills folder, and every client session builds its own handlers.
const installs = Semaphore.makeUnsafe(1);
const fetches = Semaphore.makeUnsafe(3);

const attempt = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (cause) =>
      cause instanceof SkillSourceError ? cause : new SkillSourceError({ reason: "failed", cause }),
  });

const isMissing = (cause: unknown) => (cause as NodeJS.ErrnoException).code === "ENOENT";

async function lstatOrNull(path: string) {
  try {
    return await NodeFSP.lstat(path);
  } catch (cause) {
    if (isMissing(cause)) return null;
    throw cause;
  }
}

async function readInstalled(root: string): Promise<Installed[]> {
  const installed: Installed[] = [];
  for (const folder of await readSkillEntries(root)) {
    if (!SKILL_FOLDER.test(folder)) continue;
    const directory = NodePath.join(root, folder);
    if ((await lstatOrNull(directory))?.isSymbolicLink()) {
      const target = await NodeFSP.readlink(directory);
      installed.push({ kind: "folder", folder, location: NodePath.resolve(root, target) });
      continue;
    }
    const origin = decodeOrigin(
      await readSkillHead(NodePath.join(directory, ORIGIN_FILE), 16 * 1024).catch(() => ""),
    );
    installed.push(
      Option.isSome(origin)
        ? { kind: "github", folder, origin: origin.value }
        : { kind: "folder", folder, location: directory },
    );
  }
  return installed;
}

const readManifest = (file: string) =>
  attempt(() => readSkillHead(file, 16 * 1024)).pipe(
    Effect.map((text): { readonly name?: string; readonly description?: string } => {
      const parsed = parseSkillFrontmatter(text);
      return parsed.kind === "parsed" ? parsed : {};
    }),
  );

interface Candidate {
  readonly path: string;
  readonly tree: string;
  readonly files: ReadonlyArray<RepositoryEntry>;
}

function repositoryCandidates(
  entries: ReadonlyArray<RepositoryEntry>,
  rootTree: string,
  within: string,
): Candidate[] {
  const trees = new Map(entries.flatMap((e) => (e.type === "tree" ? [[e.path, e.hash]] : [])));
  const directories = entries
    .flatMap(({ type, mode, path }) =>
      type === "blob" && mode !== "120000" && /(?:^|\/)SKILL\.md$/.test(path)
        ? [path.slice(0, -"SKILL.md".length).replace(/\/$/, "")]
        : [],
    )
    .filter(
      (path) =>
        (within === "" || path === within || path.startsWith(`${within}/`)) &&
        (path === "" || repositoryPath(path.split("/")) !== undefined),
    )
    .toSorted((a, b) => a.length - b.length || (a < b ? -1 : 1));
  // Repositories often keep copies of one skill for each agent; identical folders are one skill.
  const seen = new Set<string>();
  const kept = directories.flatMap((path) => {
    const tree = path === "" ? rootTree : trees.get(path);
    if (tree === undefined || seen.has(tree)) return [];
    seen.add(tree);
    return [{ path, tree }];
  });
  return kept
    .toSorted((a, b) => (a.path < b.path ? -1 : 1))
    .slice(0, MAX_SKILLS + 1)
    .map(({ path, tree }) => ({
      path,
      tree,
      files: entries.filter(
        (entry) => entry.type !== "tree" && (path === "" || entry.path.startsWith(`${path}/`)),
      ),
    }));
}

interface OpenedSkill {
  readonly entry: SkillSourceEntry;
  readonly folder: string;
  readonly tree: string;
}

export function makeSkillInstaller(input: {
  readonly globalSkillsDir: string;
  readonly runner: ProcessRunner.ProcessRunner["Service"];
  readonly remote?: (repository: string) => string;
  readonly home?: string;
}) {
  const root = NodePath.resolve(input.globalSkillsDir);
  const remote = input.remote ?? ((repository) => `https://github.com/${repository}.git`);

  const openGitHub = Effect.fn("SkillInstaller.openGitHub")(function* (
    source: GitHubSkillSource,
    revision: string | undefined,
  ) {
    const repository = yield* openSkillRepository(input.runner, remote, source, revision);
    const candidates = repositoryCandidates(
      yield* repository.entries,
      (yield* repository.treeOf("")) ?? "",
      repository.source.path,
    );
    if (candidates.length === 0) return yield* new SkillSourceError({ reason: "no-skills" });
    const shown = candidates.slice(0, MAX_SKILLS);
    yield* repository.checkout(shown.map(({ path }) => (path ? `${path}/SKILL.md` : "SKILL.md")));

    const installed = yield* attempt(() => readInstalled(root));
    const taken = new Set(installed.map(({ folder }) => folder));
    const skills: OpenedSkill[] = [];
    for (const { path, tree, files } of shown) {
      const manifest = yield* readManifest(
        NodePath.join(repository.directory, ...path.split("/"), "SKILL.md"),
      );
      const own = installed.find(
        (skill) =>
          skill.kind === "github" &&
          skill.origin.repository.toLowerCase() === source.repository.toLowerCase() &&
          skill.origin.path === path,
      );
      const folder =
        own?.folder ??
        skillFolderName(
          path === "" ? source.repository.split("/")[1] : path.split("/").at(-1),
          manifest.name,
        );
      const isInstalled = own?.kind === "github" && own.origin.tree === tree;
      const blocked =
        files.length > MAX_FILES ||
        files.some(({ mode }) => mode === "120000" || mode === "160000");
      const status = isInstalled
        ? "installed"
        : own
          ? "update"
          : taken.has(folder)
            ? "taken"
            : "new";
      taken.add(folder);
      skills.push({
        folder,
        tree,
        entry: {
          path,
          name: `${NTPO_SKILL_NAME_PREFIX}${folder}`,
          displayName: manifest.name ?? folder,
          ...(manifest.description ? { description: manifest.description } : {}),
          status: blocked && !isInstalled ? "blocked" : status,
          ...describeSkillFiles(
            files.map((file) => {
              const relative = path === "" ? file.path : file.path.slice(path.length + 1);
              return { path: relative, kind: skillFileKind(relative, file.mode === "100755") };
            }),
          ),
          url: gitHubUrl({ ...source, ref: repository.revision, path }),
        },
      });
    }
    return { repository, skills, truncated: candidates.length > MAX_SKILLS };
  });

  const openFolder = Effect.fn("SkillInstaller.openFolder")(function* (path: string) {
    const info = yield* attempt(() => NodeFSP.stat(path)).pipe(
      Effect.mapError(() => new SkillSourceError({ reason: "not-found" })),
    );
    if (!info.isDirectory()) return yield* new SkillSourceError({ reason: "not-found" });
    const found = yield* attempt(() => findFolderSkills(path));
    if (found.length === 0) return yield* new SkillSourceError({ reason: "no-skills" });

    const installed = yield* attempt(() => readInstalled(root));
    const taken = new Set(installed.map(({ folder }) => folder));
    const skills: Array<OpenedSkill & { readonly directory: string }> = [];
    for (const relative of found.slice(0, MAX_SKILLS)) {
      const directory = NodePath.join(path, relative);
      const manifest = yield* readManifest(NodePath.join(directory, "SKILL.md"));
      const files = yield* attempt(() => listFiles(directory));
      const own = installed.find(
        (skill) => skill.kind === "folder" && skill.location === directory,
      );
      const folder = own?.folder ?? skillFolderName(NodePath.basename(directory), manifest.name);
      const status = own
        ? "installed"
        : files.length > MAX_FILES
          ? "blocked"
          : taken.has(folder)
            ? "taken"
            : "new";
      taken.add(folder);
      skills.push({
        folder,
        directory,
        tree: "",
        entry: {
          path: relative,
          name: `${NTPO_SKILL_NAME_PREFIX}${folder}`,
          displayName: manifest.name ?? folder,
          ...(manifest.description ? { description: manifest.description } : {}),
          status,
          ...describeSkillFiles(files),
        },
      });
    }
    return { skills, truncated: found.length > MAX_SKILLS };
  });

  const parse = (source: string) => {
    const parsed = parseSkillSource(source, input.home ?? NodeOS.homedir());
    return parsed
      ? Effect.succeed(parsed)
      : Effect.fail(new SkillSourceError({ reason: "invalid-source" }));
  };

  const inspect = Effect.fn("SkillInstaller.inspect")(
    function* (address: string) {
      const source = yield* parse(address);
      if (source.kind === "folder") {
        const { skills, truncated } = yield* openFolder(source.path);
        return {
          source: source.path,
          kind: "folder",
          skills: skills.map(({ entry }) => entry),
          truncated,
        } satisfies SkillSourceContents;
      }
      const { repository, skills, truncated } = yield* openGitHub(source, undefined);
      return {
        source: gitHubUrl(repository.source),
        kind: "github",
        revision: repository.revision,
        skills: skills.map(({ entry }) => entry),
        truncated,
      } satisfies SkillSourceContents;
    },
    Effect.scoped,
    fetches.withPermits(1),
  );

  const installFromGitHub = Effect.fn("SkillInstaller.installFromGitHub")(function* (
    source: GitHubSkillSource,
    revision: string,
    paths: ReadonlySet<string>,
  ) {
    const { repository, skills } = yield* openGitHub(source, revision);
    const chosen = yield* choose(skills, paths);
    yield* repository.checkout(chosen.map(({ entry }) => (entry.path ? `${entry.path}/` : "")));
    for (const skill of chosen) {
      const from = NodePath.join(repository.directory, ...skill.entry.path.split("/"));
      yield* attempt(() => replaceSkill(root, skill.folder, from, repository, skill));
    }
  });

  const install = Effect.fn("SkillInstaller.install")(
    function* (request: {
      readonly source: string;
      readonly revision?: string | undefined;
      readonly paths: ReadonlyArray<string>;
    }) {
      const source = yield* parse(request.source);
      const paths = new Set(request.paths);
      if (source.kind === "github") {
        if (request.revision === undefined || !/^[0-9a-f]{40,64}$/.test(request.revision))
          return yield* new SkillSourceError({ reason: "changed" });
        return yield* installFromGitHub(source, request.revision, paths);
      }
      const { skills } = yield* openFolder(source.path);
      yield* choose(skills, paths);
      for (const { entry, folder, directory } of skills)
        if (paths.has(entry.path)) yield* attempt(() => linkSkill(root, folder, directory));
    },
    Effect.scoped,
    installs.withPermits(1),
  );

  const origins = Effect.fn("SkillInstaller.origins")(function* (checkUpdates: boolean) {
    const installed = yield* attempt(() => readInstalled(root));
    const upstream = new Map<string, "available" | "unknown">();
    if (checkUpdates) {
      const sources = Map.groupBy(
        installed.filter((skill) => skill.kind === "github"),
        ({ origin }) => `${origin.repository}\n${origin.ref}`,
      );
      yield* Effect.forEach(
        sources.values(),
        (skills) => checkRepository(skills, upstream).pipe(fetches.withPermits(1)),
        { concurrency: 3, discard: true },
      );
    }
    return installed.map((skill): GlobalSkillOrigin => {
      const name = `${NTPO_SKILL_NAME_PREFIX}${skill.folder}`;
      if (skill.kind === "folder")
        return { name, kind: "folder", location: skill.location, update: "none" };
      const { repository, ref, path } = skill.origin;
      return {
        name,
        kind: "github",
        location: repository,
        source: gitHubUrl({ kind: "github", repository, ref, path }),
        update: upstream.get(skill.folder) ?? "none",
      };
    });
  });

  const checkRepository = Effect.fnUntraced(function* (
    skills: ReadonlyArray<Extract<Installed, { kind: "github" }>>,
    upstream: Map<string, "available" | "unknown">,
  ) {
    const first = skills[0]?.origin;
    if (!first) return;
    yield* openSkillRepository(input.runner, remote, {
      kind: "github",
      repository: first.repository,
      ref: first.ref,
      path: "",
    }).pipe(
      Effect.flatMap((repository) =>
        Effect.forEach(skills, ({ folder, origin }) =>
          repository.treeOf(origin.path).pipe(
            Effect.map((tree) => {
              if (tree === undefined) upstream.set(folder, "unknown");
              else if (tree !== origin.tree) upstream.set(folder, "available");
            }),
          ),
        ),
      ),
      Effect.scoped,
      Effect.catchTags({
        SkillSourceError: () =>
          Effect.sync(() => {
            for (const { folder } of skills) upstream.set(folder, "unknown");
          }),
      }),
    );
  });

  return { inspect, install, origins };
}

const choose = Effect.fnUntraced(function* <T extends OpenedSkill>(
  skills: ReadonlyArray<T>,
  paths: ReadonlySet<string>,
) {
  const chosen = skills.filter(({ entry }) => paths.has(entry.path));
  const ready = chosen.every(({ entry }) => entry.status === "new" || entry.status === "update");
  if (chosen.length === 0 || chosen.length !== paths.size || !ready)
    return yield* new SkillSourceError({ reason: "changed" });
  return chosen;
});

async function hasManifest(directory: string): Promise<boolean> {
  try {
    return (await NodeFSP.stat(NodePath.join(directory, "SKILL.md"))).isFile();
  } catch {
    return false;
  }
}

/** The folder itself, or the skills one level down, or those in its `skills` folder. */
async function findFolderSkills(directory: string): Promise<string[]> {
  if (await hasManifest(directory)) return [""];
  for (const parent of ["", "skills"]) {
    const found: string[] = [];
    for (const name of await readSkillEntries(NodePath.join(directory, parent)))
      if (await hasManifest(NodePath.join(directory, parent, name)))
        found.push(NodePath.join(parent, name));
    if (found.length > 0) return found.toSorted();
  }
  return [];
}

async function listFiles(directory: string): Promise<SkillSourceFile[]> {
  const files: SkillSourceFile[] = [];
  const pending = [""];
  for (let current = pending.pop(); current !== undefined; current = pending.pop()) {
    for (const entry of await NodeFSP.readdir(NodePath.join(directory, current), {
      withFileTypes: true,
    })) {
      if (entry.name === ".git") continue;
      const path = NodePath.join(current, entry.name);
      if (entry.isDirectory()) pending.push(path);
      else if (entry.isFile()) {
        const { mode } = await NodeFSP.stat(NodePath.join(directory, path));
        files.push({ path, kind: skillFileKind(path, (mode & 0o111) !== 0) });
      }
      if (files.length > MAX_FILES) return files;
    }
  }
  return files;
}

async function totalBytes(directory: string): Promise<number> {
  let bytes = 0;
  for (const entry of await NodeFSP.readdir(directory, { withFileTypes: true, recursive: true }))
    if (entry.isFile())
      bytes += (await NodeFSP.stat(NodePath.join(entry.parentPath, entry.name))).size;
  return bytes;
}

async function linkSkill(root: string, folder: string, directory: string): Promise<void> {
  await NodeFSP.mkdir(root, { recursive: true });
  // Windows needs no special right for a junction; other systems ignore the type.
  await NodeFSP.symlink(directory, NodePath.join(root, folder), "junction");
}

/** Copies beside the target first, so a failed copy leaves the installed version in place. */
async function replaceSkill(
  root: string,
  folder: string,
  from: string,
  repository: SkillRepository,
  skill: OpenedSkill,
): Promise<void> {
  await NodeFSP.mkdir(root, { recursive: true });
  const work = await NodeFSP.mkdtemp(NodePath.join(root, ".install-"));
  const [staged, previous] = [NodePath.join(work, "new"), NodePath.join(work, "old")];
  const target = NodePath.join(root, folder);
  try {
    await NodeFSP.cp(from, staged, {
      recursive: true,
      filter: (path) => NodePath.relative(from, path).split(NodePath.sep)[0] !== ".git",
    });
    if ((await totalBytes(staged)) > MAX_BYTES) throw new SkillSourceError({ reason: "too-large" });
    const origin: InstalledOrigin = {
      repository: repository.source.repository,
      ref: repository.source.ref,
      path: skill.entry.path,
      revision: repository.revision,
      tree: skill.tree,
    };
    await NodeFSP.writeFile(NodePath.join(staged, ORIGIN_FILE), `${encodeOrigin(origin)}\n`);
    const replaces = (await lstatOrNull(target)) !== null;
    if (replaces) await NodeFSP.rename(target, previous);
    try {
      await NodeFSP.rename(staged, target);
    } catch (cause) {
      if (replaces) await NodeFSP.rename(previous, target);
      throw cause;
    }
  } finally {
    await NodeFSP.rm(work, { recursive: true, force: true, maxRetries: 3 });
  }
}
