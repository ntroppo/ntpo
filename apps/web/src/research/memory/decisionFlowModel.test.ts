import { describe, expect, it } from "vite-plus/test";

import {
  buildDecisionFlowNodes,
  decisionDateText,
  decisionFlowSummaryText,
  decisionVerdictLabel,
  describeDecisionOutcome,
  summarizeDecisionFlow,
} from "./decisionFlowModel";
import type { ExperimentMemoryEntry } from "./experimentMemoryModel";

const entry = (patch: Partial<ExperimentMemoryEntry> = {}): ExperimentMemoryEntry => ({
  id: "a",
  projectKey: "mine",
  verdict: "success",
  doNotRetry: false,
  title: "KV 캐시 적용",
  createdAt: "2026-12-20T00:00:00.000Z",
  ...patch,
});

const describeEntry = (patch: Partial<ExperimentMemoryEntry>, ko = true) =>
  buildDecisionFlowNodes([entry(patch)]).map((node) => describeDecisionOutcome(node, ko))[0];

describe("buildDecisionFlowNodes", () => {
  it("numbers decisions from the oldest and breaks ties on id whatever the given order", () => {
    const entries = [
      entry({ id: "late", createdAt: "2026-12-22T00:00:00.000Z" }),
      entry({ id: "tie-b", createdAt: "2026-12-21T00:00:00.000Z" }),
      entry({ id: "tie-a", createdAt: "2026-12-21T00:00:00.000Z" }),
      entry({ id: "early" }),
    ];
    const order = (given: ReadonlyArray<ExperimentMemoryEntry>) =>
      buildDecisionFlowNodes(given).map(({ step, id }) => `${step} ${id}`);
    expect(order(entries)).toEqual(["1 early", "2 tie-a", "3 tie-b", "4 late"]);
    expect(order(entries.toReversed())).toEqual(order(entries));
  });

  it("trims the recorded text, falls back to the title and leaves blanks null", () => {
    expect(
      buildDecisionFlowNodes([
        entry({
          hypothesis: " 지연이 준다 ",
          change: " 캐시 켜기 ",
          result: " 61ms ",
          lesson: "  ",
        }),
        entry({ id: "b", hypothesis: " ", serverLabel: "gpu-a" }),
      ]),
    ).toMatchObject([
      {
        decision: "지연이 준다",
        action: "캐시 켜기",
        outcome: "61ms",
        note: null,
        serverLabel: null,
      },
      { decision: "KV 캐시 적용", action: null, outcome: null, note: null, serverLabel: "gpu-a" },
    ]);
  });
});

it("counts verdicts, retry blocks on failures only, and names the latest decision", () => {
  const summary = summarizeDecisionFlow([
    entry({ id: "new", title: "최근", createdAt: "2026-12-25T00:00:00.000Z", verdict: "hold" }),
    entry({ id: "x", verdict: "failure", doNotRetry: true }),
    entry({ id: "y", verdict: "failure" }),
    entry({ id: "z", doNotRetry: true }),
  ]);
  expect(summary).toEqual({
    total: 4,
    success: 1,
    failure: 2,
    hold: 1,
    doNotRetryCount: 1,
    latestTitle: "최근",
  });
  expect(decisionFlowSummaryText(summary, true)).toBe(
    "총 시도 4건 · 개선 1건 · 실패 기록 2건 · 보류 1건",
  );
  expect(decisionFlowSummaryText(summary, false)).toBe(
    "4 tried · 1 improved · 2 failures · 1 on hold",
  );
  expect(summarizeDecisionFlow([])).toMatchObject({ total: 0, latestTitle: null });
});

it("describes an outcome from the most complete record available", () => {
  const change = "batch 256 → 512";
  const result = "메모리 부족";
  const lesson = "256 유지";
  expect(describeEntry({ change, result, lesson })).toBe("batch 256 → 512 → 메모리 부족");
  expect(describeEntry({ result, lesson })).toBe(result);
  expect(describeEntry({ change, lesson })).toBe("batch 256 → 512 (결과 기록 대기)");
  expect(describeEntry({ change }, false)).toBe("batch 256 → 512 (awaiting result)");
  expect(describeEntry({ lesson })).toBe(lesson);
});

it.each([
  ["success", false, "성공으로 기록됨", "Recorded as a success"],
  ["failure", false, "실패 기록", "Recorded as a failure"],
  ["failure", true, "실패 기록 · 재시도 금지", "Recorded as a failure · do not retry"],
  ["hold", false, "보류 중", "On hold"],
] as const)("falls back to the verdict: %s, do not retry %s", (verdict, doNotRetry, ko, en) => {
  expect(describeEntry({ verdict, doNotRetry })).toBe(ko);
  expect(describeEntry({ verdict, doNotRetry }, false)).toBe(en);
});

it("labels verdicts in both languages", () => {
  const labels = (ko: boolean) =>
    (["success", "failure", "hold"] as const).map((verdict) => decisionVerdictLabel(verdict, ko));
  expect(labels(true)).toEqual(["개선", "실패 기록", "보류"]);
  expect(labels(false)).toEqual(["Improved", "Failure", "On hold"]);
});

it("leaves out a date it cannot read", () => {
  expect(decisionDateText("not a date", true)).toBeNull();
  expect(decisionDateText("2026-12-20T12:00:00.000Z", false)).toMatch(/2026/);
});
