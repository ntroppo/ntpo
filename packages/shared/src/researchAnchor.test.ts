import { describe, expect, it } from "vite-plus/test";

import {
  anchorSimilarity,
  anchorText,
  createAnchorEngine,
  lineAnchor,
  normalizeQuote,
  quoteOnLines,
  reanchor,
  type AnchorPlacement,
} from "./researchAnchor.ts";

const doc = (...lines: string[]) => lines.join("\n");
const placed = (placement: AnchorPlacement) =>
  placement.status === "drifted"
    ? [placement.status, placement.reason]
    : [placement.status, placement.reason, placement.lineStart, placement.lineEnd];

const base = doc(
  "# 실험 보고서",
  "",
  "첫 실험에서 학습률 0.01 조건의 정확도는 82.5%였다.",
  "",
  "두 번째 실험은 배치 크기를 키워 수렴이 빨라졌다.",
  "",
  "결론적으로 후보 모델이 기준 모델보다 안정적이다.",
  "",
);

describe("normalizeQuote", () => {
  it("keeps lowercased letters and digits, including Hangul, and drops link targets and tags", () => {
    expect(normalizeQuote("**정확도**가 [크게 높다](https://example.com/a)<br/>, Model-A!")).toBe(
      "정확도가크게높다modela",
    );
    expect(normalizeQuote('<span class="x">결과</span> 82.5 %')).toBe("결과825");
    expect(normalizeQuote("...!?")).toBe("");
  });

  it("treats decomposed and composed Hangul as the same text", () => {
    const composed = "정확도";
    const decomposed = composed.normalize("NFD");
    expect(decomposed).not.toBe(composed);
    expect(normalizeQuote(decomposed)).toBe(normalizeQuote(composed));
  });

  it("finds a reformatted quote on the target lines", () => {
    const lines = ["- **학습률** 0.01 조건의 [정확도](./a.md)는 82.5%였다."];
    expect(quoteOnLines(lines, 1, 1, "학습률 0.01 조건의 정확도는")).toBe(true);
    expect(quoteOnLines(lines, 1, 1, "배치 크기")).toBe(false);
    expect(quoteOnLines(lines, 1, 1, " — ")).toBe(true);
  });
});

describe("anchorSimilarity", () => {
  it("accepts appended, trimmed and middle-cut edits of at least eight characters", () => {
    expect(anchorSimilarity("  같은 문장  ", "같은 문장")).toBe("same");
    expect(
      anchorSimilarity(
        "두 번째 실험은 배치 크기를 키워 수렴이 빨라졌다. 추가 설명.",
        "두 번째 실험은 배치 크기를 키워 수렴이 빨라졌다.",
      ),
    ).toBe("similar");
    expect(
      anchorSimilarity(
        "두 번째 실험은 수렴이 빨라졌다.",
        "두 번째 실험은 배치 크기를 키워 수렴이 빨라졌다.",
      ),
    ).toBe("similar");
    expect(anchorSimilarity("a 🧪 b", "a 🧪 b c d e f g h i j k l m n o p")).toBe("different");
  });

  it("does not let short anchors match by containment", () => {
    expect(anchorSimilarity("return nil and more text here", "}")).toBe("different");
    expect(anchorSimilarity("결과 요약입니다", "결과")).toBe("different");
  });

  it("applies the 0.7 Levenshtein ratio to Hangul syllables", () => {
    const anchor = "가나다라마바사아자차";
    expect(anchorSimilarity("가나다라마바사하타파", anchor)).toBe("similar");
    expect(anchorSimilarity("가나다라마바카하타파", anchor)).toBe("different");
    expect(
      anchorSimilarity(
        "학습률 0.01 조건의 정확도는 82.7%였다.",
        "학습률 0.01 조건의 정확도는 82.5%였다.",
      ),
    ).toBe("similar");
    expect(
      anchorSimilarity(
        "배치 크기가 작으면 일반화가 좋아진다.",
        "학습률 0.01 조건의 정확도는 82.5%였다.",
      ),
    ).toBe("different");
  });

  it("counts emoji as one character each", () => {
    expect(anchorSimilarity("😀😀😀😀😀😀😀🧪🧪🧪", "😀😀😀😀😀😀😀😀😀😀")).toBe("similar");
    expect(anchorSimilarity("😀😀😀😀😀😀🧪🧪🧪🧪", "😀😀😀😀😀😀😀😀😀😀")).toBe("different");
  });

  it("reports too_long instead of computing a large edit distance", () => {
    const anchor = "가".repeat(50) + "나".repeat(50);
    const candidate = "가".repeat(50) + "다".repeat(10) + "나".repeat(40);
    expect(anchorSimilarity(candidate, anchor, 1000)).toBe("similar");
    expect(anchorSimilarity(candidate, anchor, 99)).toBe("too_long");
  });
});

