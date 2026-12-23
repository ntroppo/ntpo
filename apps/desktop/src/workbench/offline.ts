import type { Command } from "../../../../packages/research-workbench-core/src/model.ts";

interface ReviewWindow {
  isDestroyed(): boolean;
  isMinimized(): boolean;
  restore(): void;
  show(): void;
  focus(): void;
}

export function offlineWindows<T extends ReviewWindow>(
  create: () => { win: T; loaded: Promise<void>; disposed: Promise<void> },
) {
  let active: T | undefined;
  let opening: Promise<void> | undefined;
  let disposed = Promise.resolve();
  let stopped = false;
  const current = () => (!stopped && active && !active.isDestroyed() ? active : undefined);
  async function show() {
    const existing = current();
    if (existing) {
      if (existing.isMinimized()) existing.restore();
      existing.show();
      existing.focus();
      return;
    }
    // A closed window releases its handlers synchronously but its SQLite worker exits later.
    await disposed;
    if (stopped) return;
    const next = create();
    active = next.win;
    disposed = next.disposed;
    await next.loaded;
  }
  return {
    current,
    present() {
      opening ??= show().finally(() => {
        opening = undefined;
      });
      return opening;
    },
    stop() {
      stopped = true;
    },
  };
}

// Internal watch.list and watch.save requests originate in WatchService, never in the page.
export const exposedReviewMethods: ReadonlySet<string> = new Set([
  "checkpoints.answer",
  "checkpoints.save",
  "claims.create",
  "claims.decide",
  "claims.link",
  "claims.observeCell",
  "comparisons.check",
  "diagnostics.export",
  "document",
  "draft.copy",
  "evidence.resolve",
  "handoffs.copy",
  "handoffs.preview",
  "imports.cancel",
  "imports.choose",
  "imports.commit",
  "imports.preview",
  "loops.snapshot",
  "mode.chat",
  "packets.export",
  "packets.import",
  "packets.preview",
  "packets.resolve",
  "passages.remove",
  "passages.save",
  "pilot.export",
  "plans.draft",
  "plans.export",
  "plans.linkResult",
  "plans.save",
  "projects.ackDiff",
  "projects.delete",
  "projects.home",
  "projects.lastOpen",
  "projects.link",
  "projects.remember",
  "projects.resume",
  "projects.saveResume",
  "projects.stages",
  "projects.update",
  "questions.create",
  "questions.reply",
  "questions.resolve",
  "remote.fetch",
  "remote.hosts",
  "report.export",
  "report.view",
  "reports.preview",
  "reports.search",
  "search",
  "storage.backup",
  "storage.cleanup",
  "storage.pilot",
  "storage.restore",
  "storage.stats",
  "sync.choose",
  "sync.export",
  "sync.import",
  "sync.profile",
  "sync.resolve",
  "table.brief",
  "watch.bind",
  "watch.choose",
  "watch.dismiss",
  "watch.inspect",
  "watch.pause",
  "watch.scan",
  "watch.stage",
  "watch.unbind",
]);
// The offline window never reaches the network, and only it may remember a last-open project.
export function reviewMethodAllowed(method: string, offline: boolean) {
  if (method === "remote.hosts" || method === "remote.fetch") return !offline;
  if (method === "projects.lastOpen" || method === "projects.remember") return offline;
  return true;
}
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;
}
function id(value: unknown): value is string {
  return (
    typeof value === "string" && value.length > 0 && value.length <= 256 && !/[/\\\0]/u.test(value)
  );
}

// Native paths and destinations are capabilities held exclusively by the main process.
// The worker validates project membership, locator bounds and write preconditions.
export function validReviewCommand(value: unknown): value is Command {
  if (!record(value)) return false;
  const { method, projectId, requestId, expectedRevision, input } = value;
  if (
    typeof method !== "string" ||
    !exposedReviewMethods.has(method) ||
    !id(projectId) ||
    !id(requestId) ||
    typeof expectedRevision !== "number" ||
    !Number.isSafeInteger(expectedRevision) ||
    expectedRevision < 0 ||
    !record(input) ||
    ["paths", "destination", "access", "localWatch"].some((key) => key in input)
  )
    return false;
  if (input.handle !== undefined && !id(input.handle)) return false;
  switch (method) {
    case "imports.choose":
    case "storage.backup":
    case "storage.restore":
    case "sync.choose":
    case "projects.remember":
    case "projects.lastOpen":
      return Object.keys(input).length === 0;
    case "imports.preview":
      return (
        (input.text === undefined || typeof input.text === "string") &&
        (input.encoding === undefined || input.encoding === "utf-8" || input.encoding === "cp949")
      );
    case "imports.commit":
    case "sync.import":
    case "sync.export":
      return id(input.handle);
    case "draft.copy":
    case "report.export":
      return typeof input.text === "string";
    case "claims.observeCell":
      return (
        id(input.file) &&
        typeof input.record === "number" &&
        Number.isSafeInteger(input.record) &&
        input.record >= 2 &&
        typeof input.column === "number" &&
        Number.isSafeInteger(input.column) &&
        input.column >= 1
      );
    case "document":
    case "table.brief":
      return id(input.version) && id(input.file);
    case "evidence.resolve":
      return id(input.id);
    default:
      return true;
  }
}
