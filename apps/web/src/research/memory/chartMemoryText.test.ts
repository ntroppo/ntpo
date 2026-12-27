import { expect, it } from "vite-plus/test";

import { chartMemoryText } from "./chartMemoryText";
import { extractMemoryDraftFromMessage } from "./experimentMemoryModel";

const draftOf = (spec: Parameters<typeof chartMemoryText>[0]) =>
  extractMemoryDraftFromMessage(chartMemoryText(spec, true) ?? "");

it("turns a comparison into a draft with every measured change in the result", () => {
  expect(
    draftOf({
      kind: "compare",
      title: "KV 캐시 적용",
      items: [
        { label: "p95 지연", before: "142ms", after: "61ms", delta: "-57%" },
        { label: "정확도", before: "91.8%", after: "92.3%" },
      ],
      summary: "지연 시간이 감소했어요.",
    }),
  ).toEqual({
    title: "KV 캐시 적용",
    verdict: "success",
    doNotRetry: false,
    result: "p95 지연 142ms → 61ms (-57%), 정확도 91.8% → 92.3%. 지연 시간이 감소했어요.",
  });
});

it("records a job once it stops, and not while it runs", () => {
  const job = {
    kind: "monitor",
    title: "ResNet-50 학습",
    metrics: [{ label: "정확도", value: "76.1%" }],
    loss: [2.31, 0.92],
  } as const;
  expect(chartMemoryText({ ...job, status: "running" }, true)).toBeNull();
  expect(draftOf({ ...job, status: "completed" })).toMatchObject({
    title: "ResNet-50 학습",
    result: "정확도 76.1%, Loss 2.31 → 0.92",
  });
});

it("records where each line starts and ends, skipping gaps, with the chart's scope", () => {
  const spec = {
    kind: "line",
    title: "eval_metrics.csv",
    subtitle: "처음 200행 기준 · 값 380개 중 95개 표시",
    unit: "%",
    labels: ["1", "2", "3", "4"],
    series: [
      { name: "accuracy", values: [null, 80, 85, 88] },
      { name: "error", values: [0, 3, 4, null] },
      { name: "once", values: [null, 5, null, null] },
      { name: "empty", values: [null, null, null, null] },
    ],
  } as const;
  expect(draftOf(spec)).toEqual({
    title: "eval_metrics.csv",
    verdict: "hold",
    doNotRetry: false,
    result:
      "accuracy 80% → 88% (+10.0%), error 0% → 4%, once 5%. 처음 200행 기준 · 값 380개 중 95개 표시",
  });
  expect(chartMemoryText({ ...spec, series: spec.series.slice(3) }, true)).toBeNull();
});

it("records the first five bars with their change from the baseline", () => {
  const items = Array.from({ length: 7 }, (_, index) => ({ label: `run ${index}`, value: index }));
  expect(
    chartMemoryText(
      {
        kind: "bar",
        title: "Latency",
        subtitle: "p95",
        unit: "ms",
        items: [{ label: "base", value: 61, baseline: 142 }, ...items],
      },
      false,
    ),
  ).toBe(
    "# Latency\nResult: base 61ms (-57.0%), run 0 0ms, run 1 1ms, run 2 2ms, run 3 3ms and 3 more. p95",
  );
  expect(chartMemoryText({ kind: "bar", items: [] }, true)).toBeNull();
});

it("leaves values out before the scope when a draft cannot hold both", () => {
  const scope = "처음 200행 기준 · 값 1,200개 중 300개 표시";
  const series = Array.from({ length: 6 }, (_, index) => ({
    name: `${"validation_metric_".repeat(3)}${index}`,
    values: [1, 2],
  }));
  const { result } = draftOf({ kind: "line", subtitle: scope, labels: ["1", "2"], series }) ?? {};
  expect(result).toMatch(/ 외 4개\. 처음 200행/);
  expect(result?.endsWith(scope)).toBe(true);
});