describe("reanchor", () => {
  it("resolves unchanged and shifted blocks in place", () => {
    const anchors = [lineAnchor(base, 3, 3), lineAnchor(base, 5, 5)];
    expect(reanchor(base, base, anchors).map(placed)).toEqual([
      ["resolved", "in_place", 3, 3],
      ["resolved", "in_place", 5, 5],
    ]);
    const next = doc(
      "# 실험 보고서",
      "",
      "## 요약",
      "",
      "새로 추가한 요약 문단.",
      "",
      ...base.split("\n").slice(2),
    );
    const result = reanchor(base, next, anchors);
    expect(result.map(placed)).toEqual([
      ["resolved", "in_place", 7, 7],
      ["resolved", "in_place", 9, 9],
    ]);
    const first = result[0]!;
    if (first.status === "drifted") throw new Error("drifted");
    expect(next.slice(first.start, first.end)).toBe(
      "첫 실험에서 학습률 0.01 조건의 정확도는 82.5%였다.",
    );
  });

  it("marks an in-place Korean edit as edited and a rewrite as drifted", () => {
    const edited = base
      .replace("82.5%였다.", "82.7%였다.")
      .replace(
        "결론적으로 후보 모델이 기준 모델보다 안정적이다.",
        "배치 크기가 작으면 일반화가 좋아진다는 별도 관찰이 있다.",
      );
    expect(
      reanchor(base, edited, [lineAnchor(base, 3, 3), lineAnchor(base, 7, 7)]).map(placed),
    ).toEqual([
      ["edited", "similar", 3, 3],
      ["drifted", "not_found"],
    ]);
  });

  it("follows a moved paragraph to its new place", () => {
    const moved = doc(
      "# 실험 보고서",
      "",
      "결론적으로 후보 모델이 기준 모델보다 안정적이다.",
      "",
      "첫 실험에서 학습률 0.01 조건의 정확도는 82.5%였다.",
      "",
      "두 번째 실험은 배치 크기를 키워 수렴이 빨라졌다.",
      "",
    );
    const result = reanchor(base, moved, [
      lineAnchor(base, 3, 3),
      lineAnchor(base, 5, 5),
      lineAnchor(base, 7, 7),
    ]);
    expect(result.map(placed)).toEqual([
      ["resolved", "in_place", 5, 5],
      ["resolved", "in_place", 7, 7],
      ["resolved", "relocated", 3, 3],
    ]);
  });

  it("searches everywhere and chooses the match nearest the predicted line", () => {
    const previous = doc("A1", "A2", "x", "B", "C", "D", "E", "F");
    const next = doc("x", "A1", "A2", "Q", "B", "C", "D", "E", "F", "x");
    expect(reanchor(previous, next, [lineAnchor(previous, 3, 3)]).map(placed)).toEqual([
      ["resolved", "relocated", 1, 1],
    ]);
    const later = doc("A1", "A2", "Q", "B", "C", "D", "E", "F", "x");
    expect(reanchor(previous, later, [lineAnchor(previous, 3, 3)]).map(placed)).toEqual([
      ["resolved", "relocated", 9, 9],
    ]);
  });

  it("handles multi-line anchors and deletions", () => {
    const previous = doc("제목", "", "가 줄", "나 줄", "다 줄", "", "끝");
    const next = doc("제목", "", "다른 시작", "가 줄", "나 줄", "다 줄", "", "끝");
    expect(reanchor(previous, next, [lineAnchor(previous, 3, 5)]).map(placed)).toEqual([
      ["resolved", "in_place", 4, 6],
    ]);
    const removed = doc("제목", "", "끝");
    expect(reanchor(previous, removed, [lineAnchor(previous, 3, 5)])[0]).toMatchObject({
      status: "drifted",
      reason: "not_found",
    });
  });

  it("drifts a quoted comment when the quote leaves its edited block", () => {
    const anchor = { ...lineAnchor(base, 5, 5), quote: "**배치 크기**" };
    const kept = base.replace(
      "두 번째 실험은 배치 크기를 키워 수렴이 빨라졌다.",
      "두 번째 실험은 [배치 크기](b)를 키워 수렴이 빨라졌다.",
    );
    expect(reanchor(base, kept, [anchor]).map(placed)).toEqual([["edited", "similar", 5, 5]]);
    const lost = base.replace(
      "두 번째 실험은 배치 크기를 키워 수렴이 빨라졌다.",
      "두 번째 실험은 배치 수를 키워 수렴이 빨라졌다.",
    );
    expect(reanchor(base, lost, [anchor])[0]).toEqual({
      status: "drifted",
      reason: "quote_missing",
      predicted: { lineStart: 5, lineEnd: 5 },
    });
    expect(reanchor(base, base, [{ ...anchor, quote: "없는 구절" }])[0]).toEqual({
      status: "drifted",
      reason: "quote_missing",
      predicted: { lineStart: 5, lineEnd: 5 },
    });
  });

  it("matches CRLF and LF versions and keeps CR out of offsets", () => {
    const crlf = base.replace(/\n/g, "\r\n");
    const result = reanchor(base, crlf, [lineAnchor(base, 3, 3)]);
    expect(result.map(placed)).toEqual([["resolved", "in_place", 3, 3]]);
    const first = result[0]!;
    if (first.status === "drifted") throw new Error("drifted");
    expect(crlf.slice(first.start, first.end)).toBe(
      "첫 실험에서 학습률 0.01 조건의 정확도는 82.5%였다.",
    );
    expect(lineAnchor(crlf, 3, 5).text).toBe(
      "첫 실험에서 학습률 0.01 조건의 정확도는 82.5%였다.\n\n두 번째 실험은 배치 크기를 키워 수렴이 빨라졌다.",
    );
  });

  it("returns UTF-16 offsets that respect emoji surrogate pairs", () => {
    const previous = doc("🧪 실험", "", "😀 결과 👍", "");
    const next = doc("🧪🧪 새 제목", "", "😀 결과 👍", "");
    const [result] = reanchor(previous, next, [lineAnchor(previous, 3, 3)]);
    if (!result || result.status === "drifted") throw new Error("drifted");
    expect(result.start).toBe("🧪🧪 새 제목\n\n".length);
    expect(result.start).toBe(11);
    expect(next.slice(result.start, result.end)).toBe("😀 결과 👍");
  });

  it("rejects anchor lines outside the previous version", () => {
    expect(() => reanchor(base, base, [{ lineStart: 0, lineEnd: 1, text: "x" }])).toThrow(
      RangeError,
    );
    expect(() => reanchor(base, base, [{ lineStart: 2, lineEnd: 1, text: "x" }])).toThrow(
      RangeError,
    );
    expect(() => reanchor(base, base, [{ lineStart: 1, lineEnd: 99, text: "x" }])).toThrow(
      RangeError,
    );
    expect(() => anchorText(base, 1.5, 2)).toThrow(RangeError);
    expect(reanchor(base, "", [])).toEqual([]);
    expect(reanchor(base, "", [lineAnchor(base, 3, 3)])[0]).toEqual({
      status: "drifted",
      reason: "not_found",
      predicted: { lineStart: 1, lineEnd: 1 },
    });
  });

  it("returns drifted instead of guessing when the line alignment is over its cap", () => {
    const middle = (seed: number) =>
      Array.from({ length: 40 }, (_, index) => ((index + seed) % 2 ? "반복 가" : "반복 나"));
    const previous = doc("처음 제목", ...middle(0), "끝 문단");
    const next = doc("바뀐 제목", ...middle(1), "바뀐 끝");
    const anchors = [lineAnchor(previous, 5, 5)];
    expect(reanchor(previous, next, anchors)[0]).toMatchObject({
      status: "resolved",
      reason: "in_place",
    });
    expect(reanchor(previous, next, anchors, { lcsCells: 100 })).toEqual([
      { status: "drifted", reason: "limit_exceeded", predicted: null },
    ]);
    const stable = doc("같은 제목", "고유 문단", ...middle(0), "끝 문단");
    const changed = doc("같은 제목", "고유 문단", ...middle(1), "끝 문단");
    expect(
      reanchor(stable, changed, [lineAnchor(stable, 2, 2), lineAnchor(stable, 10, 10)], {
        lcsCells: 0,
      }).map(placed),
    ).toEqual([
      ["resolved", "in_place", 2, 2],
      ["drifted", "limit_exceeded"],
    ]);
  });

  it("returns drifted instead of guessing when the block is too long to compare", () => {
    const long = "가".repeat(200);
    const previous = doc("제목", "", long, "");
    const next = doc("제목", "", "나".repeat(20) + "가".repeat(180), "");
    expect(reanchor(previous, next, [lineAnchor(previous, 3, 3)]).map(placed)).toEqual([
      ["edited", "similar", 3, 3],
    ]);
    expect(
      reanchor(previous, next, [lineAnchor(previous, 3, 3)], { similarityChars: 100 }).map(placed),
    ).toEqual([["drifted", "limit_exceeded"]]);
  });

  it("places anchors accurately in a 2 MiB report with moves and edits", () => {
    const sections = Array.from(
      { length: 7800 },
      (_, index) =>
        `## 섹션 ${index}\n\n문단 ${index}: 학습률 ${index % 7} 조건에서 정확도 ${(index * 37) % 100}% 를 관찰했다. 🧪 추가 설명 ${"가나다".repeat(index % 20)}\n\n- 항목 ${index}\n\n| 조건 | 값 |\n|---|---|\n| ${index} | 값 |\n\n`,
    );
    const previous = sections.join("");
    expect(previous.length).toBeGreaterThan(2 * 1024 * 1024 * 0.45);
    const big = previous + previous.replace(/섹션 /g, "부록 ").replace(/문단 /g, "부록 문단 ");
    expect(big.length).toBeGreaterThan(2 * 1024 * 1024 * 0.9);
    expect(big.length).toBeLessThan(2 * 1024 * 1024 * 1.1);
    const lines = big.split("\n");
    const moved = sections[3000]!;
    const nextSections = big
      .replace("문단 10: ", "문단 10 (수정): ")
      .replace(moved, "")
      .replace("## 부록 7799", "## 부록 7799 끝\n\n" + moved + "## 부록 7799");
    const next = "# 새 제목\n\n" + nextSections + "\n결론 추가\n";
    const pick = (text: string) => lines.indexOf(text) + 1;
    const anchors = [
      lineAnchor(big, pick("## 섹션 0"), pick("## 섹션 0")),
      lineAnchor(
        big,
        pick(lines.find((line) => line.startsWith("문단 10: "))!),
        pick(lines.find((line) => line.startsWith("문단 10: "))!),
      ),
      lineAnchor(big, pick("## 섹션 3000"), pick("## 섹션 3000")),
      lineAnchor(big, pick("## 부록 5000"), pick("## 부록 5000")),
      ...Array.from({ length: 200 }, (_, index) => {
        const line = pick("## 섹션 " + (index * 17 + 1));
        return lineAnchor(big, line, line);
      }),
    ];
    const result = reanchor(big, next, anchors);
    expect(result.slice(0, 4).map((placement) => [placement.status, placement.reason])).toEqual([
      ["resolved", "in_place"],
      ["edited", "similar"],
      ["resolved", "relocated"],
      ["resolved", "in_place"],
    ]);
    const third = result[2]!;
    if (third.status === "drifted") throw new Error("drifted");
    expect(next.slice(third.start, third.end)).toBe("## 섹션 3000");
    expect(result.slice(4).every((placement) => placement.status === "resolved")).toBe(true);
  });

  it("gives drifted for a 2 MiB rewrite with no unique lines", () => {
    const block = (seed: number) =>
      Array.from({ length: 110000 }, (_, index) =>
        (index + seed) % 3 === 0
          ? "반복되는 같은 문장입니다 ".repeat(2)
          : (index + seed) % 3 === 1
            ? "다른 반복 문장 ".repeat(3)
            : "",
      );
    const previous = doc("처음", ...block(0), "끝");
    const next = doc("바뀐 처음", ...block(1), "바뀐 끝");
    expect(previous.length).toBeGreaterThan(2 * 1024 * 1024 * 0.9);
    const result = reanchor(previous, next, [lineAnchor(previous, 100, 100)]);
    expect(result).toEqual([{ status: "drifted", reason: "limit_exceeded", predicted: null }]);
  });
});

