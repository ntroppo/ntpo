export const DETACHED_PTY_PROTOCOL_VERSION = 1;
export const DETACHED_MISSED_OUTPUT_MAX_BYTES = 512 * 1024;
export const DETACHED_PTY_MAX_FRAME_BYTES = 4 * 1024 * 1024;

export interface DetachedPtyExitEvent {
  readonly exitCode: number;
  readonly signal: number | null;
}

export interface DetachedHostRecord {
  readonly version: 1;
  readonly pid: number;
  readonly socketPath: string;
  readonly token: string;
  readonly bootId: string | null;
  readonly startedAt: string;
}

export interface DetachedSessionSummary {
  readonly sessionKey: string;
  readonly pid: number;
  readonly shell: string;
  readonly cwd: string;
  readonly cols: number;
  readonly rows: number;
  readonly alive: boolean;
  readonly exitEvent: DetachedPtyExitEvent | null;
}

export type DetachedPtyClientMessage =
  | { readonly type: "hello"; readonly token: string }
  | {
      readonly type: "spawn";
      readonly requestId: string;
      readonly sessionKey: string;
      readonly shell: string;
      readonly args: ReadonlyArray<string>;
      readonly cwd: string;
      readonly cols: number;
      readonly rows: number;
      readonly env: Readonly<Record<string, string>>;
    }
  | { readonly type: "attach"; readonly requestId: string; readonly sessionKey: string }
  | { readonly type: "detach"; readonly sessionKey: string }
  | { readonly type: "write"; readonly sessionKey: string; readonly data: string }
  | {
      readonly type: "resize";
      readonly sessionKey: string;
      readonly cols: number;
      readonly rows: number;
    }
  | { readonly type: "kill"; readonly sessionKey: string; readonly signal?: string | undefined }
  | { readonly type: "list"; readonly requestId: string }
  | { readonly type: "shutdown"; readonly requestId: string };

export interface DetachedAttachReplyPayload {
  readonly found: boolean;
  readonly pid?: number;
  readonly shell?: string;
  readonly cwd?: string;
  readonly cols?: number;
  readonly rows?: number;
  readonly missedOutput?: string;
  readonly exited?: DetachedPtyExitEvent | null;
}

export interface DetachedSpawnReplyPayload {
  readonly pid: number;
}

export type DetachedPtyHostMessage =
  | { readonly type: "ready"; readonly pid: number; readonly protocolVersion: number }
  | {
      readonly type: "reply";
      readonly requestId: string;
      readonly ok: true;
      readonly payload?: unknown;
    }
  | {
      readonly type: "reply";
      readonly requestId: string;
      readonly ok: false;
      readonly error: string;
    }
  | { readonly type: "data"; readonly sessionKey: string; readonly chunk: string }
  | {
      readonly type: "exit";
      readonly sessionKey: string;
      readonly exitCode: number;
      readonly signal: number | null;
    };

export function encodeFrame(message: DetachedPtyClientMessage | DetachedPtyHostMessage): string {
  return `${JSON.stringify(message)}\n`;
}

export function parseFrame(line: string): unknown {
  return JSON.parse(line);
}

/**
 * Drop the leading bytes of a UTF-8 buffer without splitting a multi-byte character.
 */
function sliceUtf8Tail(text: string, maxBytes: number): string {
  const bytes = Buffer.from(text, "utf8");
  if (bytes.length <= maxBytes) return text;
  let start = bytes.length - maxBytes;
  // Advance past UTF-8 continuation bytes (10xxxxxx).
  while (start < bytes.length) {
    const byte = bytes[start];
    if (byte === undefined || (byte & 0xc0) !== 0x80) break;
    start += 1;
  }
  return bytes.subarray(start).toString("utf8");
}

/**
 * Bounded UTF-8 ring buffer that retains output emitted while no server client is attached.
 */
export class DetachedOutputBuffer {
  private readonly maxBytes: number;
  private chunks: Array<{ text: string; bytes: number }> = [];
  private totalBytes = 0;

  constructor(maxBytes = DETACHED_MISSED_OUTPUT_MAX_BYTES) {
    this.maxBytes = Math.max(1, maxBytes);
  }

  append(chunk: string): void {
    if (chunk.length === 0) return;
    const byteLength = Buffer.byteLength(chunk, "utf8");
    if (byteLength >= this.maxBytes) {
      const trimmed = sliceUtf8Tail(chunk, this.maxBytes);
      const trimmedBytes = Buffer.byteLength(trimmed, "utf8");
      this.chunks = trimmedBytes > 0 ? [{ text: trimmed, bytes: trimmedBytes }] : [];
      this.totalBytes = trimmedBytes;
      return;
    }

    this.chunks.push({ text: chunk, bytes: byteLength });
    this.totalBytes += byteLength;

    let dropIndex = 0;
    while (this.totalBytes > this.maxBytes && dropIndex < this.chunks.length) {
      const head = this.chunks[dropIndex];
      if (!head) break;
      const excess = this.totalBytes - this.maxBytes;
      if (head.bytes <= excess) {
        this.totalBytes -= head.bytes;
        dropIndex += 1;
      } else {
        const keepBytes = head.bytes - excess;
        const trimmed = sliceUtf8Tail(head.text, keepBytes);
        const trimmedBytes = Buffer.byteLength(trimmed, "utf8");
        this.totalBytes -= head.bytes - trimmedBytes;
        this.chunks[dropIndex] = { text: trimmed, bytes: trimmedBytes };
        break;
      }
    }
    if (dropIndex > 0) {
      this.chunks = this.chunks.slice(dropIndex);
    }
  }

  sizeBytes(): number {
    return this.totalBytes;
  }

  drain(): string {
    if (this.chunks.length === 0) return "";
    const joined = this.chunks.map((entry) => entry.text).join("");
    this.chunks = [];
    this.totalBytes = 0;
    return joined;
  }
}

export function isValidDetachedHostRecord(value: unknown): value is DetachedHostRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    record.version === 1 &&
    typeof record.pid === "number" &&
    Number.isInteger(record.pid) &&
    record.pid > 0 &&
    typeof record.socketPath === "string" &&
    record.socketPath.length > 0 &&
    typeof record.token === "string" &&
    record.token.length >= 32 &&
    (record.bootId === null || typeof record.bootId === "string") &&
    typeof record.startedAt === "string"
  );
}
