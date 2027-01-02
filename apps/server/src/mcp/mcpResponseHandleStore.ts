// @effect-diagnostics-next-line nodeBuiltinImport:off -- The synchronous response cap issues handles outside the Effect runtime.
import * as NodeCrypto from "node:crypto";
import type { McpInvocationScope } from "./McpInvocationContext.ts";

const TTL_MS = 10 * 60_000;
const MAX_ENTRIES = 64;
const MAX_BYTES = 16 * 1024 * 1024;

const ownerOf = ({ environmentId, thread, client }: McpInvocationScope) =>
  thread === undefined && client === undefined
    ? undefined
    : JSON.stringify([
        environmentId,
        thread?.threadId,
        thread?.providerInstanceId,
        thread?.providerSessionId,
        client?.sessionId,
      ]);

interface Entry {
  readonly owner: string;
  readonly expiresAt: number;
  readonly bytes: Buffer;
}

/** Map order is recency. Reading a handle never extends its original lifetime. */
export class McpResponseHandleStore {
  private readonly entries = new Map<string, Entry>();
  private totalBytes = 0;
  private readonly now: () => number;

  constructor(now = Date.now) {
    this.now = now;
  }

  private remove(handle: string, entry: Entry) {
    this.entries.delete(handle);
    this.totalBytes -= entry.bytes.length;
  }

  put(scope: McpInvocationScope, payload: string): string | undefined {
    const owner = ownerOf(scope);
    const size = Buffer.byteLength(payload);
    if (owner === undefined || size > MAX_BYTES) return undefined;
    const now = this.now();
    for (const [handle, entry] of this.entries) {
      if (entry.expiresAt <= now) this.remove(handle, entry);
    }
    for (const [handle, entry] of this.entries) {
      if (this.entries.size < MAX_ENTRIES && this.totalBytes + size <= MAX_BYTES) break;
      this.remove(handle, entry);
    }
    const handle = NodeCrypto.randomUUID();
    this.entries.set(handle, { owner, expiresAt: now + TTL_MS, bytes: Buffer.from(payload) });
    this.totalBytes += size;
    return handle;
  }

  get(scope: McpInvocationScope, handle: string): Buffer | undefined {
    const entry = this.entries.get(handle);
    if (entry === undefined) return undefined;
    if (entry.expiresAt <= this.now()) {
      this.remove(handle, entry);
      return undefined;
    }
    if (entry.owner !== ownerOf(scope)) return undefined;
    this.entries.delete(handle);
    this.entries.set(handle, entry);
    return entry.bytes;
  }
}

export const responseHandles = new McpResponseHandleStore();
