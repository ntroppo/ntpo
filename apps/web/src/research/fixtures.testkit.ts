import {
  ProjectId,
  RESEARCH_WS_METHODS,
  ResearchCompass,
  ResearchAgentProposal,
  ResearchDecisionCard,
  ResearchDirectionPreview,
  ResearchFeedbackDispatch,
  ResearchFeedbackPreview,
  ResearchGateCheck,
  ResearchLockedDecision,
  ResearchObservedEvidence,
  ResearchReportDocument,
  ResearchReview,
  ResearchThreadContext,
  ThreadId,
} from "@ntpo/contracts";
import * as Schema from "effect/Schema";

import type {
  ResearchClient,
  ResearchFailure,
  ResearchInput,
  ResearchMethod,
  ResearchOutput,
  ResearchPermissions,
  ResearchResult,
} from "./client";

export const PROJECT_ID = ProjectId.make("project-1");
export const THREAD_ID = ThreadId.make("thread-1");
export const T0 = "2026-12-05T01:00:00.000Z";
export const T1 = "2026-12-05T02:00:00.000Z";
export const T2 = "2026-12-05T03:00:00.000Z";
export const SHA_A = "a".repeat(64);
export const SHA_B = "b".repeat(64);
export const SHA_C = "c".repeat(64);

const decodeCompass = Schema.decodeUnknownSync(ResearchCompass);
const decodeDecision = Schema.decodeUnknownSync(ResearchLockedDecision);
const decodeCard = Schema.decodeUnknownSync(ResearchDecisionCard);
const decodeAgentProposal = Schema.decodeUnknownSync(ResearchAgentProposal);
const decodePreview = Schema.decodeUnknownSync(ResearchDirectionPreview);
const decodeEvidence = Schema.decodeUnknownSync(ResearchObservedEvidence);
const decodeReview = Schema.decodeUnknownSync(ResearchReview);
const decodeDocument = Schema.decodeUnknownSync(ResearchReportDocument);
const decodeFeedbackPreview = Schema.decodeUnknownSync(ResearchFeedbackPreview);
const decodeFeedbackDispatch = Schema.decodeUnknownSync(ResearchFeedbackDispatch);
const decodeGateCheck = Schema.decodeUnknownSync(ResearchGateCheck);
const decodeThreadContext = Schema.decodeUnknownSync(ResearchThreadContext);

export function threadContextFixture(fields: Fields = {}): ResearchThreadContext {
  return decodeThreadContext({
    threadId: THREAD_ID,
    projectId: PROJECT_ID,
    compassRevision: 3,
    directionContext: { enabled: false, payload: null },
    lockedDecisions: [],
    cards: [],
    evidence: [],
    ...fields,
  });
}

type Fields = Readonly<Record<string, unknown>>;

export function decisionFixture(fields: Fields = {}): ResearchLockedDecision {
  return decodeDecision({
    kind: "user_decision",
    id: "rd_dataset",
    projectId: PROJECT_ID,
    cardId: null,
    threadId: null,
    question: "어떤 검증 데이터셋을 쓸까요?",
    choice: { optionId: null, label: "데이터셋 v2 고정", rationale: "", proposedBy: "user" },
    rules: [],
    status: "locked",
    lockedAt: T0,
    withdrawnAt: null,
    ...fields,
  });
}

export function compassFixture(fields: Fields = {}): ResearchCompass {
  return decodeCompass({
    projectId: PROJECT_ID,
    revision: 3,
    goal: "소형 모델 검증 정확도 72% 이상 달성",
    constraints: ["GPU 예산 4시간"],
    lockedDecisions: [decisionFixture()],
    directionContextEnabled: false,
    updatedAt: T0,
    ...fields,
  });
}

