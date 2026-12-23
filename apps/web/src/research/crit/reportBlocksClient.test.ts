import { expect, it } from "vite-plus/test";

import { computeReportBlocks, lineOnlyBlocks } from "./reportBlocksClient";

it("falls back to one block per line without blocking when no worker exists", async () => {
  const markdown = "# 결과\r\n\r\n본문\n";
  const result = await computeReportBlocks("e".repeat(64), markdown);
  expect(result).toEqual({ ok: true, blocks: lineOnlyBlocks(markdown) });
  expect(lineOnlyBlocks(markdown).map((block) => [block.lineStart, block.empty])).toEqual([
    [1, false],
    [2, true],
    [3, false],
    [4, true],
  ]);
});
