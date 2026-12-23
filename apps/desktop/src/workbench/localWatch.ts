// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalTimers:off - Local Electron folder handles and filesystem events.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeCrypto from "node:crypto";
import { guardErrors } from "@ntpo/shared/errorGuards";
import { checkedPath as safe } from "../../../server/src/research/workbench/localPath.ts";
import {
  evaluateWatchStability,
  isAllowedWatchFile,
  isIgnoredWatchFile,
  validWatchBookmark,
  watchFingerprint,
  watchSettleMs,
} from "../../../../packages/research-workbench-core/src/watch.ts";
import type {
  LocalWatchBookmark,
  WatchCandidate,
  WatchFileSummary,
} from "../../../../packages/research-workbench-core/src/model.ts";

const mb = 1024 * 1024;
export function watchError(error: unknown) {
  return error instanceof Error &&
    [
      "INVALID_PATH",
      "FILE_COUNT",
      "INVALID_FILE",
      "BODY_LIMIT",
      "TOTAL_LIMIT",
      "SOURCE_CHANGED",
      "HANDLE_EXPIRED",
      "WATCH_WRITING",
      "WATCH_LIMIT",
    ].includes(error.message)
    ? error.message
    : "INVALID_PATH";
}
export function scanLocalFolder(bookmark: LocalWatchBookmark) {
  const { dir, depth, marker, pattern } = bookmark;
  if (!validWatchBookmark(bookmark) || NodePath.resolve(dir) !== dir || !safe(dir).isDirectory())
    throw Error("INVALID_PATH");
  const files: WatchFileSummary[] = [];
  const paths: string[] = [];
  const directories = [dir];
  let totalBytes = 0;
  let markerMtimeMs: number | undefined;
  const warnings: string[] = [];
  let markdown = false;
  let visited = 0;
  const names = new Set<string>();
  for (const folder of directories) {
    const entries = NodeFS.opendirSync(folder);
    try {
      for (let entry = entries.readSync(); entry; entry = entries.readSync()) {
        if (++visited > 10000) throw Error("WATCH_LIMIT");
        const name = entry.name;
        const isMarker = folder === dir && name === marker;
        if (isIgnoredWatchFile(name, folder === dir ? marker : undefined)) continue;
        const path = NodePath.join(folder, name);
        const relative = NodePath.relative(dir, path);
        if (
          relative === ".." ||
          relative.startsWith(".." + NodePath.sep) ||
          NodePath.isAbsolute(relative) ||
          entry.isSymbolicLink()
        )
          throw Error("INVALID_PATH");
        if (isMarker) {
          const stat = safe(path);
          if (!stat.isFile()) throw Error("INVALID_PATH");
          markerMtimeMs = stat.mtimeMs;
          continue;
        }
        if (entry.isDirectory()) {
          if (depth === 1 && folder === dir) {
            if (!safe(path).isDirectory()) throw Error("INVALID_PATH");
            if (directories.length > 256) throw Error("WATCH_LIMIT");
            directories.push(path);
          }
          continue;
        }
        if (!isAllowedWatchFile(name) || !name.startsWith(pattern.slice(0, -1))) continue;
        const stat = safe(path);
        if (!stat.isFile()) throw Error("INVALID_FILE");
        if (files.length >= 20 || names.has(name.toLowerCase())) throw Error("FILE_COUNT");
        names.add(name.toLowerCase());
        if (/\.(md|markdown|txt)$/iu.test(name)) {
          if (markdown || stat.size > 5 * mb) throw Error("BODY_LIMIT");
          markdown = true;
        }
        if (stat.size > 50 * mb) throw Error("INVALID_FILE");
        totalBytes += stat.size;
        if (totalBytes > 200 * mb) throw Error("TOTAL_LIMIT");
        if (!stat.size && !warnings.includes("EMPTY_FILE")) warnings.push("EMPTY_FILE");
        files.push({
          name: relative.split(NodePath.sep).join("/"),
          size: stat.size,
          mtimeMs: stat.mtimeMs,
        });
        paths.push(path);
      }
    } finally {
      entries.closeSync();
    }
  }
  if (
    marker &&
    (markerMtimeMs === undefined || files.some((f) => f.mtimeMs > (markerMtimeMs ?? 0)))
  )
    warnings.push("WATCH_WRITING");
  const fingerprint = NodeCrypto.createHash("sha256").update(watchFingerprint(files)).digest("hex");
  return {
    files,
    paths,
    totalBytes,
    markerFound: markerMtimeMs !== undefined,
    markerMtimeMs,
    warnings,
    directories,
    fingerprint,
  };
}

