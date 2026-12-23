import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";

import {
  ResearchCompass,
  ResearchDecisionBlockBody,
  ResearchDecisionCard,
  ResearchDecisionOptions,
  ResearchLockRule,
  ResearchLockedDecision,
  ResearchObservedEvidence,
  researchApprovalChoiceForKey,
} from "./research.ts";
import { ResearchGateCheck, ResearchGateSubject } from "./researchGate.ts";
import {
  ResearchQuestionV2,
  ResearchQuestionV2Options,
  ResearchStudySetupInput,
} from "./researchStudyFlow.ts";
import { ResearchCommentPlacement, ResearchReviewRound } from "./researchReview.ts";
import {
  ResearchCardFromAgentMessageResult,
  ResearchDecisionWithdrawInput,
  ResearchGateOverrideConfirmInput,
  ResearchReviewCommentAddInput,
} from "./researchRpc.ts";

const decodeResearchCardFromAgentMessageResult = Schema.decodeUnknownSync(
  ResearchCardFromAgentMessageResult,
);
const decodeResearchCommentPlacement = Schema.decodeUnknownSync(ResearchCommentPlacement);
const decodeResearchCompass = Schema.decodeUnknownSync(ResearchCompass);
const decodeResearchDecisionBlockBody = Schema.decodeUnknownSync(ResearchDecisionBlockBody);
const decodeResearchDecisionCard = Schema.decodeUnknownSync(ResearchDecisionCard);
const decodeResearchDecisionOptions = Schema.decodeUnknownSync(ResearchDecisionOptions);
const decodeResearchDecisionWithdrawInput = Schema.decodeUnknownSync(ResearchDecisionWithdrawInput);
const decodeResearchGateOverrideConfirmInput = Schema.decodeUnknownSync(
  ResearchGateOverrideConfirmInput,
);
const decodeResearchGateSubject = Schema.decodeUnknownSync(ResearchGateSubject);
const decodeResearchLockRule = Schema.decodeUnknownSync(ResearchLockRule);
const decodeResearchLockedDecision = Schema.decodeUnknownSync(ResearchLockedDecision);
const decodeResearchObservedEvidence = Schema.decodeUnknownSync(ResearchObservedEvidence);
const decodeResearchReviewCommentAddInput = Schema.decodeUnknownSync(ResearchReviewCommentAddInput);
const decodeResearchReviewRound = Schema.decodeUnknownSync(ResearchReviewRound);

const option = (id: string, recommended = false) => ({
  id,
  label: `Option ${id}`,
  rationale: "근거가 있는 선택",
  cost: "2h",
  recommended,
  evidenceRef: null,
});

const userCard = {
  id: "rcard_1",
  projectId: "project-1",
  threadId: null,
  kind: "question",
  question: "어떤 데이터셋으로 비교할까?",
  options: [option("a", true), option("b")],
  status: "open",
  inbox: "active",
  lockedDecisionId: null,
  createdAt: "2026-12-05T00:00:00.000Z",
  updatedAt: "2026-12-05T00:00:00.000Z",
  author: "user",
};

const roundTrip = <S extends Schema.Codec<unknown, unknown, never, never>>(
  schema: S,
  value: unknown,
) => Schema.encodeSync(schema)(Schema.decodeUnknownSync(schema)(value));

