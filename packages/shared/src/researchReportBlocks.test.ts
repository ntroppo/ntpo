import * as NodeAssert from "node:assert/strict";
import { describe, expect, it } from "vite-plus/test";

import {
  blockAtLine,
  blockAtOffset,
  blockText,
  reportBlockLimits,
  reportBlocks,
  type ReportBlock,
} from "./researchReportBlocks.ts";
import { sourceLines } from "./researchMarkdownLines.ts";

const shape = (markdown: string, blocks: ReportBlock[]) =>
  blocks.map((block) => [block.type, block.lineStart, block.lineEnd, blockText(markdown, block)]);

function expectCoverage(markdown: string, blocks: ReportBlock[]) {
  const lines = sourceLines(markdown);
  let next = 1;
  for (const [index, block] of blocks.entries()) {
    NodeAssert.strictEqual(block.index, index);
    NodeAssert.strictEqual(block.lineStart, next);
    NodeAssert.ok(block.lineEnd >= block.lineStart);
    NodeAssert.strictEqual(block.start, lines[block.lineStart - 1]!.start);
    NodeAssert.strictEqual(block.end, lines[block.lineEnd - 1]!.end);
    next = block.lineEnd + 1;
  }
  expect(next - 1).toBe(lines.length);
}

const sample = [
  "# 실험 보고서",
  "",
  "첫 문단의 첫 줄",
  "둘째 줄",
  "",
  "- 항목 하나",
  "  - 하위 하나",
  "    - 더 깊은 하위",
  "  - 하위 둘",
  "",
  "  항목 하나의 뒷문단",
  "- 항목 둘",
  "",
  "| 조건 | 정확도 |",
  "|:---|---:|",
  "| baseline | 82.5 |",
  "| candidate | 84.0 |",
  "",
  "```python",
  'print("a")',
  "",
  'print("b")',
  "```",
  "",
  "> 인용 첫 문단",
  ">",
  "> 인용 둘째 문단",
  "",
  "---",
  "",
].join("\n");