describe("createAnchorEngine", () => {
  it("runs from its own source text with no outside references", () => {
    const isolated: ReturnType<typeof createAnchorEngine> = new Function(
      "return (" + createAnchorEngine.toString() + ")()",
    )();
    const next = doc(
      "# 실험 보고서",
      "",
      "## 요약",
      "",
      "결론적으로 후보 모델이 기준 모델보다 안정적이다.",
      "",
      "첫 실험에서 학습률 0.01 조건의 정확도는 82.7%였다.",
      "",
      "두 번째 실험은 배치 크기를 키워 수렴이 빨라졌다.",
      "",
    );
    const anchors = [
      lineAnchor(base, 1, 1),
      lineAnchor(base, 3, 3),
      lineAnchor(base, 5, 5),
      lineAnchor(base, 7, 7),
      { ...lineAnchor(base, 5, 5), quote: "없는 구절" },
    ];
    const expected = reanchor(base, next, anchors);
    expect(expected.map(placed)).toEqual([
      ["resolved", "in_place", 1, 1],
      ["drifted", "not_found"],
      ["resolved", "relocated", 9, 9],
      ["resolved", "in_place", 5, 5],
      ["drifted", "quote_missing"],
    ]);
    expect(isolated.reanchor(base, next, anchors)).toEqual(expected);
    const edited = base.replace("82.5%였다.", "82.7%였다.");
    const editedAnchors = [lineAnchor(base, 3, 3)];
    expect(isolated.reanchor(base, edited, editedAnchors)).toEqual(
      reanchor(base, edited, editedAnchors),
    );
    expect(isolated.reanchor(base, edited, editedAnchors).map(placed)).toEqual([
      ["edited", "similar", 3, 3],
    ]);
    expect(isolated.lineAnchor(base, 3, 3)).toEqual(lineAnchor(base, 3, 3));
  });
});
