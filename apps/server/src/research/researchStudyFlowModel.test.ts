import { assert, it } from "@effect/vitest";
import { parseRevisionRequest } from "./researchStudyFlowModel.ts";

it("reads sample, follow-up and budget changes from Korean and English change requests", () => {
  const cases = [
    ["5번 측정해 주세요", { samples: 5, skipFollowUp: false, budget: null }],
    ["use 5 samples", { samples: 5, skipFollowUp: false, budget: null }],
    ["run it 3x and skip follow-up", { samples: 3, skipFollowUp: true, budget: null }],
    ["후속 생략하고 예산 120000", { samples: null, skipFollowUp: true, budget: 120000 }],
    ["후속 탐색은 빼 주세요", { samples: null, skipFollowUp: true, budget: null }],
    ["budget 120,000 please", { samples: null, skipFollowUp: false, budget: 120000 }],
    ["switch to a hash map", { samples: null, skipFollowUp: false, budget: null }],
  ] as const;
  for (const [text, expected] of cases)
    assert.deepStrictEqual(parseRevisionRequest(text), expected, text);
});
