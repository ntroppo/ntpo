// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalTimers:off - Native Electron and child process lifecycle timers. Bounded SFTP v3 reader in the Electron main process.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeOS from "node:os";
import { guardChild } from "@ntpo/shared/errorGuards";
import { validAlias } from "./tmux.ts";
const mb = 1024 * 1024;
export type RemoteSource = { alias: string; dir: string; pattern: string };
function requireValid(ok: unknown, code = "SFTP_FAILED"): asserts ok {
  if (!ok) throw Error(code);
}
export function source(input: Record<string, unknown>): RemoteSource {
  const { alias, dir, pattern } = input;
  requireValid(
    typeof alias === "string" &&
      validAlias(alias) &&
      typeof dir === "string" &&
      dir.length <= 1024 &&
      dir.startsWith("/") &&
      !/[\\\p{Cc}\p{Cf}]/u.test(dir) &&
      dir
        .slice(1)
        .split("/")
        .every((v) => v && v !== "." && v !== "..") &&
      typeof pattern === "string" &&
      /^[\p{L}0-9_-]{0,48}\*$/u.test(pattern),
    "INVALID_PATH",
  );
  return { alias, dir, pattern };
}
export function sftpArgs(alias: string) {
  requireValid(validAlias(alias), "INVALID_PATH");
  return [
    "-T",
    "-s",
    ...[
      "BatchMode=yes",
      "IdentitiesOnly=yes",
      "ConnectTimeout=8",
      "StrictHostKeyChecking=yes",
      "UpdateHostKeys=no",
      "ClearAllForwardings=yes",
      "ForwardAgent=no",
      "ForwardX11=no",
      "ControlPath=none",
      "PermitLocalCommand=no",
      "RemoteCommand=none",
    ].flatMap((v) => ["-o", v]),
    "--",
    alias,
    "sftp",
  ];
}
function uint(n: number) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}
function str(s: string | Buffer) {
  const b = Buffer.from(s);
  return Buffer.concat([uint(b.length), b]);
}
class Fields {
  pos = 0;
  readonly data: Buffer;
  constructor(data: Buffer) {
    this.data = data;
  }
  number() {
    const n = this.data.readUInt32BE(this.pos);
    this.pos += 4;
    return n;
  }
  bytes() {
    const n = this.number(),
      start = this.pos;
    this.pos += n;
    requireValid(this.pos <= this.data.length);
    return this.data.subarray(start, this.pos);
  }
  attrs() {
    const flags = this.number();
    let size = -1,
      mode = 0,
      mtime = -1;
    if (flags & 1) size = this.number() * 4294967296 + this.number();
    if (flags & 2) this.pos += 8;
    if (flags & 4) mode = this.number() & 0xf000;
    if (flags & 8) {
      this.pos += 4;
      mtime = this.number();
    }
    if (flags & 0x80000000) {
      const n = this.number();
      requireValid(n <= 128);
      for (let i = 0; i < n; i++) {
        this.bytes();
        this.bytes();
      }
    }
    return { size, mode, mtime };
  }
}
type Info = ReturnType<Fields["attrs"]>;
export function checkLimits(name: string, n: number, total: number) {
  requireValid(
    Number.isSafeInteger(n) &&
      n >= 0 &&
      n <= (/\.md$/iu.test(name) ? 5 : 50) * mb &&
      total + n <= 200 * mb,
    "TOTAL_LIMIT",
  );
}
export async function fetchRemoteFiles(ssh: string, input: RemoteSource, signal: AbortSignal) {
  const { dir, alias, pattern } = source(input);
  const child = NodeChildProcess.spawn(ssh, sftpArgs(alias), { stdio: "pipe", windowsHide: true });
  let error = "",
    seq = 0;
  const stop = () => {
    if (child.exitCode === null) child.kill("SIGKILL");
  };
  guardChild(child, stop);
  child.stdin.on("error", stop);
  child.stderr.on("error", stop);
  child.stderr.on("data", (b: Buffer) => {
    error = (error + b.toString()).slice(-4096);
  });
  const timer = setTimeout(stop, 120000);
  signal.addEventListener("abort", stop, { once: true });
  const iterator = child.stdout[Symbol.asyncIterator]();
  let queue: Buffer = Buffer.alloc(0);
  async function receive(n: number) {
    requireValid(n <= mb);
    while (queue.length < n) {
      const next = await iterator.next();
      requireValid(!next.done);
      queue = Buffer.concat([queue, next.value as Buffer]);
    }
    const b = queue.subarray(0, n);
    queue = queue.subarray(n);
    return b;
  }
  async function request(op: number, reply: number, ...parts: Buffer[]) {
    signal.throwIfAborted();
    const payload = Buffer.concat([Buffer.from([op]), uint(op === 1 ? 3 : ++seq), ...parts]);
    child.stdin.write(str(payload));
    const response = await receive((await receive(4)).readUInt32BE());
    const data = new Fields(response.subarray(1));
    requireValid(data.number() === (op === 1 ? 3 : seq));
    if (response[0] === 101) {
      const status = data.number();
      if (op === 12 && status === 1) return null;
      requireValid(op === 4 && status === 0);
    } else requireValid(response[0] === reply);
    return data;
  }
  async function required(op: number, reply: number, ...parts: Buffer[]) {
    const result = await request(op, reply, ...parts);
    requireValid(result);
    return result;
  }
  const stat = async (path: string) => (await required(7, 105, str(path))).attrs();
  const close = async (handle: Buffer) => {
    await request(4, 101, str(handle));
  };
  let stage = "";
  try {
    await request(1, 2);
    let prefix = "";
    for (const part of dir.slice(1).split("/")) {
      prefix += "/" + part;
      requireValid((await stat(prefix)).mode === 0x4000, "INVALID_PATH");
    }
    const handle = (await required(11, 102, str(dir))).bytes();
    const list = new Map<string, Info>();
    let count = 0,
      total = 0,
      complete = false;
    for (;;) {
      const result = await request(12, 104, str(handle));
      if (!result) break;
      const n = result.number();
      count += n;
      requireValid(n > 0 && count <= 10000, "FILE_COUNT");
      for (let i = 0; i < n; i++) {
        const name = new TextDecoder("utf-8", { fatal: true }).decode(result.bytes());
        result.bytes();
        const info = result.attrs();
        if (info.mode === 0x8000 && (name === ".done" || name === "manifest.json")) complete = true;
        if (
          !/\.(md|csv|json|png|jpe?g)$/iu.test(name) ||
          (!name.startsWith(pattern.slice(0, -1)) && name !== "manifest.json")
        )
          continue;
        requireValid(
          info.mode === 0x8000 &&
            info.mtime >= 0 &&
            name.length <= 240 &&
            !/[\\/\p{Cc}\p{Cf}:*?"<>|]/u.test(name) &&
            !name.startsWith(".") &&
            !/^(?:con|prn|aux|nul|com\d|lpt\d)\./iu.test(name),
          "INVALID_PATH",
        );
        checkLimits(name, info.size, total);
        total += info.size;
        requireValid(!list.has(name) && list.size < 21, "FILE_COUNT");
        list.set(name, info);
      }
    }
    await close(handle);
    requireValid(list.size, "INVALID_FILE");
    if (!complete) await new Promise<void>((resolve) => setTimeout(resolve, 1000));
    const verify = (a: Info, b: Info) =>
      requireValid(a.size === b.size && a.mtime === b.mtime && a.mode === b.mode, "SOURCE_CHANGED");
    stage = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "ntpo-sftp-"));
    const paths: string[] = [];
    for (const [name, info] of list) {
      const path = dir + "/" + name;
      verify(info, await stat(path));
      const file = (await required(3, 102, str(path), uint(1), uint(0))).bytes();
      verify(info, (await required(8, 105, str(file))).attrs());
      const dest = NodePath.join(stage, name);
      const fd = NodeFS.openSync(dest, "wx", 0o600);
      try {
        let offset = 0;
        while (offset < info.size) {
          const n = Math.min(32768, info.size - offset);
          const part = (await required(5, 103, str(file), uint(0), uint(offset), uint(n))).bytes();
          requireValid(part.length > 0 && part.length <= n, "SOURCE_CHANGED");
          NodeFS.writeFileSync(fd, part);
          offset += part.length;
        }
      } finally {
        NodeFS.closeSync(fd);
      }
      await close(file);
      paths.push(dest);
    }
    for (const [name, info] of list) verify(info, await stat(dir + "/" + name));
    return { paths, stage };
  } catch (cause) {
    if (stage) NodeFS.rmSync(stage, { recursive: true, force: true });
    if (/host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED/iu.test(error))
      throw Error("HOST_KEY");
    throw cause;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
    child.stdin.end();
    stop();
  }
}
