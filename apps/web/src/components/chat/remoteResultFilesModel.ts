import { parseDelimitedPreview } from "@ntpo/shared/delimitedPreview";

import { extractChartFromMatrix, type InlineChartSpec } from "./markdownChartModel";

export const RESULT_PREVIEW_MAX_BYTES = 10 * 1024 * 1024;
export const RESULT_TABLE_MAX_BYTES = 512 * 1024;
export const RESULT_TABLE_MAX_ROWS = 200;
export const RESULT_TABLE_MAX_COLS = 60;
export const RESULT_LOG_MAX_LINES = 200;

const DEFAULT_MAX_FILES = 12;

export type RemoteResultFileKind = "image" | "svg" | "table" | "log";

export interface RemoteResultFileEntry {
  /** Relative to the workspace, with forward slashes. */
  readonly path: string;
  readonly name: string;
  /** Lowercase, with the leading dot. */
  readonly extension: string;
  readonly kind: RemoteResultFileKind;
  readonly source: "turn" | "message";
}

const KIND_BY_EXTENSION: ReadonlyMap<string, RemoteResultFileKind> = new Map([
  [".png", "image"],
  [".jpg", "image"],
  [".jpeg", "image"],
  [".webp", "image"],
  [".gif", "image"],
  [".svg", "svg"],
  [".csv", "table"],
  [".tsv", "table"],
  [".log", "log"],
  [".jsonl", "log"],
  [".json", "log"],
]);

const withForwardSlashes = (path: string) => path.replaceAll("\\", "/");

/** Null for a path outside the workspace, or one that could leave it. */
function toWorkspacePath(rawPath: string, cwd: string | undefined): string | null {
  let path = withForwardSlashes(rawPath.trim());
  if (cwd) {
    const root = `${withForwardSlashes(cwd).replace(/\/+$/, "")}/`;
    // Windows paths ignore case, and tools disagree on the drive letter's.
    const inside = /^[a-z]:/i.test(root)
      ? path.toLowerCase().startsWith(root.toLowerCase())
      : path.startsWith(root);
    if (inside) path = path.slice(root.length);
  }
  if (/^(?:\/|~\/|[a-z]:)/i.test(path) || path.endsWith("/")) return null;
  const segments = path.split("/").filter((segment) => segment !== "" && segment !== ".");
  return segments.length === 0 || segments.includes("..") ? null : segments.join("/");
}

function toEntry(
  rawPath: string,
  cwd: string | undefined,
  source: RemoteResultFileEntry["source"],
): RemoteResultFileEntry | null {
  const path = toWorkspacePath(rawPath, cwd);
  if (path === null) return null;
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return null;
  const extension = name.slice(dot).toLowerCase();
  const kind = KIND_BY_EXTENSION.get(extension);
  return kind ? { path, name, extension, kind, source } : null;
}

