// @effect-diagnostics nodeBuiltinImport:off -- paths and temporary folders stay plain here.
import type { SkillSourceFile } from "@ntpo/contracts";
import * as NodeCrypto from "node:crypto";
import * as NodePath from "node:path";

import { SKILL_FOLDER } from "./GlobalSkills.ts";

export interface GitHubSkillSource {
  readonly kind: "github";
  readonly repository: string;
  /** Branch, tag or commit; `HEAD` is the default branch. */
  readonly ref: string;
  readonly path: string;
}
export type SkillSource = GitHubSkillSource | { readonly kind: "folder"; readonly path: string };

const OWNER = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
const REPOSITORY = /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/;
const REF = /^(?!-)(?!.*\.\.)[\w./+@-]{1,200}$/;
const EXECUTABLE =
  /\.(?:sh|bash|zsh|fish|py|pyw|js|mjs|cjs|ts|mts|cts|tsx|jsx|rb|pl|php|lua|ps1|bat|cmd|exe|com|dll|so|dylib|jar|wasm|command|applescript|scpt|vbs|app|msi)$/i;
const DOCUMENT = /\.(?:md|mdx|txt|rst|adoc|pdf)$/i;

/** A path inside a repository, or undefined when it could leave it or break a pattern line. */
export function repositoryPath(segments: ReadonlyArray<string>): string | undefined {
  const safe = segments.every(
    (segment) =>
      segment !== "" &&
      segment !== "." &&
      segment !== ".." &&
      segment.toLowerCase() !== ".git" &&
      !/[\u0000-\u001f\\]/.test(segment),
  );
  return safe ? segments.join("/") : undefined;
}

export function parseSkillSource(input: string, home: string): SkillSource | undefined {
  const text = input.trim();
  if (text === "~" || /^~[\\/]/.test(text))
    return { kind: "folder", path: NodePath.join(home, text.slice(1)) };
  if (NodePath.isAbsolute(text)) return { kind: "folder", path: NodePath.normalize(text) };

  const url = /^(?:https?:\/\/(?:www\.)?github\.com\/|github\.com\/|git@github\.com:)(.+)$/i.exec(
    text,
  );
  if (!url && !/^[^\s/:]+\/[^\s/:]+$/.test(text)) return undefined;
  let segments: string[];
  try {
    segments = (url?.[1] ?? text)
      .replace(/[?#].*$/, "")
      .replace(/\/+$/, "")
      .split("/")
      .map(decodeURIComponent);
  } catch {
    return undefined;
  }
  const [owner = "", rawName = "", view, ref, ...rest] = segments;
  const name = rawName.replace(/\.git$/i, "");
  if (!OWNER.test(owner) || !REPOSITORY.test(name)) return undefined;
  const repository = `${owner}/${name}`;
  if (view === undefined) return { kind: "github", repository, ref: "HEAD", path: "" };
  if ((view !== "tree" && view !== "blob") || ref === undefined || !REF.test(ref)) return undefined;
  const path = repositoryPath(view === "blob" ? rest.slice(0, -1) : rest);
  return path === undefined ? undefined : { kind: "github", repository, ref, path };
}

/**
 * A branch name can hold slashes, so `tree/a/b/c` may mean branch `a`, `a/b` or `a/b/c`. The
 * readings in the order to try them.
 */
export function refReadings(source: GitHubSkillSource): ReadonlyArray<GitHubSkillSource> {
  const segments = source.path === "" ? [] : source.path.split("/");
  return Array.from({ length: Math.min(segments.length, 3) + 1 }, (_, taken) => ({
    ...source,
    ref: [source.ref, ...segments.slice(0, taken)].join("/"),
    path: segments.slice(taken).join("/"),
  })).filter(({ ref }) => REF.test(ref));
}

/** Encodes a slash inside the branch name, so reading the address again needs no guess. */
export function gitHubUrl(source: GitHubSkillSource): string {
  const base = `https://github.com/${source.repository}`;
  if (source.ref === "HEAD" && source.path === "") return base;
  const tail = [source.ref, ...(source.path === "" ? [] : source.path.split("/"))];
  return `${base}/tree/${tail.map(encodeURIComponent).join("/")}`;
}

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 64)
    .replace(/-+$/, "");

/** The folder a skill installs into. Names without Latin letters get a stable stand-in. */
export function skillFolderName(...names: ReadonlyArray<string | undefined>): string {
  for (const name of names) {
    const folder = slug(name ?? "");
    if (SKILL_FOLDER.test(folder)) return folder;
  }
  const seed = names.find((name) => name) ?? "skill";
  return `skill-${NodeCrypto.createHash("sha256").update(seed).digest("hex").slice(0, 8)}`;
}

export function skillFileKind(path: string, executableBit: boolean): SkillSourceFile["kind"] {
  if (executableBit || EXECUTABLE.test(path)) return "executable";
  return DOCUMENT.test(path) ? "document" : "other";
}

const MAX_LISTED = 100;
const ORDER = { executable: 0, document: 1, other: 2 } as const;

/** Counts cover every file; the list is cut, with what can run listed first. */
export function describeSkillFiles(files: ReadonlyArray<SkillSourceFile>) {
  const counts = { document: 0, executable: 0, other: 0 };
  for (const file of files) counts[file.kind] += 1;
  return {
    counts,
    files: files
      .toSorted((a, b) => ORDER[a.kind] - ORDER[b.kind] || (a.path < b.path ? -1 : 1))
      .slice(0, MAX_LISTED),
  };
}
