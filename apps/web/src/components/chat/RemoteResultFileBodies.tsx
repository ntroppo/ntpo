import type { ScopedThreadRef } from "@ntpo/contracts";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { Input } from "../ui/input";
import { parseAndSanitizeSvg } from "./markdownSvgModel";
import { PinVisualButton } from "./PinVisualButton";
import {
  type DelimitedResultPreview,
  filterLogPreviewLines,
  parseLogTailPreview,
  RESULT_TABLE_MAX_BYTES,
  type RemoteResultFileEntry,
} from "./remoteResultFilesModel";
import { renderSafeSvgNode } from "./safeSvgView";

const SCROLL_REGION =
  "max-h-64 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
const QUICK_FILTERS = ["error", "nan", "val"] as const;
// The sanitizer drops these, so a plot that relies on them would lose its labels or colors.
const NEEDS_FULL_SVG = /<(?:use|style|image|foreignObject)\b/i;

export function ResultImage({
  src,
  name,
  ko,
  onError,
  onExpand,
}: {
  readonly src: string;
  readonly name: string;
  readonly ko: boolean;
  readonly onError: () => void;
  readonly onExpand?: (() => void) | undefined;
}) {
  const image = (
    <img
      src={src}
      alt={name}
      onError={onError}
      className="max-h-72 max-w-full rounded-md object-contain"
    />
  );
  return (
    <div className="p-3">
      {onExpand ? (
        <button
          type="button"
          onClick={onExpand}
          aria-label={ko ? `${name} 크게 보기` : `Expand ${name}`}
          className="cursor-zoom-in rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          {image}
        </button>
      ) : (
        image
      )}
    </div>
  );
}

export function ResultSvg({
  file,
  text,
  src,
  threadRef,
  ko,
  onError,
}: {
  readonly file: RemoteResultFileEntry;
  readonly text: string;
  readonly src: string;
  readonly threadRef: ScopedThreadRef;
  readonly ko: boolean;
  readonly onError: () => void;
}) {
  const tree = NEEDS_FULL_SVG.test(text) ? null : parseAndSanitizeSvg(text);
  // Scripts never run inside an <img>, so it can show what the inline renderer leaves out.
  if (tree === null) return <ResultImage src={src} name={file.name} ko={ko} onError={onError} />;
  return (
    <div className="space-y-2 p-3">
      <div className="flex justify-end">
        <PinVisualButton
          kind="svg"
          title={file.name}
          context={{ code: text, language: "ntpo-svg", threadRef }}
        />
      </div>
      <div className="overflow-x-auto">{renderSafeSvgNode(tree, "result-svg", true)}</div>
    </div>
  );
}

export function ResultTable({
  name,
  text,
  table,
  partial,
  ko,
}: {
  readonly name: string;
  readonly text: string;
  readonly table: DelimitedResultPreview;
  /** The file continues past the loaded text. */
  readonly partial: boolean;
  readonly ko: boolean;
}) {
  const headers = table.headers.map((label, column) => ({ id: `${column}:${label}`, label }));
  const rows = table.rows.map((cells, row) => ({
    id: `${row}:${cells[0] ?? ""}`,
    cells: headers.map(({ id }, column) => ({ id, value: cells[column] ?? "" })),
  }));
  const shown = rows.length.toLocaleString();
  const countIsFloor = partial || new Blob([text]).size > RESULT_TABLE_MAX_BYTES;
  const total = `${table.totalParsedRows.toLocaleString()}${countIsFloor ? "+" : ""}`;
  const notices = [
    table.truncated || partial
      ? ko
        ? `${shown} / ${total}행 표시`
        : `Showing ${shown} of ${total} rows`
      : "",
    table.columnsTruncated
      ? ko
        ? `${headers.length} / ${table.totalColumns}열 표시`
        : `Showing ${headers.length} of ${table.totalColumns} columns`
      : "",
  ].filter(Boolean);
  return (
    <>
      <div
        role="region"
        aria-label={ko ? `${name} 표` : `${name} table`}
        tabIndex={0}
        className={SCROLL_REGION}
      >
        <table className="w-full text-left text-xs tabular-nums">
          <thead className="sticky top-0 bg-card text-muted-foreground">
            <tr>
              {headers.map(({ id, label }) => (
                <th key={id} scope="col" className="px-3 py-1.5 font-medium whitespace-nowrap">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ id, cells }) => (
              <tr key={id} className="border-t border-border/60">
                {cells.map((cell) => (
                  <td key={cell.id} className="max-w-72 truncate px-3 py-1.5 text-foreground">
                    {cell.value}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {notices.length > 0 ? (
        <p className="border-t border-border/60 px-3 py-1.5 text-meta text-muted-foreground tabular-nums">
          {notices.join(" · ")}
        </p>
      ) : null}
    </>
  );
}

// Newest lines are last. Module scope keeps the ref stable, so filtering never scrolls again.
function scrollToEnd(element: HTMLDivElement | null) {
  if (element) element.scrollTop = element.scrollHeight;
}

export function ResultLog({
  name,
  text,
  partial,
  ko,
}: {
  readonly name: string;
  readonly text: string;
  /** Lines before the loaded text exist, so the total is unknown. */
  readonly partial: boolean;
  readonly ko: boolean;
}) {
  const [query, setQuery] = useState("");
  const tail = parseLogTailPreview(text);
  const firstLine = tail.totalLines - tail.lines.length + 1;
  const matching = new Set(filterLogPreviewLines(tail.lines, query));
  const visible = tail.lines
    .map((line, offset) => ({ id: `${firstLine + offset}:${line.slice(0, 16)}`, line }))
    .filter(({ line }) => matching.has(line));
  const shown = tail.lines.length.toLocaleString();
  const total = tail.totalLines.toLocaleString();
  const caption = query.trim()
    ? ko
      ? `${visible.length}줄 일치`
      : `${visible.length} matching`
    : partial
      ? ko
        ? `마지막 ${shown}줄`
        : `Last ${shown} lines`
      : tail.truncated
        ? ko
          ? `전체 ${total}줄 중 마지막 ${shown}줄`
          : `Last ${shown} of ${total} lines`
        : ko
          ? `${total}줄`
          : `${total} lines`;

  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border/60 px-3 py-1.5">
        <div className="w-44">
          <Input
            size="compact"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label={ko ? "로그 필터" : "Filter log"}
            placeholder={ko ? "키워드로 거르기" : "Filter by keyword"}
          />
        </div>
        {QUICK_FILTERS.map((term) => (
          <button
            key={term}
            type="button"
            aria-pressed={query === term}
            onClick={() => setQuery(query === term ? "" : term)}
            className={cn(
              "h-6 cursor-pointer rounded-md px-2 font-mono text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:h-11",
              query === term
                ? "bg-primary/10 text-primary"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {term}
          </button>
        ))}
        <span role="status" className="ml-auto text-meta text-muted-foreground tabular-nums">
          {caption}
        </span>
      </div>
      {visible.length === 0 ? (
        <p className="px-3 py-3 text-sm text-muted-foreground">
          {ko ? "일치하는 줄이 없어요." : "No matching lines."}
        </p>
      ) : (
        <div
          ref={scrollToEnd}
          role="region"
          aria-label={ko ? `${name} 마지막 부분` : `${name} tail`}
          tabIndex={0}
          className={cn(SCROLL_REGION, "px-3 py-2 font-mono text-xs text-foreground")}
        >
          {visible.map(({ id, line }) => (
            <div key={id} className="min-h-4 w-max whitespace-pre">
              {line}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
