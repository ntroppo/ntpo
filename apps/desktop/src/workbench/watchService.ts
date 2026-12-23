// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalTimers:off - Main-process dialog capabilities and one-shot verification.
import * as NodeCrypto from "node:crypto";
import * as NodePath from "node:path";
import * as NodeTimersPromises from "node:timers/promises";
import type {
  Command,
  LocalWatchBookmark,
  Project,
  Response,
  WatchCandidate,
} from "../../../../packages/research-workbench-core/src/model.ts";
import { watchSettleMs } from "../../../../packages/research-workbench-core/src/watch.ts";
import { LocalWatchManager, scanLocalFolder, watchError } from "./localWatch.ts";

type Stage = { paths: string[]; until: number; project: string; localWatch?: LocalWatchBookmark };
type Choice = {
  project: string;
  until: number;
  bookmark: LocalWatchBookmark;
  handle: string;
  fingerprint: string;
  observedAt: number;
};
type Execute = (
  command: Command,
  access?: { localWatch?: LocalWatchBookmark },
) => Promise<Response<unknown>>;
const failure = (code: string) => ({ ok: false as const, code, message: code, retryable: false });
const lifetime = 600000;
function options(dir: string, input: Command["input"]): LocalWatchBookmark {
  const { pattern = "*", depth = 0, marker } = input;
  if (
    typeof pattern !== "string" ||
    (depth !== 0 && depth !== 1) ||
    (marker !== undefined && typeof marker !== "string")
  )
    throw Error("INVALID_PATH");
  return { dir, pattern, depth, ...(marker ? { marker } : {}) };
}
export function validateStage(bookmark: LocalWatchBookmark) {
  const scan = scanLocalFolder(bookmark);
  if (scan.fingerprint !== bookmark.dismissedFingerprint || scan.warnings.length)
    throw Error("SOURCE_CHANGED");
  return scan;
}
export class WatchService {
  private readonly manager: LocalWatchManager;
  private choice: Choice | undefined;
  private generation = 0;
  private session = new AbortController();
  private readonly execute: Execute;
  private readonly choose: () => Promise<string | undefined>;
  private readonly handles: Map<string, Stage>;
  constructor(
    execute: Execute,
    choose: () => Promise<string | undefined>,
    handles: Map<string, Stage>,
    onChange: (c: WatchCandidate) => void,
  ) {
    this.execute = execute;
    this.choose = choose;
    this.handles = handles;
    this.manager = new LocalWatchManager(onChange);
  }
  discard() {
    this.session.abort();
    this.session = new AbortController();
    this.choice = undefined;
    for (const [id, item] of this.handles) if (item.localWatch) this.handles.delete(id);
  }
  close() {
    this.generation++;
    this.discard();
    this.manager.close();
  }
  async scan(command: Command, all = false) {
    const generation = this.generation;
    const result = await this.execute({ ...command, method: "watch.list" });
    if (!result.ok || generation !== this.generation) return failure("STORE_UNAVAILABLE");
    const projects = (result.data as Project[]).filter((p) => all || p.id === command.projectId);
    const candidates: WatchCandidate[] = [];
    for (const id of this.manager.ids()) {
      if ((all || id === command.projectId) && !projects.some((p) => p.id === id))
        this.manager.remove(id);
    }
    for (const project of projects)
      if (project.localWatch) candidates.push(this.manager.set(project.id, project.localWatch));
    return { ...result, data: candidates };
  }
  async call(command: Command) {
    const { method, input, projectId: id, expectedRevision: revision } = command;
    const ok = (data: unknown) => ({ ok: true as const, revision, data });
    const generation = this.generation;
    const { signal } = this.session;
    try {
      if (method === "watch.scan")
        return await this.scan(command, id === "*" || input.projectId === "*");
      const current = this.manager.bookmark(id);
      const selected = () => {
        const item = this.choice;
        if (
          !item ||
          item.handle !== input.handle ||
          item.project !== id ||
          item.until <= Date.now()
        )
          throw Error("HANDLE_EXPIRED");
        return item;
      };
      if (method === "watch.choose" || method === "watch.inspect") {
        const dir =
          method === "watch.choose"
            ? await this.choose()
            : input.handle
              ? selected().bookmark.dir
              : current?.dir;
        if (!dir || signal.aborted)
          return failure(method === "watch.choose" ? "CANCELLED" : "INVALID_PATH");
        const bookmark = options(dir, input);
        const { files, totalBytes, warnings, fingerprint } = scanLocalFolder(bookmark);
        const handle = NodeCrypto.randomUUID();
        this.choice = {
          project: id,
          bookmark,
          handle,
          fingerprint,
          until: Date.now() + lifetime,
          observedAt: Date.now(),
        };
        return ok({
          handle,
          dirName: NodePath.basename(dir) || dir,
          fileCount: files.length,
          totalBytes,
          names: files.map((f) => f.name),
          warnings,
        });
      }
      if (method === "watch.stage") {
        let localWatch: LocalWatchBookmark;
        if (input.handle) {
          const choice = selected();
          if (!choice.bookmark.marker) {
            const remaining = choice.observedAt + watchSettleMs - Date.now();
            if (remaining > 0)
              await NodeTimersPromises.setTimeout(remaining + 1, undefined, { signal });
            if (Date.now() - choice.observedAt < watchSettleMs) return failure("WATCH_WRITING");
          }
          if (selected() !== choice) return failure("HANDLE_EXPIRED");
          localWatch = { ...choice.bookmark, dismissedFingerprint: choice.fingerprint };
        } else {
          if (!current) return failure("INVALID_PATH");
          const candidate = this.manager.ready(id, input.fingerprint);
          localWatch = { ...current, dismissedFingerprint: candidate.fingerprint };
        }
        const { paths, files } = validateStage(localWatch);
        if (!paths.length) return failure("INVALID_FILE");
        const handle = NodeCrypto.randomUUID();
        for (const [key, item] of this.handles) if (item.localWatch) this.handles.delete(key);
        this.handles.set(handle, { paths, until: Date.now() + lifetime, project: id, localWatch });
        return ok({ handle, names: files.map((f) => f.name) });
      }
      let bookmark: LocalWatchBookmark | undefined;
      if (method === "watch.bind") {
        bookmark = selected().bookmark;
        scanLocalFolder(bookmark);
        if (current?.dir === bookmark.dir && current.dismissedFingerprint)
          bookmark = { ...bookmark, dismissedFingerprint: current.dismissedFingerprint };
      } else if (method === "watch.pause" && current && typeof input.paused === "boolean") {
        bookmark = { ...current, paused: input.paused };
      } else if (method === "watch.dismiss" && current) {
        const candidate = this.manager.ready(id, input.fingerprint);
        bookmark = { ...current, dismissedFingerprint: candidate.fingerprint };
      } else if (method !== "watch.unbind" || !current) return failure("INVALID_PATH");
      const saved = await this.execute(
        { ...command, method: bookmark ? "watch.save" : "watch.unbind" },
        bookmark ? { localWatch: bookmark } : {},
      );
      if (!saved.ok || generation !== this.generation) return saved;
      this.discard();
      if (!bookmark) {
        this.manager.remove(id);
        return { ...saved, data: null };
      }
      return { ...saved, data: this.manager.set(id, bookmark) };
    } catch (error) {
      return failure(signal.aborted ? "CANCELLED" : watchError(error));
    }
  }
}