describe("report blocks", () => {
  it("splits headings, paragraphs, gaps, lists, tables, fences and quotes like crit", () => {
    const blocks = reportBlocks(sample);
    expectCoverage(sample, blocks);
    expect(shape(sample, blocks)).toEqual([
      ["heading", 1, 1, "# 실험 보고서"],
      ["gap", 2, 2, ""],
      ["paragraph", 3, 4, "첫 문단의 첫 줄\n둘째 줄"],
      ["gap", 5, 5, ""],
      ["list_item", 6, 6, "- 항목 하나"],
      ["list_item", 7, 7, "  - 하위 하나"],
      ["list_item", 8, 8, "    - 더 깊은 하위"],
      ["list_item", 9, 9, "  - 하위 둘"],
      ["gap", 10, 10, ""],
      ["list_item", 11, 11, "  항목 하나의 뒷문단"],
      ["list_item", 12, 12, "- 항목 둘"],
      ["gap", 13, 13, ""],
      ["table_row", 14, 14, "| 조건 | 정확도 |"],
      ["other", 15, 15, "|:---|---:|"],
      ["table_row", 16, 16, "| baseline | 82.5 |"],
      ["table_row", 17, 17, "| candidate | 84.0 |"],
      ["gap", 18, 18, ""],
      ["code_line", 19, 19, "```python"],
      ["code_line", 20, 20, 'print("a")'],
      ["code_line", 21, 21, ""],
      ["code_line", 22, 22, 'print("b")'],
      ["code_line", 23, 23, "```"],
      ["gap", 24, 24, ""],
      ["quote", 25, 25, "> 인용 첫 문단"],
      ["quote", 26, 26, ">"],
      ["quote", 27, 27, "> 인용 둘째 문단"],
      ["gap", 28, 28, ""],
      ["other", 29, 29, "---"],
      ["gap", 30, 30, ""],
    ]);
    expect(
      blocks.filter((block) => block.type === "list_item").map((block) => block.listDepth),
    ).toEqual([1, 2, 3, 2, 1, 1]);
    expect(blocks[0]!.headingDepth).toBe(1);
    expect(blocks.filter((block) => block.table).map((block) => block.table)).toEqual([
      { index: 0, section: "head", row: 0 },
      { index: 0, section: "delimiter", row: null },
      { index: 0, section: "body", row: 1 },
      { index: 0, section: "body", row: 2 },
    ]);
    expect(blocks.filter((block) => block.fence).map((block) => block.fence)).toEqual([
      "open",
      "body",
      "body",
      "body",
      "close",
    ]);
    expect(blocks.filter((block) => block.empty).map((block) => block.lineStart)).toEqual([
      2, 5, 10, 13, 18, 24, 26, 28, 30,
    ]);
    expect(blocks.some((block) => block.fallback)).toBe(false);
  });

  it("keeps data only and never produces HTML", () => {
    const blocks = reportBlocks("<div>raw</div>\n\n<script>alert(1)</script>\n");
    expectCoverage("<div>raw</div>\n\n<script>alert(1)</script>\n", blocks);
    expect(blocks.map((block) => block.type)).toEqual(["other", "gap", "other", "gap"]);
    for (const block of blocks)
      expect(Object.keys(block).sort()).toEqual([
        "empty",
        "end",
        "fallback",
        "index",
        "lineEnd",
        "lineStart",
        "start",
        "type",
      ]);
  });

  it("uses CommonMark line endings so CRLF matches LF line numbers and offsets skip CR", () => {
    const crlf = sample.replace(/\n/g, "\r\n");
    const lf = reportBlocks(sample),
      windows = reportBlocks(crlf);
    expectCoverage(crlf, windows);
    expect(windows.map((block) => [block.type, block.lineStart, block.lineEnd])).toEqual(
      lf.map((block) => [block.type, block.lineStart, block.lineEnd]),
    );
    expect(windows.map((block) => blockText(crlf, block).replace(/\r\n/g, "\n"))).toEqual(
      lf.map((block) => blockText(sample, block)),
    );
    for (const block of windows) expect(blockText(crlf, block).endsWith("\r")).toBe(false);
    const mixed = "첫째\r둘째\r\n\r\n셋째\n";
    expect(shape(mixed, reportBlocks(mixed))).toEqual([
      ["paragraph", 1, 2, "첫째\r둘째"],
      ["gap", 3, 3, ""],
      ["paragraph", 4, 4, "셋째"],
      ["gap", 5, 5, ""],
    ]);
  });

  it("counts UTF-16 code units so emoji offsets stay on surrogate-pair boundaries", () => {
    const markdown = "# 결과 🧪\n\n😀 정확도 👍 향상\n\n- 🚀 항목\n";
    const blocks = reportBlocks(markdown);
    expectCoverage(markdown, blocks);
    const paragraph = blocks.find((block) => block.type === "paragraph")!;
    expect(paragraph.start).toBe("# 결과 🧪\n\n".length);
    expect(paragraph.start).toBe(9);
    expect(paragraph.end - paragraph.start).toBe("😀 정확도 👍 향상".length);
    expect(blockText(markdown, paragraph)).toBe("😀 정확도 👍 향상");
    for (const block of blocks)
      for (const offset of [block.start, block.end]) {
        const before = markdown.charCodeAt(offset - 1),
          after = markdown.charCodeAt(offset);
        expect(before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff).toBe(
          false,
        );
      }
    expect(blockAtOffset(blocks, paragraph.start + 2)).toBe(paragraph);
    expect(blockAtLine(blocks, 3)).toBe(paragraph);
    expect(blockAtLine(blocks, 99)).toBeUndefined();
  });

  it("splits lists per item recursively, including ordered, loose and continuation items", () => {
    const markdown = [
      "1. 첫째",
      "   - 하위 가",
      "   - 하위 나",
      "",
      " 2. 둘째",
      "",
      "    둘째 뒷문단",
      "",
      "    1. 하위 순서",
      "3.",
      "- [ ] 할 일",
      "* 다른 기호",
      "  lazy 이어짐",
    ].join("\n");
    const blocks = reportBlocks(markdown);
    expectCoverage(markdown, blocks);
    expect(
      blocks.map((block) => [block.type, block.lineStart, block.lineEnd, block.listDepth]),
    ).toEqual([
      ["list_item", 1, 1, 1],
      ["list_item", 2, 2, 2],
      ["list_item", 3, 3, 2],
      ["gap", 4, 4, undefined],
      ["list_item", 5, 7, 1],
      ["gap", 8, 8, undefined],
      ["list_item", 9, 9, 2],
      ["list_item", 10, 10, 1],
      ["list_item", 11, 11, 1],
      ["list_item", 12, 13, 1],
    ]);
  });

  it("covers a lone marker line that is followed by a nested list", () => {
    const markdown = "-\n  - 하위\n";
    expect(shape(markdown, reportBlocks(markdown))).toEqual([
      ["list_item", 1, 1, "-"],
      ["list_item", 2, 2, "  - 하위"],
      ["gap", 3, 3, ""],
    ]);
  });

  it("splits blockquotes per child without recursing into nested structures", () => {
    const markdown = [
      "> 문단",
      "> - 목록 가",
      "> - 목록 나",
      ">",
      "> ```",
      "> 코드",
      "> ```",
      "> lazy",
      "바깥 이어짐",
    ].join("\n");
    const blocks = reportBlocks(markdown);
    expectCoverage(markdown, blocks);
    expect(
      blocks.map((block) => [block.type, block.lineStart, block.lineEnd, block.empty]),
    ).toEqual([
      ["quote", 1, 1, false],
      ["quote", 2, 3, false],
      ["quote", 4, 4, true],
      ["quote", 5, 7, false],
      ["quote", 8, 9, false],
    ]);
  });

  it("splits indented and unterminated fences per line", () => {
    const indented = "문단\n\n    코드 1\n\n    코드 2\n";
    const blocks = reportBlocks(indented);
    expect(
      blocks
        .filter((block) => block.type === "code_line")
        .map((block) => [block.lineStart, block.fence]),
    ).toEqual([
      [3, "body"],
      [4, "body"],
      [5, "body"],
    ]);
    const open = "~~~~\n한 줄\n```\n";
    expect(
      reportBlocks(open)
        .filter((block) => block.type === "code_line")
        .map((block) => block.fence),
    ).toEqual(["open", "body", "body"]);
  });

  it("gives each table its own index and keeps a header-only table", () => {
    const markdown = "| a |\n|---|\n\n| b | c |\n|---|---|\n| 1 | 2 |\n";
    const tables = reportBlocks(markdown).filter((block) => block.table);
    expect(tables.map((block) => [block.lineStart, block.table])).toEqual([
      [1, { index: 0, section: "head", row: 0 }],
      [2, { index: 0, section: "delimiter", row: null }],
      [4, { index: 1, section: "head", row: 0 }],
      [5, { index: 1, section: "delimiter", row: null }],
      [6, { index: 1, section: "body", row: 1 }],
    ]);
  });

  it("treats empty and blank documents as gap lines", () => {
    expect(shape("", reportBlocks(""))).toEqual([["gap", 1, 1, ""]]);
    expect(shape(" \n\t", reportBlocks(" \n\t"))).toEqual([
      ["gap", 1, 1, " "],
      ["gap", 2, 2, "\t"],
    ]);
  });

  it("gives the same blocks for any chunk size, so pages never change block lines", () => {
    const tricky = [
      "제목",
      "===",
      "",
      "문단",
      "```",
      "펜스 안",
      "",
      "# 제목처럼 보임",
      "",
      " - 목록처럼 보임",
      "```",
      "",
      "<!--",
      "",
      "주석 안",
      "",
      "-->",
      "",
      "<div>",
      "html 블록",
      "</div>",
      "다음 줄",
      "",
      "$$",
      "x = 1",
      "",
      "y = 2",
      "$$",
      "",
      "- a",
      "- b",
      "2. c",
      "",
      "1. d",
      "2. e",
      "  - f",
      "",
      "a | b",
      "--|--",
      "1 | 2",
      "",
      "[ref]: http://example.com",
      '"title"',
      "",
      "각주[^1]",
      "",
      "[^1]: 각주 내용",
      "",
      "    각주 이어짐",
      "",
      "> 인용",
      "계속",
      "",
      "> 다른 인용",
      "",
      "    들여쓴 코드",
      "",
      "    계속 코드",
      "",
      "마지막 문단 🧪",
      "",
    ].join("\n");
    const fixture = [
      "# 합성 예제 — 측정 비교 보고서",
      "",
      "이 파일은 공개 가능한 **합성 테스트 자료**입니다. 실제 연구 결과가 아닙니다.",
      "",
      "| 조건 | 정확도 (%) |",
      "|:---|---:|",
      "| baseline | 82.5 |",
      "| candidate | 84.0 |",
      "",
      "수식: $\\Delta = 84.0 - 82.5$",
      "",
      "$$",
      "f(x) = \\frac{1}{1 + e^{-x}}",
      "$$",
      "",
      "![첨부 이미지](plot.png)",
      "",
      "## 한계",
      "",
      "- 원시 실험 로그는 포함하지 않습니다.",
      "- 파일 해시 일치는 과학적 검증이 아닙니다.",
      "",
      "```python",
      'print("보고서 속 명령은 실행하지 않습니다")',
      "```",
      "",
    ].join("\n");
    for (const markdown of [tricky, tricky.replace(/\n/g, "\r\n"), fixture, sample]) {
      const whole = reportBlocks(markdown, { chunkChars: 1 << 30 });
      expectCoverage(markdown, whole);
      for (const chunkChars of [1, 7, 64, 500])
        expect(reportBlocks(markdown, { chunkChars })).toEqual(whole);
    }
  });

  it("keeps a TeX display block with a blank line inside whole at every chunk size", () => {
    const markdown = [
      "결과 요약",
      "",
      "\\[",
      "a = b + c",
      "",
      "d = e",
      "\\]",
      "",
      "마지막 문단",
      "",
    ].join("\n");
    const expected = [
      ["paragraph", 1, 1, "결과 요약"],
      ["gap", 2, 2, ""],
      ["other", 3, 7, "\\[\na = b + c\n\nd = e\n\\]"],
      ["gap", 8, 8, ""],
      ["paragraph", 9, 9, "마지막 문단"],
      ["gap", 10, 10, ""],
    ];
    for (const source of [markdown, markdown.replace(/\n/g, "\r\n")]) {
      const whole = reportBlocks(source, { chunkChars: 1 << 30 });
      expectCoverage(source, whole);
      expect(
        shape(source, whole).map(([type, start, end, text]) => [
          type,
          start,
          end,
          String(text).replace(/\r\n/g, "\n"),
        ]),
      ).toEqual(expected);
      for (const chunkChars of [1, 2, 3, 5, 7, 11, 64])
        expect(reportBlocks(source, { chunkChars })).toEqual(whole);
    }
  });

  it("segments a closed dollar display block without blank lines as one block at every chunk size", () => {
    const markdown = ["결과 요약", "", "$$", "x = 1", "y = 2", "$$", "", "마지막 문단", ""].join(
      "\n",
    );
    const expected = [
      ["paragraph", 1, 1, "결과 요약"],
      ["gap", 2, 2, ""],
      ["other", 3, 6, "$$\nx = 1\ny = 2\n$$"],
      ["gap", 7, 7, ""],
      ["paragraph", 8, 8, "마지막 문단"],
      ["gap", 9, 9, ""],
    ];
    for (const chunkChars of [1 << 30, 1, 2, 3, 5, 7, 11, 64, reportBlockLimits.chunkChars])
      expect(shape(markdown, reportBlocks(markdown, { chunkChars }))).toEqual(expected);
  });

  it("falls back to flagged line blocks when one container is too large to parse quickly", () => {
    const nested = [
      "- 최상위",
      ...Array.from({ length: 400 }, (_, index) => "  - 하위 " + index),
      "",
      "다음 문단",
      "",
    ].join("\n");
    const blocks = reportBlocks(nested, { chunkChars: 64, containerChars: 256 });
    expectCoverage(nested, blocks);
    const fallback = blocks.filter((block) => block.fallback);
    expect(fallback.length).toBe(401);
    expect(
      fallback.every((block) => block.type === "other" && block.lineStart === block.lineEnd),
    ).toBe(true);
    expect(shape(nested, blocks.slice(-2))).toEqual([
      ["paragraph", 403, 403, "다음 문단"],
      ["gap", 404, 404, ""],
    ]);
    expect(reportBlocks(nested).some((block) => block.fallback)).toBe(false);
  });

  it("segments a 2 MiB report on the whole text with full coverage", () => {
    const parts: string[] = [];
    let length = 0,
      index = 0;
    while (length < 2 * 1024 * 1024) {
      const part = `## 섹션 ${index}\n\n문단 ${index}의 결과는 정확도 ${index % 100}% 이다. **굵게** 와 [링크](https://example.com/${index}) 🧪.\n\n- 항목 ${index}\n  - 하위 ${index}\n\n| 조건 | 값 |\n|---|---|\n| ${index} | 값 |\n\n\`\`\`py\nprint(${index})\n\`\`\`\n\n> 인용 ${index}\n\n`;
      parts.push(part);
      length += part.length;
      index++;
    }
    const markdown = parts.join("");
    const blocks = reportBlocks(markdown);
    expectCoverage(markdown, blocks);
    expect(blocks.some((block) => block.fallback)).toBe(false);
    const last = blocks.filter((block) => block.type === "heading").at(-1)!;
    expect(blockText(markdown, last)).toBe(`## 섹션 ${index - 1}`);
    expect(last.start).toBe(markdown.lastIndexOf(`## 섹션 ${index - 1}`));
  });
});