describe("research contracts", () => {
  it("round-trips a user card and an agent proposal as distinct card authors", () => {
    expect(roundTrip(ResearchDecisionCard, userCard)).toEqual(userCard);
    const agent = {
      ...userCard,
      threadId: "thread-1",
      author: "agent",
      source: { threadId: "thread-1", messageId: "message-1", blockSha256: "a".repeat(64) },
    };
    expect(roundTrip(ResearchDecisionCard, agent)).toEqual(agent);
    expect(() => decodeResearchDecisionCard({ ...userCard, author: "agent" })).toThrow();
  });

  it("rejects option sets with more than three options, duplicate ids or two recommendations", () => {
    expect(decodeResearchDecisionOptions([option("a"), option("b"), option("c")])).toHaveLength(3);
    expect(() =>
      decodeResearchDecisionOptions([option("a"), option("b"), option("c"), option("d")]),
    ).toThrow();
    expect(() => decodeResearchDecisionOptions([option("a"), option("a")])).toThrow();
    expect(() => decodeResearchDecisionOptions([option("a", true), option("b", true)])).toThrow();
    expect(() => decodeResearchDecisionOptions([])).toThrow();
  });

  it("keeps observed evidence, agent proposals and locked user decisions apart", () => {
    const evidence = {
      kind: "observed",
      id: "rev_1",
      projectId: "project-1",
      threadId: "thread-1",
      source: {
        type: "thread_run",
        threadId: "thread-1",
        runId: "run-1",
        runStatus: "completed",
        outcome: "succeeded",
        reportedAt: null,
        summary: null,
        commits: [],
        branch: null,
      },
      note: "",
      recordedAt: "2026-12-05T00:00:00.000Z",
    };
    expect(roundTrip(ResearchObservedEvidence, evidence)).toEqual(evidence);
    expect(() => decodeResearchObservedEvidence({ ...evidence, kind: "user_decision" })).toThrow();
    const decision = {
      kind: "user_decision",
      id: "rd_1",
      projectId: "project-1",
      cardId: null,
      threadId: null,
      question: "기준 모델",
      choice: { optionId: null, label: "baseline-v2", rationale: "", proposedBy: "user" },
      rules: [{ kind: "protected_path", glob: "data/raw/**", forbid: ["write", "delete"] }],
      status: "locked",
      lockedAt: "2026-12-05T00:00:00.000Z",
      withdrawnAt: null,
    };
    expect(roundTrip(ResearchLockedDecision, decision)).toEqual(decision);
    expect(() => decodeResearchLockedDecision({ ...decision, kind: "agent_proposal" })).toThrow();
  });

  it("rejects malformed lock rules and compass payloads", () => {
    expect(decodeResearchLockRule({ kind: "parameter", flag: "--seed", equals: "3" })).toEqual({
      kind: "parameter",
      flag: "--seed",
      equals: "3",
    });
    expect(() =>
      decodeResearchLockRule({ kind: "parameter", flag: "seed", equals: "3" }),
    ).toThrow();
    expect(() =>
      decodeResearchLockRule({ kind: "protected_path", glob: "a/**", forbid: [] }),
    ).toThrow();
    expect(() => decodeResearchLockRule({ kind: "regex", pattern: ".*" })).toThrow();
    expect(() =>
      decodeResearchCompass({
        projectId: "p",
        revision: -1,
        goal: "",
        constraints: [],
        lockedDecisions: [],
        directionContextEnabled: false,
        updatedAt: null,
      }),
    ).toThrow();
  });

  it("decodes agent decision blocks strictly", () => {
    const body = {
      version: 1,
      kind: "proposal",
      question: "다음 실험?",
      options: [{ id: "a", label: "A" }],
    };
    expect(decodeResearchDecisionBlockBody(body)).toEqual(body);
    expect(() => decodeResearchDecisionBlockBody({ ...body, version: 2 })).toThrow();
    expect(() => decodeResearchDecisionBlockBody({ ...body, kind: "approval" })).toThrow();
    expect(() =>
      decodeResearchDecisionBlockBody({
        ...body,
        options: [
          { id: "a", label: "A" },
          { id: "a", label: "B" },
        ],
      }),
    ).toThrow();
    expect(
      decodeResearchCardFromAgentMessageResult({
        type: "plain_text",
        text: "그냥 문장",
        reason: "no_block",
      }),
    ).toEqual({ type: "plain_text", text: "그냥 문장", reason: "no_block" });
  });

  it("maps approval keys only to allow and deny", () => {
    expect(researchApprovalChoiceForKey(1)).toBe("allow");
    expect(researchApprovalChoiceForKey(2)).toBe("deny");
    expect(researchApprovalChoiceForKey(3)).toBeNull();
  });

  it("requires explicit confirmations on withdraw and override inputs", () => {
    expect(() =>
      decodeResearchDecisionWithdrawInput({
        decisionId: "rd_1",
        confirm: false,
      }),
    ).toThrow();
    expect(() =>
      decodeResearchGateOverrideConfirmInput({
        checkId: "rgate_1",
        confirmationId: "",
        reason: "known exception",
      }),
    ).toThrow();
  });

  it("round-trips gate checks and rejects unknown subjects", () => {
    const check = {
      id: "rgate_1",
      projectId: "project-1",
      threadId: null,
      subject: { type: "command", command: "python train.py --seed 3" },
      subjectSha256: "b".repeat(64),
      compassRevision: 2,
      verdict: "conflict",
      findings: [
        {
          decisionId: "rd_1",
          ruleIndex: 0,
          result: "conflict",
          basis: "command_flag",
          detail: "--seed must be 1",
        },
      ],
      state: "overridden",
      confirmationId: null,
      overrideRequestedAt: "2026-12-05T00:00:00.000Z",
      override: { confirmedAt: "2026-12-05T00:01:00.000Z", reason: "seed sweep" },
      checkedAt: "2026-12-05T00:00:00.000Z",
    };
    expect(roundTrip(ResearchGateCheck, check)).toEqual(check);
    expect(() => decodeResearchGateSubject({ type: "shell", command: "ls" })).toThrow();
  });

  it("round-trips review placements and round labels and rejects malformed comments", () => {
    const drifted = {
      status: "drifted",
      reason: "quote_missing",
      round: 2,
      version: 3,
      predicted: { lineStart: 5, lineEnd: 5 },
    };
    expect(decodeResearchCommentPlacement(drifted)).toEqual(drifted);
    expect(() => decodeResearchCommentPlacement({ ...drifted, status: "recoverable" })).toThrow();
    expect(() =>
      decodeResearchReviewRound({
        round: 1,
        label: "round-1",
        version: 1,
        state: "open",
        openedAt: "2026-12-05T00:00:00.000Z",
        closedAt: null,
      }),
    ).toThrow();
    expect(() =>
      decodeResearchReviewCommentAddInput({
        reportId: "rreport_1",
        expectedRound: 1,
        lineStart: 0,
        lineEnd: 1,
        body: "x",
      }),
    ).toThrow();
  });

  it("enforces 2-4 options on ResearchQuestionV2 while preserving legacy 1-3 card limits", () => {
    const decodeV2Options = Schema.decodeUnknownSync(ResearchQuestionV2Options);
    const decodeV2Question = Schema.decodeUnknownSync(ResearchQuestionV2);
    const decodeSetup = Schema.decodeUnknownSync(ResearchStudySetupInput);
    const v2Option = (id: string, recommended = false) => ({
      id,
      label: `Plan ${id}`,
      rationale: "근거 설명",
      resourceImpact: "10 cpu_ms",
      uncertainty: "샘플 수 제한",
      recommended,
      evidenceRef: null,
      purpose: "exploration" as const,
      amount: 10,
      targetId: "local-machine",
      commandOverride: null,
      conditionLabel: `condition-${id}`,
    });
    expect(decodeV2Options([v2Option("o1", true), v2Option("o2")])).toHaveLength(2);
    expect(
      decodeV2Options([v2Option("o1", true), v2Option("o2"), v2Option("o3"), v2Option("o4")]),
    ).toHaveLength(4);
    expect(() => decodeV2Options([v2Option("o1")])).toThrow();
    expect(() =>
      decodeV2Options([
        v2Option("o1"),
        v2Option("o2"),
        v2Option("o3"),
        v2Option("o4"),
        v2Option("o5"),
      ]),
    ).toThrow();
    expect(() => decodeV2Options([v2Option("o1", true), v2Option("o2", true)])).toThrow();
    expect(() => decodeV2Options([v2Option("o1"), v2Option("o1")])).toThrow();
    const quick = { ...v2Option("o2"), samplesOverride: 1, skipFollowUp: true };
    expect(decodeV2Options([v2Option("o1", true), quick])[1]).toEqual(quick);
    expect(() =>
      decodeV2Options([v2Option("o1", true), { ...v2Option("o2"), samplesOverride: 21 }]),
    ).toThrow();
    expect(decodeResearchDecisionOptions([option("a")])).toHaveLength(1);
    const q2 = {
      id: "q2_1",
      studyId: "study_1",
      projectId: "project-1",
      authorityId: "allocation_1",
      kind: "plan_approval",
      question: "이 계획으로 실험을 시작할까요?",
      summary: "로컬 장비에서 기준선과 비교 조건을 실행합니다.",
      options: [v2Option("o1", true), v2Option("o2"), v2Option("o3"), v2Option("o4")],
      status: "open",
      chosenOptionId: null,
      freeTextAnswer: null,
      challengeId: null,
      proposalDigest: null,
      grantId: null,
      reservedAmount: null,
      createdAt: 1000,
      updatedAt: 1000,
    };
    expect(roundTrip(ResearchQuestionV2, q2)).toEqual(q2);
    expect(
      decodeSetup({
        projectId: "project-1",
        hypothesis: "인덱스 조회가 더 빠르다",
        metric: "median_ms",
        metricUnit: "ms",
        metricDirection: "lower_is_better",
        baselineCommand: "node baseline.mjs",
        experimentCommand: "node indexed.mjs",
        targets: [{ targetId: "local-machine", label: "Local", mode: "local", allowed: true }],
        budgetUnit: "cpu_ms",
        budgetCeiling: 100,
        expiryMinutes: 60,
        policy: "fast-result",
        coordinatorMode: "local",
      }).budgetCeiling,
    ).toBe(100);
    expect(decodeV2Question(q2).options).toHaveLength(4);
  });
});
