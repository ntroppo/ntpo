import type { ResearchStudyTargetSpec } from "@ntpo/contracts";
import { describe, expect, it } from "@effect/vitest";
import { DEFAULT_NEED, place, type PlacementCandidate } from "./placement.ts";

const target = (
  id: string,
  fields: Partial<ResearchStudyTargetSpec> = {},
): ResearchStudyTargetSpec => ({
  targetId: id,
  label: id,
  mode: "ssh",
  allowed: true,
  runtimes: ["sh"],
  data: ["local-workspace"],
  slots: 2,
  cpuMilli: 2000,
  ramBytes: 1073741824,
  wallMs: 30000,
  tier: 2,
  estimateMs: null,
  sshHost: "127.0.0.1",
  sshPort: null,
  enrollmentGeneration: 1,
  enrollmentDigest: "0".repeat(64),
  ...fields,
});

const queue: PlacementCandidate[] = [
  {
    target: target("local", { mode: "local", tier: 2, slots: 2, cpuMilli: 4000, estimateMs: 100 }),
    active: 1,
    studyActive: 1,
  },
  { target: target("gpu-box", { tier: 3, slots: 8, estimateMs: 300 }), active: 0, studyActive: 0 },
  {
    target: target("cpu-box", { tier: 1, slots: 4, estimateMs: 900, cpuMilli: 1500 }),
    active: 1,
    studyActive: 0,
  },
  { target: target("full-box", { tier: 1, slots: 1 }), active: 1, studyActive: 0 },
  {
    target: target("blocked", { allowed: false, tier: 1, slots: 16, estimateMs: 1 }),
    active: 0,
    studyActive: 0,
  },
];
const need = { ...DEFAULT_NEED, amount: 10, available: 100 };

describe("study placement", () => {
  it("chooses a different target for each policy on the same queue", () => {
    const fast = place("fast-result", queue, need, "en");
    const many = place("throughput-fairness", queue, need, "en");
    const saving = place("resource-saving", queue, need, "en");
    expect([fast.selected, many.selected, saving.selected]).toEqual([
      "local",
      "gpu-box",
      "cpu-box",
    ]);
    expect(fast.order).toEqual(["local", "gpu-box", "cpu-box"]);
    expect(many.order).toEqual(["gpu-box", "cpu-box", "local"]);
    expect(saving.order).toEqual(["cpu-box", "local", "gpu-box"]);
    expect(place("throughput-fairness", queue.slice(2), need, "en").selected).toBe("cpu-box");
    expect(place("fast-result", queue.slice(2), need, "en").selected).toBe("cpu-box");
    expect(new Set([fast.order.join(), many.order.join(), saving.order.join()]).size).toBe(3);
  });

  it("applies the same limits before any policy ranks targets", () => {
    for (const policy of ["fast-result", "throughput-fairness", "resource-saving"] as const) {
      const decision = place(policy, queue, need, "ko");
      expect(decision.order).not.toContain("blocked");
      expect(decision.order).not.toContain("full-box");
      expect(decision.considered.find((c) => c.targetId === "blocked")?.refusal).toBe("allowed");
      expect(decision.considered.find((c) => c.targetId === "full-box")?.refusal).toBe("slots");
      expect(decision.reason).toContain("제외");
    }
    const broke = place("resource-saving", queue, { ...need, amount: 500 }, "en");
    expect(broke.selected).toBeNull();
    expect(broke.reason).toContain("no eligible target");
    const heavy = place("fast-result", queue, { ...need, cpuMilli: 3000 }, "en");
    expect(heavy.order).toEqual(["local"]);
  });
});
