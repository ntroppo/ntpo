import { expect, it } from "vite-plus/test";

import { computeReportBlocks } from "./reportBlocksClient";

it("splits a report into markdown blocks in a worker", async () => {
  const result = await computeReportBlocks(
    "d".repeat(64),
    "# 결과\n\n온도 4가 높아요.\n\n- 시드 3개\n- 겹침\n",
  );
  expect(result.ok).toBe(true);
  const blocks = result.ok ? result.blocks : [];
  expect(
    blocks.filter((block) => !block.empty).map((block) => [block.type, block.lineStart]),
  ).toEqual([
    ["heading", 1],
    ["paragraph", 3],
    ["list_item", 5],
    ["list_item", 6],
  ]);
  expect(blocks.every((block) => !block.fallback)).toBe(true);
});
