// @effect-diagnostics nodeBuiltinImport:off -- the walk has to skip symlinks, so it needs directory entry types.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

import type { FileFinder, Result } from "@ff-labs/fff-node";

/** What a workspace index asks of fff. */
export type WorkspaceFinder = Pick<
  FileFinder,
  | "destroyAsync"
  | "directorySearchAsync"
  | "fileSearchAsync"
  | "getScanProgressAsync"
  | "grepAsync"
  | "mixedSearchAsync"
  | "scanFilesAsync"
  | "waitForIndexReady"
  | "watchAsync"
>;

type PlainEntry = { readonly type: "file" | "directory"; readonly path: string };

const RESCAN_AFTER_MS = 5_000;
const NO_SCORE = {
  total: 0,
  baseScore: 0,
  filenameBonus: 0,
  specialFilenameBonus: 0,
  frecencyBoost: 0,
  distancePenalty: 0,
  currentFilePenalty: 0,
  comboMatchBoost: 0,
  exactMatch: false,
  matchType: "plain",
};

function toItem(entry: PlainEntry) {
  return entry.type === "directory"
    ? {
        type: entry.type,
        item: {
          relativePath: `${entry.path}/`,
          dirName: NodePath.basename(entry.path),
          maxAccessFrecency: 0,
        },
      }
    : {
        type: entry.type,
        item: {
          relativePath: entry.path,
          fileName: NodePath.basename(entry.path),
          size: 0,
          modified: 0,
          accessFrecencyScore: 0,
          modificationFrecencyScore: 0,
          totalFrecencyScore: 0,
          gitStatus: "",
        },
      };
}

function isSubsequence(needle: string, text: string): boolean {
  let at = 0;
  for (const character of needle) {
    at = text.indexOf(character, at) + 1;
    if (at === 0) return false;
  }
  return true;
}

/** Lower is better; undefined does not match. */
function rankWord(word: string, path: string): number | undefined {
  if (/[*{]/u.test(word)) {
    const pattern = word.includes("/") ? word : `**/${word}`;
    return NodePath.matchesGlob(path, pattern) ? 0 : undefined;
  }
  const needle = word.toLowerCase();
  const text = path.toLowerCase();
  const name = NodePath.basename(text);
  if (name === needle) return 0;
  if (name.startsWith(needle)) return 1;
  if (name.includes(needle)) return 2;
  if (text.includes(needle)) return 3;
  return isSubsequence(needle, text) ? 4 : undefined;
}

function matchEntries(entries: ReadonlyArray<PlainEntry>, query: string): PlainEntry[] {
  const words = query.split(/\s+/u).filter(Boolean);
  if (words.length === 0) return [...entries];
  return entries
    .flatMap((entry) => {
      let rank = 0;
      for (const word of words) {
        const wordRank = rankWord(word, entry.path);
        if (wordRank === undefined) return [];
        rank += wordRank;
      }
      return [{ entry, rank }];
    })
    .toSorted(
      (left, right) =>
        left.rank - right.rank ||
        left.entry.path.length - right.entry.path.length ||
        left.entry.path.localeCompare(right.entry.path),
    )
    .map(({ entry }) => entry);
}

/**
 * Lists and searches file names without fff, for hosts whose glibc is too old to load it. It reads
 * the folder again when its list is older than a few seconds, because it has no watcher. Reporting
 * the content index as never warm keeps content search on Git.
 */
export function makePlainFinder(input: {
  readonly cwd: string;
  readonly maxEntries: number;
  readonly loadIgnoredPaths: () => Promise<ReadonlySet<string>>;
}): WorkspaceFinder {
  let entries: ReadonlyArray<PlainEntry> = [];
  let scannedAt = Number.NEGATIVE_INFINITY;
  let destroyed = false;
  let pending: Promise<void> | undefined;

  const walk = async () => {
    const ignored = await input.loadIgnoredPaths();
    const found: PlainEntry[] = [];
    // Breadth first, so reaching the limit drops the deepest entries.
    const folders = [""];
    for (const folder of folders) {
      if (destroyed) return;
      const children = await NodeFSP.readdir(NodePath.join(input.cwd, folder), {
        withFileTypes: true,
      }).catch((cause: unknown) => {
        if (folder === "") throw cause;
        return [];
      });
      for (const child of children) {
        const path = folder ? `${folder}/${child.name}` : child.name;
        if (child.name === ".git" || ignored.has(path)) continue;
        if (child.isDirectory()) folders.push(path);
        else if (!child.isFile()) continue;
        found.push({ type: child.isDirectory() ? "directory" : "file", path });
        if (found.length >= input.maxEntries) break;
      }
      if (found.length >= input.maxEntries) break;
    }
    entries = found;
    scannedAt = performance.now();
  };
  const scan = () =>
    (pending ??= walk().finally(() => {
      pending = undefined;
    }));

  const answer = async <A>(read: () => A): Promise<Result<A>> => {
    try {
      if (performance.now() - scannedAt > RESCAN_AFTER_MS) await scan();
      return { ok: true, value: read() };
    } catch (cause) {
      return { ok: false, error: `Could not read the workspace folder: ${String(cause)}` };
    }
  };
  const page = <I>(
    matches: ReadonlyArray<I>,
    options: { readonly pageIndex?: number; readonly pageSize?: number } | undefined,
  ) => {
    // Like fff, pageIndex is an offset into the results.
    const start = options?.pageIndex ?? 0;
    const items = matches.slice(start, start + (options?.pageSize ?? 100));
    return { items, scores: items.map(() => NO_SCORE), totalMatched: matches.length };
  };
  const totals = () => {
    const totalDirs = entries.filter((entry) => entry.type === "directory").length;
    return { totalDirs, totalFiles: entries.length - totalDirs };
  };
  const itemsOf = (query: string) => matchEntries(entries, query).map(toItem);

  return {
    destroyAsync: async () => {
      destroyed = true;
      await pending?.catch(() => undefined);
      entries = [];
    },
    waitForIndexReady: () => answer(() => true),
    getScanProgressAsync: async () => ({
      ok: true,
      value: {
        scannedFilesCount: entries.length,
        isScanning: false,
        isWatcherReady: false,
        isWarmupComplete: false,
      },
    }),
    scanFilesAsync: () => {
      scannedAt = Number.NEGATIVE_INFINITY;
      return answer(() => undefined);
    },
    mixedSearchAsync: (query, options) =>
      answer(() => ({ ...page(itemsOf(query), options), ...totals() })),
    fileSearchAsync: (query, options) =>
      answer(() => ({
        ...page(
          itemsOf(query).flatMap((match) => (match.type === "file" ? [match.item] : [])),
          options,
        ),
        totalFiles: totals().totalFiles,
      })),
    directorySearchAsync: (query, options) =>
      answer(() => ({
        ...page(
          itemsOf(query).flatMap((match) => (match.type === "directory" ? [match.item] : [])),
          options,
        ),
        totalDirs: totals().totalDirs,
      })),
    grepAsync: async () => ({
      ok: false,
      error: "This host can search file contents only inside a Git repository.",
    }),
    watchAsync: async () => ({ ok: false, error: "This host has no file watcher." }),
  };
}
