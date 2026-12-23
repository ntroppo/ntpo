import { describe, expect, it } from "vite-plus/test";

import { parseResearchDecisionBlock } from "./researchDecisionBlock.ts";

const block = (json: string, fence = "```") => `${fence}ntpo-decision\n${json}\n${fence}`;
const body = {
  version: 1,
  kind: "proposal",
  question: "다음 실험은?",
  options: [
    {
      id: "a",
      label: "seed 3–6만 실행",
      rationale: "비용 절감",
      cost: "2 GPU·h",
      recommended: true,
    },
    { id: "b", label: "전체 재실행" },
  ],
};

describe("agent decision block", () => {
  it("parses one strict block and keeps the exact block text", () => {
    const text = `실험 결과를 정리했다.\n\n${block(JSON.stringify(body))}\n\n끝.`;
    const parsed = parseResearchDecisionBlock(text);
    expect(parsed.type).toBe("decision");
    if (parsed.type !== "decision") return;
    expect(parsed.body).toEqual(body);
    expect(parsed.blockText).toBe(block(JSON.stringify(body)));
  });

  it("accepts CRLF and tilde fences", () => {
    const text = block(JSON.stringify(body), "~~~").replace(/\n/g, "\r\n");
    expect(parseResearchDecisionBlock(text).type).toBe("decision");
  });

  it("degrades every malformed block to plain text with the reason", () => {
    const reasons = [
      ["그냥 답변입니다.", "no_block"],
      [`${block(JSON.stringify(body))}\n${block(JSON.stringify(body))}`, "multiple_blocks"],
      [block("{not json"), "invalid_json"],
      [block(JSON.stringify({ ...body, version: 2 })), "invalid"],
      [block(JSON.stringify({ ...body, kind: "approval" })), "invalid"],
      [block(JSON.stringify({ ...body, extra: true })), "invalid"],
      [
        block(
          JSON.stringify({
            ...body,
            options: [...body.options, { id: "c", label: "c" }, { id: "d", label: "d" }],
          }),
        ),
        "invalid",
      ],
      [block(JSON.stringify({ ...body, question: "x".repeat(9000) })), "too_large"],
      ["```ntpo-decision\n{}", "invalid"],
    ] as const;
    for (const [text, reason] of reasons)
      expect(parseResearchDecisionBlock(text)).toEqual({ type: "plain_text", text, reason });
  });
});
