import {
  CLIENT_GUARDED_RPC_SCOPES,
  EnvironmentAuthorizationError,
  RESEARCH_WS_METHODS,
  ResearchError,
} from "@ntpo/contracts";
import { describe, expect, it } from "vite-plus/test";

import { classifyResearchFailure, findResearchReason, isResearchReason } from "./client";
import { RESEARCH_METHOD_NAMES } from "./fixtures.testkit";

describe("research failure classification", () => {
  it("keeps a ResearchError's reason and message apart from authorization failures", () => {
    const failure = classifyResearchFailure(
      new ResearchError({ reason: "revision_conflict", message: "stale revision 3" }),
    );
    expect(failure).toEqual({
      kind: "research",
      reason: "revision_conflict",
      message: "stale revision 3",
    });
    expect(isResearchReason(failure, "revision_conflict")).toBe(true);
  });

  it("reports a missing scope as an authorization failure, never as a research reason", () => {
    const failure = classifyResearchFailure(
      new EnvironmentAuthorizationError({
        message: "This connection requires orchestration:operate.",
        requiredScope: "orchestration:operate",
      }),
    );
    expect(failure).toEqual({
      kind: "authorization",
      message: "This connection requires orchestration:operate.",
      scope: "orchestration:operate",
    });
    expect(isResearchReason(failure, "invalid")).toBe(false);
  });

  it("finds the research reason in the cause chain of an ordinary dispatch error", () => {
    const dispatchError = {
      _tag: "OrchestrationDispatchCommandError",
      message: "Command rejected",
      cause: { cause: new ResearchError({ reason: "confirmation_required", message: "proof" }) },
    };
    expect(findResearchReason(dispatchError)).toBe("confirmation_required");
    expect(classifyResearchFailure(dispatchError)).toMatchObject({
      kind: "research",
      reason: "confirmation_required",
    });
  });

  it("treats transport errors and unknown reasons as unavailable", () => {
    expect(classifyResearchFailure(new Error("socket closed"))).toEqual({
      kind: "unavailable",
      message: "socket closed",
    });
    expect(findResearchReason({ _tag: "ResearchError", reason: "made_up" })).toBeNull();
  });

  it("stops on cyclic cause chains", () => {
    const loop: Record<string, unknown> = { _tag: "Wrapper" };
    loop["cause"] = loop;
    expect(findResearchReason(loop)).toBeNull();
  });
});

describe("research method coverage", () => {
  it("covers exactly the listed research RPCs, each guarded by a client scope", () => {
    expect(RESEARCH_METHOD_NAMES).toEqual([
      "compassGet",
      "compassUpdate",
      "directionContextSet",
      "directionContextPreview",
      "decisionLock",
      "decisionWithdraw",
      "cardCreate",
      "cardFromAgentMessage",
      "cardSelect",
      "inboxList",
      "inboxSetState",
      "evidenceLinkRun",
      "evidenceList",
      "threadContext",
      "reportPublish",
      "reportList",
      "reportRead",
      "memorySearch",
      "reportSearch",
      "reviewFeedbackPreview",
      "reviewFeedbackDispatch",
      "reviewFeedbackHistory",
      "directionInjectionHistory",
      "approvalGateGet",
      "reviewGet",
      "reviewCommentAdd",
      "reviewCommentSetState",
      "reviewRoundStart",
      "gateCheck",
      "gateOverrideRequest",
      "gateOverrideConfirm",
      "studyConfigure",
      "masterModels",
      "masterReview",
      "independentReviewRun",
      "masterFollowup",
      "studyInterviewStep",
      "studyStateGet",
      "studyEntryAdd",
      "studyReviewStart",
      "studyAutoReviewSet",
      "questionV2Answer",
      "studyPolicySet",
      "studyCoordinatorSet",
      "studyRunCancel",
      "studyTick",
      "studyTargetPreflight",
      "workspaceStateGet",
      "workspaceStateSet",
    ]);
    for (const tag of Object.values(RESEARCH_WS_METHODS)) {
      expect(Object.hasOwn(CLIENT_GUARDED_RPC_SCOPES, tag), tag).toBe(true);
    }
  });
});
