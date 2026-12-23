import { describe, expect, it } from "vite-plus/test";

import { gateCheckFixture } from "../fixtures.testkit";
import { researchMessages } from "../i18n";
import {
  allowBlocked,
  approvalChoiceForKey,
  gateVerdictKind,
  gateVerdictLabel,
  overrideStep,
  validateOverrideReason,
} from "./approvalGate";

describe("native approval gate", () => {
  it("labels a missing check and an unverified check as 미확인", () => {
    const text = researchMessages("ko");
    expect(gateVerdictLabel(text, gateVerdictKind(null))).toBe("미확인");
    expect(
      gateVerdictLabel(
        text,
        gateVerdictKind(gateCheckFixture({ verdict: "unverified", findings: [] })),
      ),
    ).toBe("미확인");
    expect(
      gateVerdictLabel(
        text,
        gateVerdictKind(gateCheckFixture({ verdict: "aligned", findings: [] })),
      ),
    ).toBe("정렬됨");
    expect(gateVerdictLabel(text, gateVerdictKind(gateCheckFixture()))).toBe("충돌");
  });

  it("blocks Allow on a conflict until the two-step override is confirmed", () => {
    const conflict = gateCheckFixture();
    const requested = gateCheckFixture({
      state: "awaiting_second_confirmation",
      confirmationId: "rconfirm_1",
      overrideRequestedAt: "2026-12-05T03:00:00.000Z",
    });
    const overridden = gateCheckFixture({
      state: "overridden",
      confirmationId: "rconfirm_1",
      override: { confirmedAt: "2026-12-05T03:01:00.000Z", reason: "v3 비교 실험" },
    });
    expect([allowBlocked(conflict), overrideStep(conflict)]).toEqual([true, "request"]);
    expect([allowBlocked(requested), overrideStep(requested)]).toEqual([true, "reason"]);
    expect([allowBlocked(overridden), overrideStep(overridden)]).toEqual([false, "done"]);
    expect(allowBlocked(null)).toBe(false);
    expect(allowBlocked(gateCheckFixture({ verdict: "unverified", findings: [] }))).toBe(false);
  });

  it("requires a trimmed, non-empty reason of at most 2000 characters", () => {
    expect(validateOverrideReason("   ")).toEqual({ ok: false, problem: "empty" });
    expect(validateOverrideReason(` ${"가".repeat(2000)} `)).toEqual({
      ok: true,
      reason: "가".repeat(2000),
    });
    expect(validateOverrideReason("가".repeat(2001))).toEqual({ ok: false, problem: "too_long" });
  });

  it("keeps native requests to 1 Allow and 2 Deny, with no hold key", () => {
    expect(approvalChoiceForKey("1")).toBe("allow");
    expect(approvalChoiceForKey("2")).toBe("deny");
    expect(approvalChoiceForKey("3")).toBeNull();
    expect(approvalChoiceForKey("h")).toBeNull();
  });
});
