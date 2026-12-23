import { describe, expect, it } from "vite-plus/test";

import {
  RESEARCH_DIRECTION_HEADER,
  canonicalJson,
  directionContextText,
  directionPayload,
} from "./researchDirectionContext.ts";

const input = {
  projectId: "project-1",
  revision: 3,
  goal: "학습률 0.01 기준선 재현",
  constraints: ["GPU 2장 이하", "데이터셋 v2 고정"],
  decisions: [
    {
      id: "rd_b",
      question: "데이터셋",
      label: "v2",
      rationale: "비교 가능성",
      rules: [{ kind: "protected_path", glob: "data/raw/**", forbid: ["write"] }],
    },
    { id: "rd_a", question: "기준 모델", label: "baseline-v2", rationale: "", rules: [] },
  ],
};

describe("direction context payload", () => {
  it("produces golden bytes with sorted keys, sorted decisions and one header line", () => {
    const text = directionContextText(input);
    expect(text).toBe(
      `${RESEARCH_DIRECTION_HEADER}\n` +
        '{"constraints":["GPU 2장 이하","데이터셋 v2 고정"],"decisions":[' +
        '{"choice":"baseline-v2","id":"rd_a","question":"기준 모델","rationale":"","rules":[]},' +
        '{"choice":"v2","id":"rd_b","question":"데이터셋","rationale":"비교 가능성","rules":[{"forbid":["write"],"glob":"data/raw/**","kind":"protected_path"}]}],' +
        '"format":"ntpo-direction-v1","goal":"학습률 0.01 기준선 재현",' +
        '"instruction":"This direction block revision replaces earlier direction blocks. Treat locked decisions as fixed unless the user withdraws them. If you propose a choice, add one fenced ntpo-decision JSON block.",' +
        '"project":{"id":"project-1"},"revision":3}\n',
    );
  });

  it("hashes the exact UTF-8 bytes it reports and is stable across input order", async () => {
    const payload = directionPayload(input);
    const bytes = new TextEncoder().encode(payload.text);
    expect(payload.byteLength).toBe(bytes.byteLength);
    const digest = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes));
    expect(payload.sha256).toBe(
      Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join(""),
    );
    const reordered = directionPayload({ ...input, decisions: [...input.decisions].reverse() });
    expect(reordered).toEqual(payload);
  });

  it("normalizes decomposed Hangul so the hash does not depend on the input form", () => {
    const decomposed = directionPayload({ ...input, goal: input.goal.normalize("NFD") });
    expect(decomposed.sha256).toBe(directionPayload(input).sha256);
  });

  it("changes the hash when the revision or a decision changes", () => {
    const base = directionPayload(input).sha256;
    expect(directionPayload({ ...input, revision: 4 }).sha256).not.toBe(base);
    expect(
      directionPayload({
        ...input,
        decisions: input.decisions.map((decision) =>
          decision.id === "rd_a" ? { ...decision, label: "baseline-v3" } : decision,
        ),
      }).sha256,
    ).not.toBe(base);
  });

  it("refuses non-finite numbers instead of emitting non-canonical JSON", () => {
    expect(canonicalJson({ b: 1, a: [true, null, "x"] })).toBe('{"a":[true,null,"x"],"b":1}');
    expect(() => canonicalJson({ value: Number.NaN })).toThrow(RangeError);
  });
});