const FENCE = /^\s*(?:(?:>|[-*+]|\d{1,9}[.)])\s*)*(`{3,}(?=[^`]*$)|~{3,})/;
const FENCE_CLOSE = /^\s*(?:>\s*)*(`{3,}|~{3,})\s*$/;

/** An unclosed fence hides the rest, as it does while a message is still streaming. */
function linesOutsideFences(text: string): ReadonlyArray<string> {
  const lines: string[] = [];
  let open: string | null = null;
  for (const line of text.split(/\r\n|\r|\n/)) {
    if (open === null) {
      open = FENCE.exec(line)?.[1] ?? null;
      if (open === null) lines.push(line);
    } else if (FENCE_CLOSE.exec(line)?.[1]?.startsWith(open)) {
      open = null;
    }
  }
  return lines;
}

// Leftmost match wins, so a link's label and the inside of a URL never count as prose.
const REFERENCE = new RegExp(
  [
    /!?\[[^\]]{0,500}\]\(\s*(?:<(?<angled>[^<>]*)>|(?<target>[^\s()]*(?:\([^\s()]*\)[^\s()]*)*))(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?\s*\)/,
    /`+(?<code>[^`]+)`+/,
    /[a-z][a-z0-9+.-]*:\/\/\S+/,
    /(?<prose>[^\s<>()[\]{}"'`|,;*“”‘’「」『』（）、，。·]+)/,
  ]
    .map((part) => part.source)
    .join("|"),
  "gi",
);

// The lookahead lets a Korean particle follow the extension, as in `loss.png를`.
const PROSE_PATH = new RegExp(
  `^.*\\.(?:${Array.from(KIND_BY_EXTENSION.keys(), (extension) => extension.slice(1)).join("|")})(?![\\w/\\\\-]|\\.\\w)`,
  "i",
);
const HOST_WITHOUT_SCHEME = /^(?:www\.|(?:[\w-]+\.)+(?:com|org|net|io|dev|ai|co|kr)\/)/i;

function safeDecode(target: string): string {
  try {
    return decodeURIComponent(target);
  } catch {
    return target;
  }
}

/** Drops `?query`, `#fragment` and `:line:column`. Null for a URL or an anchor. */
function localTarget(reference: string): string | null {
  const target = reference
    .trim()
    .replace(/[?#].*$/, "")
    .replace(/(?::\d+){1,2}$/, "");
  // One letter before the colon is a Windows drive.
  return target === "" || /^(?:\/\/|[a-z][a-z0-9+.-]+:)/i.test(target) ? null : target;
}

function referencedPath(groups: Record<string, string | undefined>): string | null {
  const link = groups.angled ?? groups.target;
  if (link !== undefined) {
    const target = localTarget(link);
    return target === null ? null : safeDecode(target);
  }
  if (groups.code !== undefined) {
    // Whitespace, globs and placeholders mean a command or a pattern, not one file.
    const code = groups.code.trim();
    return /[\s*{}<>|"'$]/.test(code) ? null : localTarget(code);
  }
  const word = groups.prose;
  if (word === undefined || /^(?:-|\$|[^/@]+@)/.test(word) || HOST_WITHOUT_SCHEME.test(word))
    return null;
  const target = localTarget(word);
  const path = target === null ? undefined : PROSE_PATH.exec(target)?.[0];
  return path === undefined || path.includes(":", 2) ? null : path;
}

function* messagePaths(text: string): Generator<string> {
  for (const line of linesOutsideFences(text)) {
    for (const match of line.matchAll(REFERENCE)) {
      const path = match.groups ? referencedPath(match.groups) : null;
      if (path !== null) yield path;
    }
  }
}

/**
 * Result files a turn changed, then the ones its message mentions, without repeats.
 * A changed `.json` is usually config such as `package.json`, so it needs a mention.
 */
export function extractRemoteResultFiles(input: {
  readonly messageText: string;
  readonly turnFiles?: ReadonlyArray<{ readonly path: string }> | undefined;
  readonly cwd?: string | undefined;
  readonly maxFiles?: number | undefined;
}): ReadonlyArray<RemoteResultFileEntry> {
  const { messageText, turnFiles = [], cwd, maxFiles = DEFAULT_MAX_FILES } = input;
  const entries = new Map<string, RemoteResultFileEntry>();
  const add = (path: string, source: RemoteResultFileEntry["source"]) => {
    const entry = toEntry(path, cwd, source);
    if (!entry || (source === "turn" && entry.extension === ".json")) return;
    if (!entries.has(entry.path)) entries.set(entry.path, entry);
  };
  for (const file of turnFiles) {
    if (entries.size >= maxFiles) break;
    add(file.path, "turn");
  }
  if (entries.size < maxFiles) {
    for (const path of messagePaths(messageText)) {
      add(path, "message");
      if (entries.size >= maxFiles) break;
    }
  }
  return Array.from(entries.values());
}

export interface DelimitedResultPreview {
  readonly headers: ReadonlyArray<string>;
  readonly rows: ReadonlyArray<ReadonlyArray<string>>;
  /** Data rows within the byte limit, including those past the row limit. */
  readonly totalParsedRows: number;
  readonly truncated: boolean;
  /** Header cells in the file, including those past the column limit. */
  readonly totalColumns: number;
  readonly columnsTruncated: boolean;
  readonly chartSpec: InlineChartSpec | null;
}

const NO_CELL_LIMITS = { maxRows: Infinity, maxColumns: Infinity, maxCellLength: Infinity };

export function parseDelimitedResultPreview(
  rawText: string,
  delimiter: "," | "\t",
  options: {
    readonly maxRows?: number | undefined;
    readonly maxColumns?: number | undefined;
    readonly maxBytes?: number | undefined;
  } = {},
): DelimitedResultPreview {
  const {
    maxRows = RESULT_TABLE_MAX_ROWS,
    maxColumns = RESULT_TABLE_MAX_COLS,
    maxBytes = RESULT_TABLE_MAX_BYTES,
  } = options;
  // encodeInto stops before a character that does not fit, so none is cut in half.
  const { read } = new TextEncoder().encodeInto(rawText, new Uint8Array(maxBytes));
  const overBytes = read < rawText.length;
  const parsed = parseDelimitedPreview(rawText.slice(0, read), delimiter, NO_CELL_LIMITS);
  // Without cell limits, `truncated` can only mean the text ended inside quotes.
  const endsOnRow =
    !parsed.truncated && /[\r\n]/.test(rawText.slice(Math.max(0, read - 1), read + 1));
  const complete = overBytes && !endsOnRow ? parsed.rows.slice(0, -1) : parsed.rows;
  const [allHeaders = [], ...body] = complete.filter((row) => row.length > 1 || row[0] !== "");
  const totalColumns = allHeaders.length;
  const headers = allHeaders.slice(0, maxColumns);
  const rows = body.slice(0, maxRows).map((row) => row.slice(0, maxColumns));
  return {
    headers,
    rows,
    totalParsedRows: body.length,
    truncated: overBytes || body.length > rows.length,
    totalColumns,
    columnsTruncated: totalColumns > headers.length,
    chartSpec: headers.length === 0 ? null : extractChartFromMatrix(headers, rows),
  };
}

export interface LogTailPreview {
  readonly lines: ReadonlyArray<string>;
  readonly totalLines: number;
  readonly truncated: boolean;
}

export function parseLogTailPreview(
  rawText: string,
  options: { readonly maxLines?: number | undefined } = {},
): LogTailPreview {
  const { maxLines = RESULT_LOG_MAX_LINES } = options;
  const all = rawText.split(/\r\n|\r|\n/);
  if (all.at(-1) === "") all.pop();
  const lines = all.slice(Math.max(0, all.length - maxLines));
  return { lines, totalLines: all.length, truncated: lines.length < all.length };
}

export function filterLogPreviewLines(
  lines: ReadonlyArray<string>,
  query: string,
): ReadonlyArray<string> {
  const needle = query.trim().toLowerCase();
  return needle ? lines.filter((line) => line.toLowerCase().includes(needle)) : lines;
}
