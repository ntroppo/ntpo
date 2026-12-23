import type { Blockquote, Code, ListItem, Root, RootContent, Table } from "mdast";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { sourceLines, type SourceLine } from "./researchMarkdownLines.ts";

export type ReportBlockType =
  | "heading"
  | "paragraph"
  | "list_item"
  | "table_row"
  | "code_line"
  | "quote"
  | "other"
  | "gap";
export interface ReportTableCell {
  index: number;
  section: "head" | "delimiter" | "body";
  row: number | null;
}
export interface ReportBlock {
  index: number;
  type: ReportBlockType;
  lineStart: number;
  lineEnd: number;
  start: number;
  end: number;
  empty: boolean;
  fallback: boolean;
  headingDepth?: number;
  listDepth?: number;
  table?: ReportTableCell;
  fence?: "open" | "body" | "close";
}
export interface ReportBlockLimits {
  chunkChars: number;
  containerChars: number;
}
export const reportBlockLimits: ReportBlockLimits = { chunkChars: 2048, containerChars: 32768 };

type Node = RootContent | ListItem;
type Unit =
  | { kind: "node"; node: Node; shift: number }
  | { kind: "fallback"; lineStart: number; lineEnd: number };
type Fill = (text: string) => Pick<ReportBlock, "type" | "empty" | "table">;
type Extra = Pick<ReportBlock, "headingDepth" | "listDepth" | "table" | "fence">;

let processor: ReturnType<typeof createProcessor> | undefined;
function createProcessor() {
  return unified().use(remarkParse).use(remarkGfm).use(remarkMath);
}
function parse(text: string): Root {
  return (processor ??= createProcessor()).parse(text);
}

const blankText = (text: string) => text.trim() === "";
const plainFill: Fill = (text) =>
  blankText(text) ? { type: "gap", empty: true } : { type: "other", empty: false };
const quoteFill: Fill = (text) =>
  blankText(text) ? { type: "gap", empty: true } : { type: "quote", empty: !/[^\s>]/.test(text) };
const containers = new Set(["listItem", "blockquote", "footnoteDefinition"]);

function firstLine(node: Node, shift: number): number {
  return (node.position?.start.line ?? 0) + shift;
}
function lastLine(node: Node, shift: number): number {
  const position = node.position;
  if (!position) return shift;
  const { start, end } = position;
  return (end.column === 1 && end.line > start.line ? end.line - 1 : end.line) + shift;
}

function parseUnits(text: string, shift: number): Unit[] {
  const units: Unit[] = [];
  for (const node of parse(text).children) {
    const nodes: Node[] = node.type === "list" ? node.children : [node];
    for (const child of nodes) if (child.position) units.push({ kind: "node", node: child, shift });
  }
  return units;
}

function lineAtOffset(lines: readonly SourceLine[], offset: number, from: number): number {
  let low = from;
  let high = lines.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if ((lines[middle]?.start ?? 0) < offset) low = middle + 1;
    else high = middle;
  }
  return low;
}

function resumeLine(markdown: string, lines: readonly SourceLine[], from: number): number {
  for (let line = Math.max(from, 1); line < lines.length; line++) {
    const before = lines[line - 1];
    const here = lines[line];
    if (!before || !here) continue;
    const previous = markdown.slice(before.start, before.end);
    const current = markdown.charCodeAt(here.start);
    if (blankText(previous) && here.end > here.start && current !== 32 && current !== 9)
      return line;
  }
  return lines.length;
}

