import type { ReactNode } from "react";

type Cell = { before: string; text: string; after: string };
type Row = { cells: Cell[]; line: number };
type Table = { rows: Row[]; align: ("left" | "right" | "center")[]; end: number };

function split(line: string): Cell[] | null {
  if (!line.includes("|") || line.length > 16384) return null;
  const stops = [];
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "\\") i++;
    else if (line[i] === "|") stops.push(i);
  }
  if (!stops.length || stops.length > 65) return null;
  if (!line.slice(0, stops[0]).trim()) stops.shift();
  const last = stops.at(-1);
  if (last !== undefined && !line.slice(last + 1).trim()) stops.pop();
  let start = 0;
  return [...stops, line.length].map((end) => {
    const raw = line.slice(start, end);
    const before = raw.match(/^\s*\|?\s*/u)?.[0] ?? "";
    const rest = raw.slice(before.length);
    const after = end === line.length ? (rest.match(/\|\s*$/u)?.[0] ?? "") : "";
    start = end;
    return { before, text: rest.slice(0, rest.length - after.length), after };
  });
}

// Keep separators, spaces and CRLFs in hidden text nodes. Passage selection counts
// the exact original characters, including those before and inside a rendered table.
export function reportTables(lines: string[]) {
  const tables = new Map<number, Table>();
  let fence = "";
  let budget = 8000;
  for (let i = 0; i + 1 < lines.length && budget > 0; i++) {
    const line = lines[i] ?? "";
    const marker = line.match(/^ {0,3}(\x60{3,}|~{3,})/u)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker.startsWith(fence) && !line.trimStart().slice(marker.length).trim())
        fence = "";
      continue;
    }
    const separator = lines[i + 1];
    if (fence || !line.includes("|") || !separator?.includes("-")) continue;
    const head = split(line);
    const divider = split(separator);
    if (
      !head ||
      !divider ||
      divider.length !== head.length ||
      divider.some((c) => !/^:?-+:?$/u.test(c.text.trim()))
    )
      continue;
    const align: Table["align"] = divider.map(({ text }) =>
      text.trimEnd().endsWith(":") ? (text.startsWith(":") ? "center" : "right") : "left",
    );
    const tail = head.at(-1);
    if (!tail) continue;
    tail.after += separator;
    const rows = [{ cells: head, line: i + 1 }];
    let end = i + 2;
    while (end < lines.length && rows.length * head.length <= budget) {
      const cells = split(lines[end] ?? "");
      if (!cells || cells.length !== head.length) break;
      rows.push({ cells, line: end + 1 });
      end++;
    }
    budget -= rows.length * head.length;
    if (budget < 0) break;
    tables.set(i, { rows, align, end });
    i = end - 1;
  }
  return tables;
}

export function renderReportTable(
  table: Table,
  start: number,
  cited: number,
  richLine: (start: number, end: number, prefix: string) => ReactNode,
  inserts?: ReadonlyMap<number, ReactNode>,
) {
  let offset = start;
  const rows = table.rows.map(({ cells, line }, index) => {
    const CellTag = index === 0 ? "th" : "td";
    return (
      <tr
        key={line}
        data-line={line}
        data-cited={line === cited}
        className="border-b border-border last:border-0 data-[cited=true]:border-s-2 data-[cited=true]:border-s-evidence-highlight data-[cited=true]:bg-evidence-highlight/14"
      >
        {cells.map(({ before, text, after }, column) => {
          const pos = offset + before.length;
          offset = pos + text.length + after.length;
          return (
            <CellTag
              key={pos}
              scope={index === 0 ? "col" : undefined}
              className="px-3 py-2 align-top"
              style={{ textAlign: table.align[column] }}
            >
              <span hidden>{before}</span>
              {richLine(pos, pos + text.length, "")}
              <span hidden>{after}</span>
            </CellTag>
          );
        })}
      </tr>
    );
  });
  return (
    <div
      key={start}
      className="my-3 max-w-full overflow-x-auto rounded-lg border border-border whitespace-normal"
    >
      <table className="w-full text-sm tabular-nums">
        <thead className="border-b border-border bg-muted/50">{rows[0]}</thead>
        <tbody>{rows.slice(1)}</tbody>
      </table>
      {inserts &&
        table.rows.map(
          ({ line }) =>
            inserts.has(line) && (
              <div data-generated="" key={line}>
                {inserts.get(line)}
              </div>
            ),
        )}
    </div>
  );
}
