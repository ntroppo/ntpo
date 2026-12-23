import { describe, expect, it } from "vite-plus/test";
import {
  collapseUnchangedLines,
  diffLines,
  extractChangedSections,
  type DiffLine,
} from "./ReportRevisionDiff";

const same = (n: number, text = `line ${n}`): DiffLine => ({ id: `s-${n}`, kind: "same", text });
const add = (n: number, text: string): DiffLine => ({ id: `a-${n}`, kind: "add", text });
const del = (n: number, text: string): DiffLine => ({ id: `d-${n}`, kind: "del", text });

describe("collapseUnchangedLines", () => {
  it("collapses a long unchanged middle while keeping ±context lines", () => {
    const lines: DiffLine[] = [
      add(1, "new title"),
      ...Array.from({ length: 12 }, (_, i) => same(i + 2)),
      del(14, "old ending"),
    ];
    const out = collapseUnchangedLines(lines, 3);
    const skips = out.filter((item) => item.kind === "skip");
    expect(skips).toEqual([{ id: "skip-4", kind: "skip", count: 6 }]);
  });

  it("keeps short 1-2 line unchanged gaps inline without skip markers", () => {
    const lines: DiffLine[] = [
      add(1, "top"),
      same(2),
      same(3),
      same(4),
      same(5),
      same(6),
      same(7),
      same(8),
      same(9),
      del(10, "bottom"),
    ];
    const out = collapseUnchangedLines(lines, 3);
    expect(out.some((item) => item.kind === "skip")).toBe(false);
    expect(out).toHaveLength(lines.length);
  });

  it("returns unchanged lists verbatim when there are no edits", () => {
    const lines = Array.from({ length: 10 }, (_, i) => same(i));
    expect(collapseUnchangedLines(lines, 3)).toBe(lines);
  });
});

describe("extractChangedSections", () => {
  it("collects unique headings containing edits and caps at 4", () => {
    const lines: DiffLine[] = [
      same(1, "# Overview"),
      same(2, "no edits here"),
      same(3, "## Latency"),
      add(4, "p95 dropped 30%"),
      add(5, "second note"),
      same(6, "## Memory"),
      same(7, "unchanged"),
      same(8, "## Accuracy"),
      del(9, "old 96%"),
      same(10, "## Guardrails"),
      add(11, "passed"),
      same(12, "## Section 4"),
      add(13, "edit"),
      same(14, "## Section 5"),
      add(15, "overflow"),
    ];
    expect(extractChangedSections(lines)).toEqual([
      "Latency",
      "Accuracy",
      "Guardrails",
      "Section 4",
    ]);
  });
});

describe("extractChangedSections in code", () => {
  it("does not take a comment in a code block for a section", () => {
    const lines = [same(1, "## Setup"), same(2, "```sh"), same(3, "# install"), add(4, "pnpm i")];
    expect(extractChangedSections(lines)).toEqual(["Setup"]);
  });
});

describe("diffLines", () => {
  const long = Array.from({ length: 900 }, (_, i) => `line ${i}`);

  it("finds no change between identical long reports", () => {
    const text = long.join("\n");
    expect(diffLines(text, text).every((line) => line.kind === "same")).toBe(true);
  });

  it("reports one edited line of a long report as one replacement with unique ids", () => {
    const edited = long.with(450, "edited");
    const lines = diffLines(long.join("\n"), edited.join("\n"));
    expect(lines.filter((line) => line.kind !== "same").map((line) => line.text)).toEqual([
      "line 450",
      "edited",
    ]);
    expect(new Set(lines.map((line) => line.id)).size).toBe(lines.length);
  });
});