export function directionPreviewFixture(fields: Fields = {}): ResearchDirectionPreview {
  return decodePreview({
    projectId: PROJECT_ID,
    compassRevision: 3,
    enabled: true,
    payload: {
      format: "ntpo-direction-v1",
      text: 'NTPO_DIRECTION_V1\n{"goal":"정확도 72%"}\n',
      byteLength: 39,
      sha256: SHA_A,
    },
    ...fields,
  });
}

const OPTIONS = [
  {
    id: "o1",
    label: "T=2·4·6 각 10시드로 확인",
    rationale: "T=4와 T=6 겹침 확인",
    cost: "GPU 약 45분",
    recommended: true,
    evidenceRef: null,
  },
  {
    id: "o2",
    label: "T=4·6만 10시드로 축소 실행",
    rationale: "",
    cost: "GPU 약 30분",
    recommended: false,
    evidenceRef: null,
  },
  {
    id: "o3",
    label: "추가 실행 없이 T=4로 확정",
    rationale: "",
    cost: "GPU 0분",
    recommended: false,
    evidenceRef: null,
  },
];

export function cardFixture(fields: Fields = {}): ResearchDecisionCard {
  return decodeCard({
    id: "rcard_seed",
    projectId: PROJECT_ID,
    threadId: null,
    kind: "question",
    question: "시드 확대 확인 실험을 어떻게 진행할까요?",
    options: OPTIONS,
    status: "open",
    inbox: "active",
    lockedDecisionId: null,
    createdAt: T0,
    updatedAt: T0,
    author: "user",
    ...fields,
  });
}

export function agentCardFixture(fields: Fields = {}): ResearchAgentProposal {
  return decodeAgentProposal({
    ...cardFixture(),
    id: "rcard_agent",
    author: "agent",
    kind: "proposal",
    threadId: THREAD_ID,
    source: { threadId: THREAD_ID, messageId: "m-agent", blockSha256: SHA_B },
    ...fields,
  });
}

export function evidenceFixture(fields: Fields = {}): ResearchObservedEvidence {
  return decodeEvidence({
    kind: "observed",
    id: "rev_run",
    projectId: PROJECT_ID,
    threadId: THREAD_ID,
    source: {
      type: "thread_run",
      threadId: THREAD_ID,
      runId: "run-1",
      runStatus: "completed",
      outcome: "succeeded",
      reportedAt: T1,
      summary: "T=4 평균 71.3%",
      commits: ["0123456789abcdef0123"],
      branch: "exp/seeds",
    },
    note: "시드 3개 기준",
    recordedAt: T1,
    ...fields,
  });
}

export const REPORT_ID = "rreport_main";
export const REPORT_MARKDOWN = "# 결과\n\n온도 4가 가장 높아요.\n\n- 시드 3개\n- 겹침 0.7%p\n";

export function reportDocumentFixture(fields: Fields = {}): ResearchReportDocument {
  return decodeDocument({
    version: {
      reportId: REPORT_ID,
      projectId: PROJECT_ID,
      title: "온도 비교",
      version: 2,
      sha256: SHA_C,
      byteLength: 64,
      threadId: THREAD_ID,
      runId: null,
      createdAt: T1,
    },
    markdown: REPORT_MARKDOWN,
    ...fields,
  });
}

export function commentFixture(fields: Fields = {}) {
  return {
    id: "rcomment_one",
    reportId: REPORT_ID,
    roundOpened: 1,
    body: "시드 수를 표에 적어 주세요.",
    state: "open",
    anchor: {
      version: 1,
      lineStart: 3,
      lineEnd: 3,
      text: "온도 4가 가장 높아요.",
      quote: "가장 높아요",
    },
    placement: {
      status: "resolved",
      reason: "in_place",
      round: 2,
      version: 2,
      lineStart: 3,
      lineEnd: 3,
      start: 7,
      end: 21,
    },
    carriedForward: true,
    createdAt: T0,
    updatedAt: T1,
    ...fields,
  };
}