type Entry = {
  bookmark: LocalWatchBookmark;
  watchers: Map<string, NodeFS.FSWatcher>;
  timer?: ReturnType<typeof setTimeout>;
  previous?: { fingerprint: string; observedAt: number };
  candidate?: WatchCandidate;
};
function close(entry: Entry) {
  clearTimeout(entry.timer);
  for (const watcher of entry.watchers.values()) watcher.close();
  entry.watchers.clear();
  delete entry.previous;
}
export class LocalWatchManager {
  private readonly entries = new Map<string, Entry>();
  private readonly onChange: (candidate: WatchCandidate) => void;
  private readonly settleMs: number;
  private readonly debounceMs: number;
  constructor(
    onChange: (candidate: WatchCandidate) => void,
    settleMs = watchSettleMs,
    debounceMs = 1500,
  ) {
    this.onChange = onChange;
    this.settleMs = settleMs;
    this.debounceMs = debounceMs;
  }
  close() {
    for (const entry of this.entries.values()) close(entry);
    this.entries.clear();
  }
  ids() {
    return [...this.entries.keys()];
  }
  bookmark(id: string) {
    return this.entries.get(id)?.bookmark;
  }
  remove(id: string) {
    const entry = this.entries.get(id);
    if (!entry) return;
    close(entry);
    this.entries.delete(id);
    this.publish(id, entry, "idle");
  }
  set(id: string, bookmark: LocalWatchBookmark) {
    const old = this.entries.get(id);
    if (old && JSON.stringify(old.bookmark) === JSON.stringify(bookmark)) return this.scan(id);
    if (old) close(old);
    this.entries.set(id, { bookmark, watchers: new Map() });
    return this.scan(id);
  }
  private publish(
    projectId: string,
    entry: Entry,
    status: WatchCandidate["status"],
    scan?: ReturnType<typeof scanLocalFolder>,
    errorCode?: string,
  ) {
    const next: WatchCandidate = {
      projectId,
      dir: entry.bookmark.dir,
      status,
      checkedAt: Date.now(),
      files: scan?.files ?? [],
      fingerprint: scan?.fingerprint ?? "",
      totalBytes: scan?.totalBytes ?? 0,
      markerFound: scan?.markerFound ?? false,
      ...(errorCode ? { errorCode } : {}),
    };
    const last = entry.candidate;
    entry.candidate = next;
    if (
      last?.status !== status ||
      last.fingerprint !== next.fingerprint ||
      last.errorCode !== errorCode ||
      last.markerFound !== next.markerFound
    )
      this.onChange(next);
    return next;
  }
  private fail(id: string, entry: Entry, error: unknown) {
    close(entry);
    return this.publish(id, entry, "error", undefined, watchError(error));
  }
  private listen(id: string, entry: Entry, folders: string[]) {
    const active = new Set(folders);
    for (const [path, watcher] of entry.watchers) {
      if (!active.has(path)) {
        watcher.close();
        entry.watchers.delete(path);
      }
    }
    for (const folder of folders) {
      if (entry.watchers.has(folder)) continue;
      const watcher = guardErrors(
        NodeFS.watch(folder, { persistent: false }, (event) => {
          if (entry.watchers.get(folder) !== watcher) return;
          clearTimeout(entry.timer);
          // Renames can replace a directory with a new inode at the same path.
          if (event === "rename") {
            for (const child of entry.watchers.values()) child.close();
            entry.watchers.clear();
          }
          entry.timer = setTimeout(() => this.scan(id), this.debounceMs);
        }),
        (error) => {
          if (entry.watchers.get(folder) === watcher) this.fail(id, entry, error);
        },
      );
      entry.watchers.set(folder, watcher);
    }
  }
  scan(id: string, verify = false): WatchCandidate {
    const entry = this.entries.get(id);
    if (!entry) throw Error("INVALID_PATH");
    const { bookmark } = entry;
    clearTimeout(entry.timer);
    if (bookmark.paused) return this.publish(id, entry, "idle");
    try {
      const scan = scanLocalFolder(bookmark);
      this.listen(id, entry, scan.directories);
      const now = Date.now();
      const status = scan.warnings.includes("EMPTY_FILE")
        ? "writing"
        : evaluateWatchStability({
            ...scan,
            now,
            previous: entry.previous,
            settleMs: this.settleMs,
            markerRequired: !!bookmark.marker,
            dismissedFingerprint: bookmark.dismissedFingerprint,
          });
      if (entry.previous?.fingerprint !== scan.fingerprint)
        entry.previous = { fingerprint: scan.fingerprint, observedAt: now };
      if (!verify && status === "writing" && !bookmark.marker && !scan.warnings.length) {
        entry.timer = setTimeout(
          () => this.scan(id, true),
          Math.max(1, this.settleMs + 1 - (now - entry.previous.observedAt)),
        );
      }
      return this.publish(id, entry, status, scan);
    } catch (error) {
      return this.fail(id, entry, error);
    }
  }
  ready(id: string, fingerprint: unknown) {
    const candidate = this.scan(id);
    if (candidate.status !== "ready" || candidate.fingerprint !== fingerprint)
      throw Error(candidate.errorCode ?? "SOURCE_CHANGED");
    return candidate;
  }
}