const displayMathOpener = /^[ \t]{0,3}(\$\$|\\\[)/;

function opensDisplayMath(
  markdown: string,
  lines: readonly SourceLine[],
  unit: Unit,
  end: number,
): boolean {
  if (unit.kind !== "node") return false;
  const type: string = unit.node.type;
  if (type === "math") return false;
  const line = lines[firstLine(unit.node, unit.shift) - 1];
  if (!line) return false;
  const opening = displayMathOpener.exec(markdown.slice(line.start, line.end));
  if (!opening) return false;
  const closer = opening[1] === "$$" ? "$$" : "\\]";
  return !markdown.slice(line.start + opening[0].length, end).includes(closer);
}

function* collectUnits(
  markdown: string,
  lines: readonly SourceLine[],
  limits: ReportBlockLimits,
): Generator<Unit> {
  const offset = (line: number) => lines[line]?.start ?? markdown.length;
  const fallback = (from: number, last: number): Unit & { kind: "fallback" } => ({
    kind: "fallback",
    lineStart: from + 1,
    lineEnd: resumeLine(markdown, lines, last),
  });
  let first = 0;
  while (first < lines.length) {
    let size = Math.max(1, limits.chunkChars);
    for (;;) {
      const last = Math.max(first + 1, lineAtOffset(lines, offset(first) + size, first + 1));
      const parsed = parseUnits(markdown.slice(offset(first), offset(last)), first);
      if (last >= lines.length) {
        yield* parsed;
        return;
      }
      if (parsed.length > 1) {
        const tail = parsed.pop();
        const end = offset(last);
        const open = parsed.findIndex((unit) => opensDisplayMath(markdown, lines, unit, end));
        if (open !== 0) {
          const next = open < 0 ? tail : parsed[open];
          yield* open < 0 ? parsed : parsed.slice(0, open);
          first = next?.kind === "node" ? firstLine(next.node, next.shift) - 1 : last;
          break;
        }
        if (size >= limits.containerChars) {
          const rest = fallback(first, last);
          yield rest;
          first = rest.lineEnd;
          break;
        }
        size *= 2;
        continue;
      }
      const only = parsed[0];
      if (only === undefined) {
        first = last;
        break;
      }
      if (size >= limits.containerChars && only.kind === "node" && containers.has(only.node.type)) {
        const rest = fallback(first, last);
        yield rest;
        first = rest.lineEnd;
        break;
      }
      size *= 2;
    }
  }
}

export function reportBlocks(
  markdown: string,
  limits: Partial<ReportBlockLimits> = {},
): ReportBlock[] {
  const bounds = { ...reportBlockLimits, ...limits };
  const lines = sourceLines(markdown);
  const blocks: ReportBlock[] = [];
  let covered = 0;
  let tables = 0;
  const text = (line: number) => {
    const span = lines[line - 1];
    return span ? markdown.slice(span.start, span.end) : "";
  };
  function push(
    type: ReportBlockType,
    lineStart: number,
    lineEnd: number,
    empty: boolean,
    fallback: boolean,
    extra: Extra = {},
  ) {
    blocks.push({
      index: blocks.length,
      type,
      lineStart,
      lineEnd,
      start: lines[lineStart - 1]?.start ?? 0,
      end: lines[lineEnd - 1]?.end ?? 0,
      empty,
      fallback,
      ...extra,
    });
    covered = lineEnd;
  }
  function gapsTo(line: number, fill: Fill = plainFill) {
    const target = Math.min(line, lines.length);
    while (covered < target) {
      const next = covered + 1;
      const { type, empty, table } = fill(text(next));
      push(type, next, next, empty, false, table ? { table } : {});
    }
  }
  function emit(type: ReportBlockType, from: number, to: number, extra: Extra = {}) {
    from = Math.max(from, covered + 1);
    to = Math.min(to, lines.length);
    while (to > from && blankText(text(to))) to--;
    if (to < from) return;
    gapsTo(from - 1);
    push(type, from, to, false, false, extra);
  }
  function item(node: ListItem, shift: number, depth: number) {
    const begin = firstLine(node, shift);
    if (!node.children.length) {
      emit("list_item", begin, lastLine(node, shift), { listDepth: depth });
      return;
    }
    let runStart = begin;
    let runEnd = -1;
    for (const child of node.children) {
      if (child.type === "list") {
        const end = runEnd >= 0 ? runEnd : runStart === begin ? firstLine(child, shift) - 1 : -1;
        if (runStart > 0 && end >= runStart) emit("list_item", runStart, end, { listDepth: depth });
        for (const sub of child.children) if (sub.position) item(sub, shift, depth + 1);
        runStart = -1;
        runEnd = -1;
      } else if (child.position) {
        if (runStart < 0) runStart = firstLine(child, shift);
        runEnd = lastLine(child, shift);
      }
    }
    if (runStart > 0 && runEnd >= runStart)
      emit("list_item", runStart, runEnd, { listDepth: depth });
  }
  function quote(node: Blockquote, shift: number) {
    const children = node.children.filter((child) => child.position);
    if (!children.length) {
      emit("quote", firstLine(node, shift), lastLine(node, shift));
      return;
    }
    for (const child of children) {
      const from = firstLine(child, shift);
      let to = lastLine(child, shift);
      while (to > from && !/[^\s>]/.test(text(to))) to--;
      gapsTo(from - 1, quoteFill);
      emit("quote", from, to);
    }
    gapsTo(lastLine(node, shift), quoteFill);
  }
  function table(node: Table, shift: number) {
    const index = tables++;
    const delimiter: Fill = (value) =>
      blankText(value)
        ? { type: "gap", empty: true }
        : { type: "other", empty: false, table: { index, section: "delimiter", row: null } };
    node.children.forEach((row, position) => {
      if (!row.position) return;
      gapsTo(firstLine(row, shift) - 1, delimiter);
      emit("table_row", firstLine(row, shift), lastLine(row, shift), {
        table: { index, section: position === 0 ? "head" : "body", row: position },
      });
    });
    gapsTo(lastLine(node, shift), delimiter);
  }
  function code(node: Code, shift: number) {
    const from = Math.max(firstLine(node, shift), covered + 1);
    const to = Math.min(lastLine(node, shift), lines.length);
    const opening = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(text(firstLine(node, shift)));
    const run = opening?.[1];
    const closing = run
      ? new RegExp("^[ \\t]{0,3}" + run.charAt(0) + "{" + run.length + ",}[ \\t]*$")
      : null;
    for (let line = from; line <= to; line++) {
      const fence = !closing
        ? "body"
        : line === firstLine(node, shift)
          ? "open"
          : line === to && closing.test(text(line))
            ? "close"
            : "body";
      emit("code_line", line, line, { fence });
    }
  }
  function unit(node: Node, shift: number) {
    switch (node.type) {
      case "listItem":
        item(node, shift, 1);
        return;
      case "blockquote":
        quote(node, shift);
        return;
      case "table":
        table(node, shift);
        return;
      case "code":
        code(node, shift);
        return;
      case "heading":
        emit("heading", firstLine(node, shift), lastLine(node, shift), {
          headingDepth: node.depth,
        });
        return;
      case "paragraph":
        emit("paragraph", firstLine(node, shift), lastLine(node, shift));
        return;
      default:
        emit("other", firstLine(node, shift), lastLine(node, shift));
    }
  }
  for (const next of collectUnits(markdown, lines, bounds)) {
    if (next.kind === "node") {
      unit(next.node, next.shift);
      continue;
    }
    gapsTo(next.lineStart - 1);
    while (covered < Math.min(next.lineEnd, lines.length)) {
      const line = covered + 1;
      const blank = blankText(text(line));
      push(blank ? "gap" : "other", line, line, blank, !blank);
    }
  }
  gapsTo(lines.length);
  return blocks;
}

export function blockAtLine(blocks: readonly ReportBlock[], line: number): ReportBlock | undefined {
  let low = 0;
  let high = blocks.length - 1;
  while (low <= high) {
    const middle = (low + high) >>> 1;
    const block = blocks[middle];
    if (!block) return undefined;
    if (line < block.lineStart) high = middle - 1;
    else if (line > block.lineEnd) low = middle + 1;
    else return block;
  }
  return undefined;
}

export function blockAtOffset(
  blocks: readonly ReportBlock[],
  offset: number,
): ReportBlock | undefined {
  let low = 0;
  let high = blocks.length - 1;
  let found: ReportBlock | undefined;
  while (low <= high) {
    const middle = (low + high) >>> 1;
    const block = blocks[middle];
    if (!block) return found;
    if (block.start <= offset) {
      found = block;
      low = middle + 1;
    } else high = middle - 1;
  }
  return found;
}

export function blockText(markdown: string, block: Pick<ReportBlock, "start" | "end">): string {
  return markdown.slice(block.start, block.end);
}
