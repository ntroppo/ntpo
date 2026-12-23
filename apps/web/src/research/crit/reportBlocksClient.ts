import type { ReportBlock } from "@ntpo/shared/researchReportBlocks";
import { sourceLines } from "@ntpo/shared/researchMarkdownLines";

type BlocksReply =
  | { readonly id: number; readonly ok: true; readonly blocks: ReportBlock[] }
  | { readonly id: number; readonly ok: false; readonly message: string };

export type BlocksResult =
  | { readonly ok: true; readonly blocks: ReadonlyArray<ReportBlock> }
  | { readonly ok: false; readonly message: string };

const CACHE_LIMIT = 8;
const cache = new Map<string, Promise<BlocksResult>>();
const pending = new Map<number, (reply: BlocksReply) => void>();
let worker: Worker | null = null;
let nextId = 0;

function failAll(message: string) {
  for (const [id, resolve] of pending) resolve({ id, ok: false, message });
  pending.clear();
  worker?.terminate();
  worker = null;
}

function blocksWorker(): Worker | null {
  if (worker !== null) return worker;
  if (typeof Worker === "undefined") return null;
  try {
    worker = new Worker(new URL("./reportBlocks.worker.ts", import.meta.url), { type: "module" });
  } catch {
    return null;
  }
  worker.addEventListener("message", (event: MessageEvent<BlocksReply>) => {
    const resolve = pending.get(event.data.id);
    pending.delete(event.data.id);
    resolve?.(event.data);
  });
  worker.addEventListener("error", (event) => failAll(event.message || "worker error"));
  worker.addEventListener("messageerror", () => failAll("worker message error"));
  return worker;
}

export function lineOnlyBlocks(markdown: string): ReadonlyArray<ReportBlock> {
  return sourceLines(markdown).map((line, index) => ({
    index,
    type: markdown.slice(line.start, line.end).trim() === "" ? "gap" : "other",
    lineStart: index + 1,
    lineEnd: index + 1,
    start: line.start,
    end: line.end,
    empty: markdown.slice(line.start, line.end).trim() === "",
    fallback: true,
  }));
}

async function computeOffThread(markdown: string): Promise<BlocksResult> {
  const target = blocksWorker();
  if (target === null) return { ok: true, blocks: lineOnlyBlocks(markdown) };
  nextId += 1;
  const id = nextId;
  const reply = await new Promise<BlocksReply>((resolve) => {
    pending.set(id, resolve);
    target.postMessage({ id, markdown }, { transfer: [] });
  });
  return reply.ok ? { ok: true, blocks: reply.blocks } : { ok: false, message: reply.message };
}

export function computeReportBlocks(sha256: string, markdown: string): Promise<BlocksResult> {
  const cached = cache.get(sha256);
  if (cached !== undefined) return cached;
  const result = computeOffThread(markdown).then((value) =>
    value.ok ? value : { ok: true as const, blocks: lineOnlyBlocks(markdown) },
  );
  cache.set(sha256, result);
  if (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return result;
}
