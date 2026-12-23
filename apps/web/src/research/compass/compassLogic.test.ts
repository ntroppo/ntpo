import { describe, expect, it } from "vite-plus/test";

import { compassFixture, decisionFixture, directionPreviewFixture } from "../fixtures.testkit";
import { canEnableDirection, parseConstraints, pinnedDecisions } from "./compassLogic";

describe("compass logic", () => {
  it("reads one constraint per line and drops blank lines", () => {
    expect(parseConstraints(" GPU 4h \n\n데이터셋 v2\r\n")).toEqual({
      ok: true,
      constraints: ["GPU 4h", "데이터셋 v2"],
    });
    expect(parseConstraints(Array.from({ length: 33 }, (_, i) => `c${i}`).join("\n"))).toEqual({
      ok: false,
      problem: "too_many",
    });
    expect(parseConstraints("x".repeat(501))).toEqual({ ok: false, problem: "too_long" });
  });

  it("pins the newest locked decisions and counts the rest", () => {
    const decisions = Array.from({ length: 6 }, (_, i) =>
      decisionFixture({
        id: `rd_${i}`,
        choice: { optionId: null, label: `결정 ${i}`, rationale: "", proposedBy: "user" },
      }),
    );
    const pinned = pinnedDecisions(decisions, 4);
    expect(pinned.shown.map((decision) => decision.id)).toEqual(["rd_3", "rd_4", "rd_5"]);
    expect(pinned.hidden).toBe(3);
    expect(pinnedDecisions(decisions.slice(0, 2), 4)).toEqual({
      shown: decisions.slice(0, 2),
      hidden: 0,
    });
  });

  it("enables the direction opt-in only after the current payload was opened", () => {
    const compass = compassFixture({ revision: 3, directionContextEnabled: false });
    const current = directionPreviewFixture({ compassRevision: 3 });
    const stale = directionPreviewFixture({ compassRevision: 2 });
    expect(canEnableDirection({ compass, preview: current, previewSeen: false })).toBe(false);
    expect(canEnableDirection({ compass, preview: stale, previewSeen: true })).toBe(false);
    expect(canEnableDirection({ compass, preview: current, previewSeen: true })).toBe(true);
  });

  it("always lets a person turn the opt-in back off", () => {
    const compass = compassFixture({ directionContextEnabled: true });
    expect(canEnableDirection({ compass, preview: null, previewSeen: false })).toBe(true);
  });
});
