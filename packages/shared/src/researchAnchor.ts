export type AnchorStatus = "resolved" | "edited" | "drifted";
export interface LineAnchor {
  lineStart: number;
  lineEnd: number;
  text: string;
  quote?: string | null;
}
export interface AnchorLines {
  lineStart: number;
  lineEnd: number;
}
export type AnchorPlacement =
  | {
      status: "resolved";
      reason: "in_place" | "relocated";
      lineStart: number;
      lineEnd: number;
      start: number;
      end: number;
    }
  | {
      status: "edited";
      reason: "similar";
      lineStart: number;
      lineEnd: number;
      start: number;
      end: number;
    }
  | {
      status: "drifted";
      reason: "not_found" | "quote_missing" | "limit_exceeded";
      predicted: AnchorLines | null;
    };
export type AnchorSimilarity = "same" | "similar" | "different" | "too_long";
export interface AnchorLimits {
  lcsCells: number;
  similarityChars: number;
}

export function createAnchorEngine() {
  const anchorLimits: AnchorLimits = { lcsCells: 40_000_000, similarityChars: 4000 };

  const UNKNOWN = -2;
  const SAME = 0;
  const REMOVED = 1;
  const ADDED = 2;
  const UNMAPPED = 3;
  const MAX_SPLIT_DEPTH = 8;

  interface SourceLine {
    start: number;
    end: number;
  }

  function sourceLines(text: string): SourceLine[] {
    const lines: SourceLine[] = [];
    let start = 0;
    for (let index = 0; index < text.length; index++) {
      const unit = text.charCodeAt(index);
      if (unit !== 10 && unit !== 13) continue;
      lines.push({ start, end: index });
      if (unit === 13 && text.charCodeAt(index + 1) === 10) index++;
      start = index + 1;
    }
    lines.push({ start, end: text.length });
    return lines;
  }

  function lineTexts(text: string, lines: readonly SourceLine[] = sourceLines(text)): string[] {
    return lines.map((line) => text.slice(line.start, line.end));
  }

  interface Script {
    kinds: number[];
    olds: number[];
    news: number[];
    add: (kind: number, oldLine: number, newLine: number) => void;
  }

  function createScript(): Script {
    const kinds: number[] = [];
    const olds: number[] = [];
    const news: number[] = [];
    return {
      kinds,
      olds,
      news,
      add(kind, oldLine, newLine) {
        kinds.push(kind);
        olds.push(oldLine);
        news.push(newLine);
      },
    };
  }

  function lcsForward(
    a: Int32Array,
    aLo: number,
    aHi: number,
    b: Int32Array,
    bLo: number,
    bHi: number,
  ): Int32Array {
    const n = bHi - bLo;
    let previous = new Int32Array(n + 1);
    let current = new Int32Array(n + 1);
    for (let i = aLo; i < aHi; i++) {
      const value = a[i];
      current[0] = 0;
      for (let j = 1; j <= n; j++)
        current[j] =
          value === b[bLo + j - 1]
            ? (previous[j - 1] ?? 0) + 1
            : Math.max(previous[j] ?? 0, current[j - 1] ?? 0);
      const swap = previous;
      previous = current;
      current = swap;
    }
    return previous;
  }

  function lcsBackward(
    a: Int32Array,
    aLo: number,
    aHi: number,
    b: Int32Array,
    bLo: number,
    bHi: number,
  ): Int32Array {
    const n = bHi - bLo;
    let previous = new Int32Array(n + 1);
    let current = new Int32Array(n + 1);
    for (let i = aHi - 1; i >= aLo; i--) {
      const value = a[i];
      current[0] = 0;
      for (let k = 1; k <= n; k++)
        current[k] =
          value === b[bHi - k]
            ? (previous[k - 1] ?? 0) + 1
            : Math.max(previous[k] ?? 0, current[k - 1] ?? 0);
      const swap = previous;
      previous = current;
      current = swap;
    }
    return previous;
  }

  function hirschberg(
    a: Int32Array,
    aLo: number,
    aHi: number,
    b: Int32Array,
    bLo: number,
    bHi: number,
    script: Script,
  ): void {
    const m = aHi - aLo;
    const n = bHi - bLo;
    if (m === 0) {
      for (let j = bLo; j < bHi; j++) script.add(ADDED, -1, j);
      return;
    }
    if (n === 0) {
      for (let i = aLo; i < aHi; i++) script.add(REMOVED, i, -1);
      return;
    }
    if (m === 1) {
      let match = -1;
      for (let j = bLo; j < bHi; j++)
        if (b[j] === a[aLo]) {
          match = j;
          break;
        }
      if (match < 0) {
        script.add(REMOVED, aLo, -1);
        for (let j = bLo; j < bHi; j++) script.add(ADDED, -1, j);
        return;
      }
      for (let j = bLo; j < match; j++) script.add(ADDED, -1, j);
      script.add(SAME, aLo, match);
      for (let j = match + 1; j < bHi; j++) script.add(ADDED, -1, j);
      return;
    }
    const middle = aLo + (m >> 1);
    const top = lcsForward(a, aLo, middle, b, bLo, bHi);
    const bottom = lcsBackward(a, middle, aHi, b, bLo, bHi);
    let split = 0;
    let score = (top[0] ?? 0) + (bottom[n] ?? 0);
    for (let k = 1; k <= n; k++) {
      const candidate = (top[k] ?? 0) + (bottom[n - k] ?? 0);
      if (candidate > score) {
        score = candidate;
        split = k;
      }
    }
    hirschberg(a, aLo, middle, b, bLo, bLo + split, script);
    hirschberg(a, middle, aHi, b, bLo + split, bHi, script);
  }

  function uniquePairs(
    a: Int32Array,
    aLo: number,
    aHi: number,
    b: Int32Array,
    bLo: number,
    bHi: number,
  ): Array<[number, number]> {
    const seen = new Map<
      number,
      { old: number; oldCount: number; next: number; newCount: number }
    >();
    for (let i = aLo; i < aHi; i++) {
      const value = a[i] ?? 0;
      const entry = seen.get(value);
      if (entry) entry.oldCount++;
      else seen.set(value, { old: i, oldCount: 1, next: -1, newCount: 0 });
    }
    for (let j = bLo; j < bHi; j++) {
      const entry = seen.get(b[j] ?? 0);
      if (entry) {
        entry.newCount++;
        entry.next = j;
      }
    }
    const pairs: Array<[number, number]> = [];
    for (const entry of seen.values())
      if (entry.oldCount === 1 && entry.newCount === 1) pairs.push([entry.old, entry.next]);
    pairs.sort((left, right) => left[0] - right[0]);
    const tails: number[] = [];
    const links = new Int32Array(pairs.length).fill(-1);
    const ends: number[] = [];
    pairs.forEach((pair, index) => {
      let low = 0;
      let high = tails.length;
      while (low < high) {
        const middle = (low + high) >>> 1;
        if ((tails[middle] ?? 0) < pair[1]) low = middle + 1;
        else high = middle;
      }
      if (low > 0) links[index] = ends[low - 1] ?? -1;
      tails[low] = pair[1];
      ends[low] = index;
    });
    const chain: Array<[number, number]> = [];
    for (
      let index = tails.length ? (ends[tails.length - 1] ?? -1) : -1;
      index >= 0;
      index = links[index] ?? -1
    ) {
      const pair = pairs[index];
      if (pair) chain.push(pair);
    }
    return chain.reverse();
  }

  function align(
    a: Int32Array,
    aLo: number,
    aHi: number,
    b: Int32Array,
    bLo: number,
    bHi: number,
    script: Script,
    budget: { cells: number },
    depth: number,
  ): void {
    const head: Array<[number, number]> = [];
    while (aLo < aHi && bLo < bHi && a[aLo] === b[bLo]) head.push([aLo++, bLo++]);
    const tail: Array<[number, number]> = [];
    while (aHi > aLo && bHi > bLo && a[aHi - 1] === b[bHi - 1]) tail.push([--aHi, --bHi]);
    for (const [oldLine, newLine] of head) script.add(SAME, oldLine, newLine);
    const cells = (aHi - aLo) * (bHi - bLo);
    if (cells <= budget.cells) {
      budget.cells -= cells;
      hirschberg(a, aLo, aHi, b, bLo, bHi, script);
    } else {
      const anchors = depth < MAX_SPLIT_DEPTH ? uniquePairs(a, aLo, aHi, b, bLo, bHi) : [];
      if (!anchors.length) {
        for (let i = aLo; i < aHi; i++) script.add(UNMAPPED, i, -1);
        for (let j = bLo; j < bHi; j++) script.add(ADDED, -1, j);
      } else {
        let oldFrom = aLo;
        let newFrom = bLo;
        for (const [oldLine, newLine] of anchors) {
          align(a, oldFrom, oldLine, b, newFrom, newLine, script, budget, depth + 1);
          script.add(SAME, oldLine, newLine);
          oldFrom = oldLine + 1;
          newFrom = newLine + 1;
        }
        align(a, oldFrom, aHi, b, newFrom, bHi, script, budget, depth + 1);
      }
    }
    for (let index = tail.length - 1; index >= 0; index--) {
      const entry = tail[index];
      if (entry) script.add(SAME, entry[0], entry[1]);
    }
  }

  function lineMap(oldIds: Int32Array, newIds: Int32Array, cells: number): Int32Array {
    const script = createScript();
    align(
      oldIds,
      0,
      oldIds.length,
      newIds,
      0,
      newIds.length,
      script,
      { cells: Math.max(0, cells) },
      0,
    );
    const map = new Int32Array(oldIds.length).fill(-1);
    let next = -1;
    for (const newLine of script.news) if (newLine >= 0) next = newLine;
    for (let index = script.kinds.length - 1; index >= 0; index--) {
      const kind = script.kinds[index];
      const oldLine = script.olds[index] ?? -1;
      const newLine = script.news[index] ?? -1;
      if (newLine >= 0) next = newLine;
      if (kind === SAME) map[oldLine] = newLine;
      else if (kind === REMOVED) map[oldLine] = next;
      else if (kind === UNMAPPED) map[oldLine] = UNKNOWN;
    }
    return map;
  }

  const isHigh = (unit: number) => unit >= 0xd800 && unit <= 0xdbff;
  const isLow = (unit: number) => unit >= 0xdc00 && unit <= 0xdfff;

  function commonPrefix(left: string, right: string): number {
    const limit = Math.min(left.length, right.length);
    let length = 0;
    while (length < limit && left.charCodeAt(length) === right.charCodeAt(length)) length++;
    if (length > 0 && length < left.length && isHigh(left.charCodeAt(length - 1))) length--;
    return length;
  }

  function commonSuffix(left: string, right: string): number {
    const limit = Math.min(left.length, right.length);
    let length = 0;
    while (
      length < limit &&
      left.charCodeAt(left.length - 1 - length) === right.charCodeAt(right.length - 1 - length)
    )
      length++;
    if (length > 0 && length < left.length && isLow(left.charCodeAt(left.length - length)))
      length--;
    return length;
  }

  function oneMiddleCut(short: string, long: string): boolean {
    if (short.length >= long.length) return false;
    return commonPrefix(short, long) + commonSuffix(short, long) >= short.length;
  }

  function levenshtein(left: number[], right: number[]): number {
    if (left.length < right.length) {
      const swap = left;
      left = right;
      right = swap;
    }
    if (!right.length) return left.length;
    let previous = new Int32Array(right.length + 1);
    let current = new Int32Array(right.length + 1);
    for (let j = 0; j <= right.length; j++) previous[j] = j;
    for (let i = 1; i <= left.length; i++) {
      current[0] = i;
      const value = left[i - 1];
      for (let j = 1; j <= right.length; j++)
        current[j] = Math.min(
          (previous[j] ?? 0) + 1,
          (current[j - 1] ?? 0) + 1,
          (previous[j - 1] ?? 0) + (value === right[j - 1] ? 0 : 1),
        );
      const swap = previous;
      previous = current;
      current = swap;
    }
    return previous[right.length] ?? 0;
  }

  const codePoints = (value: string) =>
    Array.from(value, (character) => character.codePointAt(0) ?? 0);

  function anchorSimilarity(
    candidate: string,
    anchor: string,
    maxChars = anchorLimits.similarityChars,
  ): AnchorSimilarity {
    const left = candidate.trim();
    const right = anchor.trim();
    if (left === right) return "same";
    if (!left || !right) return "different";
    const leftPoints = codePoints(left);
    const rightPoints = codePoints(right);
    const [short, long] = leftPoints.length <= rightPoints.length ? [left, right] : [right, left];
    if (
      Math.min(leftPoints.length, rightPoints.length) >= 8 &&
      (long.includes(short) || oneMiddleCut(short, long))
    )
      return "similar";
    const longest = Math.max(leftPoints.length, rightPoints.length);
    if (1 - Math.abs(leftPoints.length - rightPoints.length) / longest < 0.7) return "different";
    if (longest > maxChars) return "too_long";
    return 1 - levenshtein(leftPoints, rightPoints) / longest >= 0.7 ? "similar" : "different";
  }

  const linkTarget = /\]\([^)]*\)/g;
  const htmlTag = /<\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^>]*)?\/?>/g;
  const kept = /[\p{L}\p{N}]+/gu;

  function normalizeQuote(value: string): string {
    const stripped = value
      .replace(linkTarget, "]")
      .replace(htmlTag, " ")
      .normalize("NFC")
      .toLowerCase();
    return (stripped.match(kept) ?? []).join("");
  }

  function quoteOnLines(
    lines: readonly string[],
    lineStart: number,
    lineEnd: number,
    quote: string,
  ): boolean {
    if (lineStart < 1 || lineEnd > lines.length || lineStart > lineEnd) return true;
    const span = lines.slice(lineStart - 1, lineEnd);
    if (span.some((line) => line.includes(quote))) return true;
    const wanted = normalizeQuote(quote);
    return !wanted || normalizeQuote(span.join("\n")).includes(wanted);
  }

  function checkLines(lineStart: number, lineEnd: number, count: number): void {
    if (
      !Number.isSafeInteger(lineStart) ||
      !Number.isSafeInteger(lineEnd) ||
      lineStart < 1 ||
      lineEnd < lineStart ||
      lineEnd > count
    )
      throw new RangeError("anchor lines are outside the document");
  }

  function anchorText(markdown: string, lineStart: number, lineEnd: number): string {
    const lines = lineTexts(markdown);
    checkLines(lineStart, lineEnd, lines.length);
    return lines.slice(lineStart - 1, lineEnd).join("\n");
  }

  function lineAnchor(
    markdown: string,
    lineStart: number,
    lineEnd: number,
    quote: string | null = null,
  ): LineAnchor {
    return { lineStart, lineEnd, text: anchorText(markdown, lineStart, lineEnd), quote };
  }

  function createInterner() {
    const ids = new Map<string, number>();
    return {
      id(line: string): number {
        let value = ids.get(line);
        if (value === undefined) {
          value = ids.size;
          ids.set(line, value);
        }
        return value;
      },
      known(line: string): number | undefined {
        return ids.get(line);
      },
    };
  }

  function findAnchor(newIds: Int32Array, wanted: readonly number[], preferred: number): number {
    const count = wanted.length;
    let best = 0;
    let distance = Infinity;
    for (let index = 0; index + count <= newIds.length; index++) {
      if (newIds[index] !== wanted[0]) continue;
      let offset = 1;
      while (offset < count && newIds[index + offset] === wanted[offset]) offset++;
      if (offset < count) continue;
      const gap = Math.abs(index + 1 - preferred);
      if (gap < distance) {
        best = index + 1;
        distance = gap;
      }
    }
    return best;
  }

  function reanchor(
    previous: string,
    next: string,
    anchors: readonly LineAnchor[],
    limits: Partial<AnchorLimits> = {},
  ): AnchorPlacement[] {
    const bounds = { ...anchorLimits, ...limits };
    const oldLines = lineTexts(previous);
    const layout = sourceLines(next);
    const newLines = lineTexts(next, layout);
    for (const anchor of anchors) checkLines(anchor.lineStart, anchor.lineEnd, oldLines.length);
    if (!anchors.length) return [];
    const interner = createInterner();
    const oldIds = Int32Array.from(oldLines, (line) => interner.id(line));
    const newIds = Int32Array.from(newLines, (line) => interner.id(line));
    const map = lineMap(oldIds, newIds, bounds.lcsCells);
    const count = newLines.length;
    return anchors.map((anchor): AnchorPlacement => {
      const mappedStart = map[anchor.lineStart - 1] ?? -1;
      const mappedEnd = map[anchor.lineEnd - 1] ?? -1;
      if (mappedStart === UNKNOWN || mappedEnd === UNKNOWN)
        return { status: "drifted", reason: "limit_exceeded", predicted: null };
      let start = mappedStart >= 0 ? mappedStart + 1 : anchor.lineStart;
      let end = mappedEnd >= 0 ? mappedEnd + 1 : anchor.lineEnd;
      start = Math.max(1, Math.min(start, count));
      end = Math.max(start, Math.min(end, count));
      const wanted = anchor.text.split(/\r\n|\r|\n/);
      const length = wanted.length;
      const ids = wanted.map((line) => interner.known(line));
      const exactIds = ids.every((id): id is number => id !== undefined) ? ids : null;
      let found: {
        status: "resolved" | "edited";
        reason: "in_place" | "relocated" | "similar";
        line: number;
      } | null = null;
      let tooLong = false;
      const fits = start + length - 1 <= count;
      if (fits && exactIds && exactIds.every((id, offset) => newIds[start - 1 + offset] === id))
        found = { status: "resolved", reason: "in_place", line: start };
      if (!found && exactIds) {
        const line = findAnchor(newIds, exactIds, start);
        if (line) found = { status: "resolved", reason: "relocated", line };
      }
      if (!found && fits) {
        const similarity = anchorSimilarity(
          newLines.slice(start - 1, start - 1 + length).join("\n"),
          wanted.join("\n"),
          bounds.similarityChars,
        );
        if (similarity === "same" || similarity === "similar")
          found = { status: "edited", reason: "similar", line: start };
        tooLong = similarity === "too_long";
      }
      if (!found)
        return {
          status: "drifted",
          reason: tooLong ? "limit_exceeded" : "not_found",
          predicted: { lineStart: start, lineEnd: end },
        };
      const lineStart = found.line;
      const lineEnd = found.line + length - 1;
      if (anchor.quote && !quoteOnLines(newLines, lineStart, lineEnd, anchor.quote))
        return { status: "drifted", reason: "quote_missing", predicted: { lineStart, lineEnd } };
      const range = {
        lineStart,
        lineEnd,
        start: layout[lineStart - 1]?.start ?? 0,
        end: layout[lineEnd - 1]?.end ?? 0,
      };
      return found.status === "resolved"
        ? {
            status: "resolved",
            reason: found.reason === "relocated" ? "relocated" : "in_place",
            ...range,
          }
        : { status: "edited", reason: "similar", ...range };
    });
  }

  return {
    anchorLimits,
    reanchor,
    anchorSimilarity,
    normalizeQuote,
    quoteOnLines,
    anchorText,
    lineAnchor,
  };
}

const engine = createAnchorEngine();

export const anchorLimits = engine.anchorLimits;
export const reanchor = engine.reanchor;
export const anchorSimilarity = engine.anchorSimilarity;
export const normalizeQuote = engine.normalizeQuote;
export const quoteOnLines = engine.quoteOnLines;
export const anchorText = engine.anchorText;
export const lineAnchor = engine.lineAnchor;
