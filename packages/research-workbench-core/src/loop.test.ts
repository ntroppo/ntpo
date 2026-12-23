import { it, expect } from "vite-plus/test";
import {
  recentExecution,
  nextStageId,
  reviewOrbit,
  rankOrbits,
  defaultNodes,
  parseNodes,
  type ReviewSummary,
} from "./loop.ts";
const summary: ReviewSummary = {
  versionId: "v2",
  seq: 2,
  checkpointId: "",
  claimCount: 1,
  evidenceCount: 1,
  comparisonCount: 1,
  issues: [
    { kind: "unreviewed_claim", claimId: "new", versionId: "v2" },
    { kind: "counter_reply", claimId: "old", versionId: "v1", questionId: "q1" },
    { kind: "evidence_changed", claimId: "old", versionId: "v2" },
    {
      kind: "condition_mismatch",
      claimId: "new",
      versionId: "v2",
      comparisonId: "bad",
      detail: "깊이 비용",
    },
  ],
};
const project = {
  id: "p",
  name: "연구",
  sample: false,
  primary: false,
  updated: "2026-01-01",
  goal: "",
};
it("keeps actionable links in priority order across versions without counting a claim twice", () => {
  const o = reviewOrbit(project, summary);
  expect(o.intervention?.headline).toContain("깊이 비용");
  expect(o.intervention?.deepLink.comparisonId).toBe("bad");
  expect(o.other.map((x) => x.kind)).toEqual([
    "evidence_changed",
    "counter_reply",
    "unreviewed_claim",
  ]);
  expect(o.other[1]?.deepLink).toMatchObject({ questionId: "q1", versionId: "v1" });
  expect(o.reviewCount).toBe(2);
  expect(o.nodes.find((n) => n.id === o.activeNodeId)?.status).toBe("attention");
  const resting = reviewOrbit(
    { ...project, primary: true },
    { ...summary, issues: [], checkpointId: "submission" },
  );
  expect(resting.orbitState).toBe("resting");
  expect([resting, o].sort(rankOrbits)[0]).toBe(o);
});
it("does not silently unlink required steps or accept duplicates", () => {
  expect(parseNodes([...defaultNodes, defaultNodes[0]])).toBeNull();
  expect(parseNodes(defaultNodes.slice(0, 2))).toBeNull();
  expect(
    parseNodes([...defaultNodes, { id: "extra", label: "재확인", bind: "custom" }]),
  ).toHaveLength(5);
});

it("expires the running indication after five minutes and excludes future or missing timestamps", () => {
  expect(recentExecution(100, 300100)).toBe(true);
  expect(recentExecution(100, 300101)).toBe(false);
  expect(recentExecution(101, 100)).toBe(false);
  expect(recentExecution(undefined, 100)).toBe(false);
});
it("does not reuse a custom stage id or append beyond the stage limit", () => {
  const draft = [...defaultNodes, ...["extra-1", "custom", "extra-3"].map((id) => ({ id }))];
  expect(nextStageId(draft)).toBe("extra-2");
  expect(nextStageId([...draft, { id: "extra-2" }])).toBeNull();
});
