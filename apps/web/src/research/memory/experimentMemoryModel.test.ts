import { describe, expect, it } from "vite-plus/test";

import {
  computeExperimentMemoryContentHash,
  type ExperimentMemoryEntry,
  extractMemoryDraftFromMessage,
  formatExperimentMemoryMarkdown,
  formatExperimentMemoryPromptBlock,
  parseExperimentMemoryMarker,
  selectContextLessons,
} from "./experimentMemoryModel";

const entry = (
  id: string,
  day: number,
  fields: Partial<ExperimentMemoryEntry> = {},
): ExperimentMemoryEntry => ({
  id,
  projectKey: "project",
  verdict: "failure",
  doNotRetry: false,
  title: id,
  createdAt: `2026-01-${String(day).padStart(2, "0")}T09:30:00.000Z`,
  ...fields,
});

describe("experiment memory file", () => {
  const entries = [
    entry("hold", 1, { verdict: "hold" }),
    entry("old failure", 2),
    entry("new failure", 3, {
      doNotRetry: true,
      title: "배치 *4배*",
      hypothesis: "처리량이\n늘어나요",
      change: "batch 32 → 128",
      result: "OOM",
      lesson: "메모리를 먼저 재요",
      serverLabel: "gpu-box",
    }),
    entry("success", 4, { verdict: "success" }),
  ];

  it("groups entries by verdict, newest first, with one line per field", () => {
    expect(formatExperimentMemoryMarkdown(entries, "demo")).toBe(`# 실험 메모리 · demo

ntpo에 저장한 실험 기록으로 만든 파일이에요. 직접 고친 내용은 다음에 저장할 때 덮어써요.

## 실패 기록 · 재시도 금지

- **배치 \\*4배\\*** (재시도 금지)
  - 가설: 처리량이 늘어나요
  - 변경: batch 32 → 128
  - 결과: OOM
  - 메모: 메모리를 먼저 재요
  - 서버: gpu-box
  - 시각: 2026-01-03 09:30 UTC

- **old failure**
  - 시각: 2026-01-02 09:30 UTC

## 채택된 성공

- **success**
  - 시각: 2026-01-04 09:30 UTC

## 보류 · 추가 확인

- **hold**
  - 시각: 2026-01-01 09:30 UTC
`);
  });

  it("hashes the exact UTF-8 body and keeps the marker outside that hash", async () => {
    expect(await computeExperimentMemoryContentHash("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    const body = formatExperimentMemoryMarkdown(entries);
    const sha256 = await computeExperimentMemoryContentHash(body);
    expect(await computeExperimentMemoryContentHash(body.trimEnd())).not.toBe(sha256);
    const marker = { projectId: "demo-1", sha256 };
    const markdown = formatExperimentMemoryMarkdown(entries, undefined, marker);
    expect(markdown).toBe(`${body}<!-- ntpo-experiment-log project=demo-1 sha256=${sha256} -->\n`);
    expect(parseExperimentMemoryMarker(markdown)).toEqual(marker);
    expect(parseExperimentMemoryMarker(body)).toBeNull();
    expect(parseExperimentMemoryMarker(markdown + "my notes")).toBeNull();
  });

  it("round trips unsafe project names inside one comment and rejects malformed markers", () => {
    const marker = { projectId: "실험 -->\n<script>% /", sha256: "a".repeat(64) };
    const markdown = formatExperimentMemoryMarkdown([], "demo", marker);
    expect(markdown.match(/-->/g)).toHaveLength(1);
    expect(markdown).not.toContain("<script>");
    expect(parseExperimentMemoryMarker(markdown)).toEqual(marker);
    expect(parseExperimentMemoryMarker(markdown.replace(marker.sha256, "abc"))).toBeNull();
    expect(parseExperimentMemoryMarker(markdown.replace(/project=\S+/, "project=%FF"))).toBeNull();
    expect(() =>
      formatExperimentMemoryMarkdown([], undefined, { ...marker, sha256: "-->" }),
    ).toThrow();
  });

  it("does not depend on the order entries arrive in", () => {
    expect(formatExperimentMemoryMarkdown(entries.toReversed())).toBe(
      formatExperimentMemoryMarkdown(entries),
    );
  });
});

describe("context lessons", () => {
  it("puts avoided failures first, then failures, successes and holds, newest first", () => {
    const entries = [
      entry("hold", 9, { verdict: "hold", doNotRetry: true }),
      entry("success", 8, { verdict: "success" }),
      entry("failure", 7),
      entry("avoid old", 1, { doNotRetry: true }),
      entry("avoid new", 2, { doNotRetry: true }),
    ];
    const ids = (selected: ReadonlyArray<ExperimentMemoryEntry>) => selected.map(({ id }) => id);
    expect(ids(selectContextLessons(entries))).toEqual([
      "avoid new",
      "avoid old",
      "failure",
      "success",
      "hold",
    ]);
    expect(ids(selectContextLessons(entries, { maxItems: 1 }))).toEqual(["avoid new"]);
  });

  it("keeps the prompt bullets within six entries and 1200 characters", () => {
    const short = Array.from({ length: 9 }, (_, index) => entry(`run ${index}`, index + 1));
    expect(selectContextLessons(short)).toHaveLength(6);

    const long = short.map((item) => ({ ...item, lesson: "길".repeat(5000) }));
    for (const ko of [true, false]) {
      const [, ...bullets] = formatExperimentMemoryPromptBlock(long, ko).split("\n");
      expect(bullets.length).toBeGreaterThan(1);
      expect(bullets.join("\n").length).toBeLessThanOrEqual(1200);
    }
  });

  it("states the hypothesis before what was changed and measured", () => {
    const tried = entry("warmup", 1, {
      hypothesis: "처리량이\n늘어나요",
      change: "batch 128",
      result: "OOM",
      lesson: "64 유지",
    });
    const bullet = (ko: boolean) => formatExperimentMemoryPromptBlock([tried], ko).split("\n")[1];
    expect(bullet(true)).toBe(
      "- [실패] warmup / 가설: 처리량이 늘어나요 / 변경: batch 128 / 결과: OOM / 메모: 64 유지",
    );
    expect(bullet(false)).toContain(" / Hypothesis: 처리량이 늘어나요 / Change: batch 128 / ");
  });

  it("is empty without entries", () => {
    expect(formatExperimentMemoryPromptBlock([], true)).toBe("");
  });
});

describe("memory draft from a chat message", () => {
  // Older reports and memory files label the note "교훈".
  it.each(["메모", "교훈"])("reads a structured failure report with a %s section", (label) => {
    expect(
      extractMemoryDraftFromMessage(
        [
          "## 배치 크기 **128** 실험",
          "",
          "학습을 3번 돌렸어요.",
          "- **결과:** 2 epoch에서 `OOM`으로 멈췄어요",
          "",
          `### ${label}`,
          "배치를 늘리기 전에 메모리를 재요.",
        ].join("\n"),
      ),
    ).toEqual({
      title: "배치 크기 128 실험",
      verdict: "failure",
      doNotRetry: true,
      result: "2 epoch에서 OOM으로 멈췄어요",
      lesson: "배치를 늘리기 전에 메모리를 재요.",
    });
  });

  it("falls back to the first line as title and the first measured line as result", () => {
    expect(
      extractMemoryDraftFromMessage(
        "Cache enabled.\n\nLooks good.\np95 improved from 40 to 20 ms.",
      ),
    ).toEqual({
      title: "Cache enabled.",
      verdict: "success",
      doNotRetry: false,
      result: "p95 improved from 40 to 20 ms.",
    });
  });

  it.each([
    ["학습이 crash로 끝났어요", "failure"],
    ["정확도가 향상됐지만 마지막에 실패했어요", "failure"],
    ["지연 시간이 30% 감소했어요", "success"],
    ["오류 없이 끝났고 속도가 개선됐어요", "success"],
    ["오류율이 3% 감소했어요", "success"],
    ["Finished with 0 errors, best score so far", "success"],
    ["The error rate improved", "success"],
    ["error 0.5 → 0.2 (-60.0%)", "hold"],
    ["오류 12 → 3", "hold"],
    ["Error 137", "failure"],
    ["속도가 개선되지 않았어요", "hold"],
    ["로그를 더 확인해 볼게요", "hold"],
    ["핸들러를 추가했어요\n```ts\ncatch (error) {}\n```", "hold"],
    ["로그예요\n```\nRuntimeError: CUDA out of memory\n```", "failure"],
  ])("judges %j as %s", (message, verdict) => {
    expect(extractMemoryDraftFromMessage(message)).toMatchObject({
      verdict,
      doNotRetry: verdict === "failure",
    });
  });

  it("returns null when there is nothing to save", () => {
    expect(extractMemoryDraftFromMessage(" \n---\n")).toBeNull();
  });
});