export function reviewFixture(fields: Fields = {}): ResearchReview {
  return decodeReview({
    reportId: REPORT_ID,
    projectId: PROJECT_ID,
    latestVersion: 2,
    currentRound: 2,
    rounds: [
      { round: 1, label: "R1", version: 1, state: "closed", openedAt: T0, closedAt: T1 },
      { round: 2, label: "R2", version: 2, state: "open", openedAt: T1, closedAt: null },
    ],
    comments: [commentFixture()],
    ...fields,
  });
}

export function feedbackPreviewFixture(fields: Fields = {}): ResearchFeedbackPreview {
  return decodeFeedbackPreview({
    projectId: PROJECT_ID,
    reportId: REPORT_ID,
    threadId: THREAD_ID,
    round: 2,
    version: 2,
    sha256: SHA_B,
    markdown: "## 검토 의견\n\n- 3행: 시드 수를 표에 적어 주세요.\n",
    expectedDirectionSha256: null,
    byteLength: 60,
    commentIds: ["rcomment_one"],
    ...fields,
  });
}

export function feedbackDispatchFixture(fields: Fields = {}): ResearchFeedbackDispatch {
  return decodeFeedbackDispatch({
    ...feedbackPreviewFixture(),
    requestId: "req-1",
    messageId: "m-feedback",
    runId: "run-2",
    dispatchedAt: T2,
    outcome: "dispatched",
    ...fields,
  });
}

export function gateCheckFixture(fields: Fields = {}): ResearchGateCheck {
  return decodeGateCheck({
    id: "rgate_one",
    projectId: PROJECT_ID,
    threadId: THREAD_ID,
    subject: { type: "command", command: "python train.py --dataset v3" },
    subjectSha256: SHA_A,
    compassRevision: 3,
    verdict: "conflict",
    findings: [
      {
        decisionId: "rd_dataset",
        ruleIndex: 0,
        result: "conflict",
        basis: "command_flag",
        detail: "--dataset is v3, the decision fixes v2",
      },
    ],
    state: "checked",
    confirmationId: null,
    overrideRequestedAt: null,
    override: null,
    checkedAt: T1,
    ...fields,
  });
}

export const ok = <A>(value: A): ResearchResult<A> => ({ ok: true, value });

export const fails = (failure: ResearchFailure): ResearchResult<never> => ({ ok: false, failure });

export const researchFails = (
  reason: Extract<ResearchFailure, { kind: "research" }>["reason"],
  message = "",
): ResearchResult<never> => fails({ kind: "research", reason, message });

type Handler<M extends ResearchMethod> = (
  input: ResearchInput<M>,
) => ResearchResult<ResearchOutput<M>> | Promise<ResearchResult<ResearchOutput<M>>>;

export type FakeHandlers = { readonly [M in ResearchMethod]?: Handler<M> };

export interface FakeCall {
  readonly method: ResearchMethod;
  readonly input: unknown;
}

export const RESEARCH_METHOD_NAMES = Object.keys(
  RESEARCH_WS_METHODS,
) as ReadonlyArray<ResearchMethod>;

export function createFakeResearch(handlers: FakeHandlers) {
  const log: FakeCall[] = [];
  const entries = RESEARCH_METHOD_NAMES.map((method) => [
    method,
    async (input: unknown) => {
      log.push({ method, input });
      const handler = handlers[method] as ((input: unknown) => unknown) | undefined;
      if (handler === undefined) {
        return { ok: false, failure: { kind: "unavailable", message: `no fake for ${method}` } };
      }
      return handler(input);
    },
  ]);
  const calls = Object.fromEntries(entries) as unknown as ResearchClient;
  const inputsOf = <M extends ResearchMethod>(method: M) =>
    log.filter((entry) => entry.method === method).map((entry) => entry.input as ResearchInput<M>);
  return { calls, log, inputsOf };
}

export const ALL_ALLOWED = Object.fromEntries(
  RESEARCH_METHOD_NAMES.map((method) => [method, true]),
) as unknown as ResearchPermissions;

export function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
