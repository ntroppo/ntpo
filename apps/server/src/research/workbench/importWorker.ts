// @effect-diagnostics nodeBuiltinImport:off globalDate:off - Runs on a dedicated Node worker, outside the app runtime.
import { summarizeTable } from "../../../../../packages/research-workbench-core/src/tableBrief.ts";
import * as NodeFS from "node:fs";
import { checkedPath, nameKey } from "./localPath.ts";
import * as NodePath from "node:path";
import * as NodeCrypto from "node:crypto";
import {
  csvChunks,
  sampleStudy,
  statisticsStudy,
  statisticsPrefix,
} from "../../../../../packages/research-workbench-core/src/index.ts";
import type {
  FileMeta,
  Preview,
  DocumentData,
} from "../../../../../packages/research-workbench-core/src/model.ts";

export const sha = (value: string | Uint8Array) =>
  NodeCrypto.createHash("sha256").update(value).digest("hex");
export const hash = (obj: unknown) => sha(JSON.stringify(obj));
const mb = 1024 * 1024;
function safeFile(file: string) {
  const stat = checkedPath(file);
  if (!stat.isFile() || stat.size > 50 * mb) throw Error("INVALID_FILE");
  return stat;
}
export function regularRead(file: string) {
  const stat = safeFile(file);
  const fd = NodeFS.openSync(file, NodeFS.constants.O_RDONLY | (NodeFS.constants.O_NOFOLLOW ?? 0));
  try {
    const now = NodeFS.fstatSync(fd);
    if (!now.isFile() || now.ino !== stat.ino || now.dev !== stat.dev || now.size !== stat.size)
      throw Error("SOURCE_CHANGED");
    const raw = Buffer.alloc(stat.size);
    let pos = 0;
    while (pos < raw.length) {
      const n = NodeFS.readSync(fd, raw, pos, raw.length - pos, pos);
      if (!n) throw Error("SOURCE_CHANGED");
      pos += n;
    }
    if (NodeFS.fstatSync(fd).size !== stat.size) throw Error("SOURCE_CHANGED");
    return raw;
  } finally {
    NodeFS.closeSync(fd);
  }
}
function dimensions(raw: Buffer, mime: string) {
  if (
    mime === "image/png" &&
    raw.length >= 24 &&
    raw.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" &&
    raw.toString("ascii", 12, 16) === "IHDR"
  )
    return { width: raw.readUInt32BE(16), height: raw.readUInt32BE(20) };
  if (mime === "image/jpeg" && raw[0] === 255 && raw[1] === 216) {
    for (let i = 2; i + 9 < raw.length && raw[i] === 255;) {
      const marker = raw[i + 1];
      if (
        marker &&
        [192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker)
      )
        return { width: raw.readUInt16BE(i + 7), height: raw.readUInt16BE(i + 5) };
      const n = raw.readUInt16BE(i + 2);
      if (n < 2) break;
      i += 2 + n;
    }
  }
  throw Error("INVALID_IMAGE");
}
export function decode(raw: Buffer, encoding: string) {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(raw);
  } catch {
    throw Error("INVALID_ENCODING");
  }
}
export function blob(root: string, digest: string, create = false) {
  if (!/^[a-f0-9]{64}$/u.test(digest)) throw Error("INVALID_PATH");
  let dir = root;
  for (const part of ["blobs", "sha256", digest.slice(0, 2)]) {
    dir = NodePath.join(dir, part);
    if (create && !NodeFS.existsSync(dir)) NodeFS.mkdirSync(dir, { mode: 0o700 });
    if (NodeFS.lstatSync(dir).isSymbolicLink() || !NodeFS.statSync(dir).isDirectory())
      throw Error("INVALID_PATH");
  }
  return NodePath.join(dir, digest);
}
export function copyBytes(root: string, meta: FileMeta) {
  try {
    const bytes = regularRead(blob(root, meta.sha));
    if (sha(bytes) === meta.sha && bytes.length === meta.size) return bytes;
  } catch {}
  throw Error("EVIDENCE_CORRUPTED");
}
function* decoded(raw: Buffer, encoding: string) {
  const decoder = new TextDecoder(encoding, { fatal: true });
  try {
    for (let offset = 0; offset < raw.byteLength; offset += 65536)
      yield decoder.decode(raw.subarray(offset, offset + 65536), { stream: true });
    yield decoder.decode();
  } catch {
    throw Error("INVALID_ENCODING");
  }
}
export function tableBrief(root: string, f: FileMeta, hidden: number[], flagColumn: number) {
  if (f.kind !== "csv") throw Error("INVALID_FILE");
  return summarizeTable(csvChunks(decoded(copyBytes(root, f), f.encoding)), hidden, flagColumn);
}
export function document(root: string, f: FileMeta): DocumentData {
  const raw = copyBytes(root, f);
  if (f.kind === "image")
    return { url: "data:" + f.mime + ";base64," + raw.toString("base64"), text: "" };
  if (f.kind === "csv") return { text: "", rows: [...csvChunks(decoded(raw, f.encoding))] };
  return { text: decode(raw, f.encoding) };
}
type Item = { name: string; file?: string; data?: Buffer };
export class Imports {
  pending = new Map<string, { project: string; preview: Preview; items: Item[]; until: number }>();
  preview(project: string, paths: string[], input: Record<string, unknown>) {
    this.pending.clear();
    const sample = input.sample === true;
    const stats = sample && project.startsWith(statisticsPrefix);
    const example = (stats ? statisticsStudy : sampleStudy)(input.v2 ? 2 : 1);
    const items: Item[] = sample
      ? [
          { name: "report.md", data: Buffer.from(example.text) },
          { name: stats ? "regression.csv" : "timings.csv", data: Buffer.from(example.csv) },
        ]
      : paths.map((file) => ({ file, name: NodePath.basename(file) }));
    if (input.chatFiles !== undefined) {
      if (
        sample ||
        paths.length ||
        input.text !== undefined ||
        input.csv !== undefined ||
        input.manifest !== undefined ||
        !Array.isArray(input.chatFiles) ||
        !input.chatFiles.length ||
        input.chatFiles.length > 21
      )
        throw Error("INVALID_FILE");
      let bytes = 0;
      for (const [index, item] of input.chatFiles.entries()) {
        if (
          !item ||
          typeof item.name !== "string" ||
          item.name.length > 255 ||
          !(item.data instanceof ArrayBuffer) ||
          !(index === 0 ? /\.md$/iu : /\.(?:json|png|jpe?g|csv)$/iu).test(item.name)
        )
          throw Error("INVALID_FILE");
        bytes += item.data.byteLength;
        if (bytes > 50 * mb) throw Error("TOTAL_LIMIT");
        items.push({ name: item.name, data: Buffer.from(item.data) });
      }
    }
    if (!sample && typeof input.text === "string" && input.text.trim())
      items.unshift({ name: "report.md", data: Buffer.from(input.text) });
    if (input.csv !== undefined || input.manifest !== undefined) {
      if (
        sample ||
        paths.length ||
        !items.length ||
        typeof input.manifest !== "string" ||
        Buffer.byteLength(input.manifest) > mb
      )
        throw Error("INVALID_MANIFEST");
      if (input.csv !== undefined) {
        if (typeof input.csv !== "string" || Buffer.byteLength(input.csv) > 5 * mb)
          throw Error("INVALID_DATA");
        items.push({ name: "measurements.csv", data: Buffer.from(input.csv) });
      }
      items.push({ name: "manifest.json", data: Buffer.from(input.manifest) });
    }
    if (
      !items.length ||
      items.length > 21 ||
      new Set(items.map((x) => nameKey(x.name))).size !== items.length
    )
      throw Error("FILE_COUNT");
    let total = 0;
    let markdown = 0;
    const files = items.map(({ file, data, name }): FileMeta => {
      if (/[/\\\0]/u.test(name) || name === ".." || name === ".") throw Error("INVALID_PATH");
      const size = file ? safeFile(file).size : (data?.length ?? 0);
      total += size;
      if (total > 200 * mb) throw Error("TOTAL_LIMIT");
      const ext = NodePath.extname(name).slice(1).toLowerCase();
      const kind = ["md", "markdown", "txt"].includes(ext)
        ? "markdown"
        : ext === "csv"
          ? "csv"
          : ext === "json"
            ? "json"
            : ["jpeg", "jpg", "png"].includes(ext)
              ? "image"
              : null;
      if (!kind) throw Error("INVALID_FILE");
      if (kind === "markdown" && (size > 5 * mb || ++markdown > 1)) throw Error("BODY_LIMIT");
      const raw = file ? regularRead(file) : data;
      if (!raw || !raw.length) throw Error("EMPTY_FILE");
      const encoding =
        file && input.encoding === "cp949" && raw.subarray(0, 3).toString("hex") !== "efbbbf"
          ? "euc-kr"
          : "utf-8";
      const meta = {
        name,
        size,
        sha: sha(raw),
        kind,
        encoding,
        mime: kind === "image" ? (ext === "png" ? "image/png" : "image/jpeg") : "text/plain",
      } as FileMeta;
      if (kind === "image") {
        const dims = dimensions(raw, meta.mime);
        if (!dims.width || !dims.height || dims.width * dims.height > 25000000)
          throw Error("PIXEL_LIMIT");
        return { ...meta, ...dims };
      }
      const text = kind === "csv" ? "" : decode(raw, encoding);
      if (kind === "json") {
        try {
          JSON.parse(text);
        } catch {
          throw Error("INVALID_JSON");
        }
      }
      if (kind === "csv") {
        const rows: string[][] = [];
        for (const row of csvChunks(decoded(raw, encoding))) {
          if (row.length > 2048) throw Error("COLUMN_LIMIT");
          if (rows.length < 101) rows.push(row.map((cell) => cell.slice(0, 160)));
        }
        return { ...meta, columns: rows[0] ?? [], rows: rows.slice(1) };
      }
      return meta;
    });
    if (files.length - markdown > 20) throw Error("FILE_COUNT");
    const title = sample
      ? example.title
      : (files.find((x) => x.kind === "markdown")?.name ?? files[0]?.name ?? "자료")
          .replace(/\.[^.]+$/u, "")
          .slice(0, 80);
    const preview: Preview = {
      id: NodeCrypto.randomUUID(),
      title,
      files,
      sample,
      hash: hash(files.map((f) => [f.name, f.sha, f.encoding]).sort()),
    };
    this.pending.set(preview.id, { project, preview, items, until: Date.now() + 600000 });
    return preview;
  }
  checked(project: string, id: string) {
    const pending = this.pending.get(id);
    if (!pending || pending.project !== project || pending.until < Date.now())
      throw Error("HANDLE_EXPIRED");
    return pending;
  }
  commit(root: string, project: string, id: string, created: (sha: string, path: string) => void) {
    const { preview, items } = this.checked(project, id);
    for (const [i, meta] of preview.files.entries()) {
      const source = items[i];
      const raw = source?.file ? regularRead(source.file) : source?.data;
      if (!raw || sha(raw) !== meta.sha) throw Error("SOURCE_CHANGED");
      const target = blob(root, meta.sha, true);
      if (NodeFS.existsSync(target)) {
        copyBytes(root, meta);
        continue;
      }
      const tmp = NodePath.join(root, "stage-" + NodeCrypto.randomUUID());
      try {
        NodeFS.writeFileSync(tmp, raw, { flag: "wx", mode: 0o600, flush: true });
        if (sha(regularRead(tmp)) !== meta.sha) throw Error("EVIDENCE_CORRUPTED");
        NodeFS.renameSync(tmp, target);
        created(meta.sha, target);
      } finally {
        if (NodeFS.existsSync(tmp)) NodeFS.unlinkSync(tmp);
      }
    }
    return { ...preview, files: preview.files.map(({ rows: _rows, ...meta }) => meta) };
  }
}
