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
