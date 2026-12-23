import { type SourceRef, findLine } from "./inventory.ts";
import { code } from "./markdown.ts";

// The audit cites a file, plus the symbol that names the evidence when one does. Line numbers
// would move with every unrelated edit and make open pull requests conflict in the page (#1017).
const NOT_FOUND = "(not found)";

export const ref = (source: SourceRef | null) => (source ? source.path : NOT_FOUND);

export const at = (file: string, pattern: RegExp, symbol?: string) =>
  findLine(file, pattern) === null ? NOT_FOUND : file + (symbol ? " " + code(symbol) : "");

export const unresolvedCitations = (page: string) =>
  page.split("\n").flatMap((line, index) => (line.includes(NOT_FOUND) ? [index + 1] : []));

/** The distinct files a list of references points into, in first-seen order. */
export const files = (refs: ReadonlyArray<SourceRef>) => [
  ...new Set(refs.map((source) => source.path)),
];
