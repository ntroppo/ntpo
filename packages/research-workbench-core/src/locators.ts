export function* csvRows(text: string) {
  yield* csvChunks([text]);
}
export function* csvChunks(chunks: Iterable<string>) {
  let row: string[] = [],
    field = "",
    quoted = false,
    closed = false,
    cr = false;
  for (const chunk of chunks)
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk[i];
      if (cr) {
        cr = false;
        if (c === "\n") continue;
      }
      if (quoted) {
        if (c === '"') {
          quoted = false;
          closed = true;
        } else field += c;
      } else if (c === "," || c === "\r" || c === "\n") {
        row.push(field);
        field = "";
        closed = false;
        if (c !== ",") {
          yield row;
          row = [];
          cr = c === "\r";
        }
      } else if (c === '"' && closed) {
        field += '"';
        quoted = true;
        closed = false;
      } else if (c === '"' && !field) quoted = true;
      else if (closed || c === '"') throw Error("INVALID_CSV");
      else field += c;
    }
  if (quoted) throw Error("INVALID_CSV");
  if (field || closed || row.length) {
    row.push(field);
    yield row;
  }
}
export function pointer(root: unknown, path: string) {
  if (path === "") return root;
  if (!path.startsWith("/") || /~(?![01])/u.test(path)) throw Error("INVALID_POINTER");
  let item = root;
  for (const part of path.slice(1).split("/")) {
    const key = part.replaceAll("~1", "/").replaceAll("~0", "~");
    if (
      !item ||
      typeof item !== "object" ||
      !Object.hasOwn(item, key) ||
      (Array.isArray(item) && !/^(0|[1-9]\d*)$/u.test(key))
    )
      throw Error("INVALID_POINTER");
    item = (item as Record<string, unknown>)[key];
  }
  return item;
}
export function bytes(text: string) {
  return new TextEncoder().encode(text);
}
export function span(text: string, start: number, end: number) {
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end <= start ||
    end > text.length
  )
    throw Error("INVALID_SPAN");
  const prefix = text.slice(0, start);
  const byteStart = bytes(prefix).length;
  return {
    kind: "markdown_span" as const,
    line: prefix.split(/\r\n?|\n/u).length,
    byteStart,
    byteEnd: byteStart + bytes(text.slice(start, end)).length,
  };
}
export type Locator =
  | ReturnType<typeof span>
  | { kind: "csv_cell" | "csv_rows"; record: number; column: number; endRecord?: number }
  | { kind: "json_pointer"; path: string }
  | { kind: "image_region"; x: number; y: number; w: number; h: number };
export function resolve(text: string, l: Locator): string {
  if (l.kind === "markdown_span") {
    const raw = bytes(text);
    if (
      !Number.isInteger(l.byteStart) ||
      !Number.isInteger(l.byteEnd) ||
      l.byteStart < 0 ||
      l.byteEnd <= l.byteStart ||
      l.byteEnd > raw.length
    )
      throw Error("INVALID_SPAN");
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      raw.subarray(l.byteStart, l.byteEnd),
    );
  }
  if (l.kind === "json_pointer") return JSON.stringify(pointer(JSON.parse(text), l.path));
  if (l.kind === "image_region") {
    if (
      ![l.x, l.y, l.w, l.h].every(Number.isFinite) ||
      l.x < 0 ||
      l.y < 0 ||
      l.w <= 0 ||
      l.h <= 0 ||
      l.x + l.w > 1 ||
      l.y + l.h > 1
    )
      throw Error("INVALID_REGION");
    return JSON.stringify(l);
  }
  if (l.kind !== "csv_cell" && l.kind !== "csv_rows") throw Error("INVALID_LOCATOR");
  const end = l.kind === "csv_cell" ? l.record : (l.endRecord ?? l.record);
  if (![l.column, l.record, end].every((n) => Number.isInteger(n) && n >= 1) || end < l.record)
    throw Error("INVALID_CELL");
  let i = 0;
  const values = [];
  for (const row of csvRows(text)) {
    i++;
    if (i < l.record) continue;
    const cell = row[l.column - 1];
    if (cell === undefined) throw Error("INVALID_CELL");
    values.push(cell);
    if (i === end) return values.join("\n");
  }
  throw Error("INVALID_CELL");
}
// Agents often write grouped thousands or a unit suffix into a cell: 1,200 · 94.2% · 12.3 ms.
const number =
  /^([+-]?(?:\d{1,3}(?:,\d{3})+(?:\.\d*)?|\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(?: ?(%p?|[mµμun]?s|sec|min|h|x|×|[kKMGT]i?B|tok\/s|it\/s|fps|[kMG]?Hz|[mk]?W))?$/iu;
export function numeric(raw: string | undefined) {
  const text = raw?.trim();
  if (!text) return { kind: "missing" } as const;
  const match = number.exec(text);
  const value = Number(match?.[1]?.replaceAll(",", ""));
  if (!match || !Number.isFinite(value)) return { kind: "invalid" } as const;
  return { kind: "number", value, unit: match[2] ?? "" } as const;
}
// Placeholders for a run that produced no value. They leave a gap, not a text column.
export function missingCell(raw: string | undefined) {
  return /^(?:|n\/?a|null|none|nan|-|—|timeout|err(?:or)?|oom)$/iu.test(raw?.trim() ?? "");
}
export function diffRows(before: string[][], after: string[][], key: number) {
  function index(rows: string[][]) {
    const mapped = new Map<string, string[]>();
    for (const row of rows.slice(1)) {
      const id = row[key];
      if (!id || mapped.has(id)) throw Error("KEY_REQUIRED");
      mapped.set(id, row);
    }
    return mapped;
  }
  const a = index(before),
    b = index(after);
  const result: {
    id: string;
    column: number;
    before: string | undefined;
    after: string | undefined;
  }[] = [];
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    const left = a.get(id) ?? [],
      right = b.get(id) ?? [];
    for (let i = 0; i < Math.max(left.length, right.length); i++)
      if (left[i] !== right[i]) result.push({ id, column: i, before: left[i], after: right[i] });
  }
  return result;
}
