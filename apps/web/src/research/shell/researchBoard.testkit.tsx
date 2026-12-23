import { page } from "vite-plus/test/browser";
import type { ScopedThreadRef, ResearchStudyState } from "@ntpo/contracts";
import { scopedThreadKey } from "@ntpo/client-runtime/environment";
import { useRightPanelStore } from "~/rightPanelStore";
import { PROJECT_ID, THREAD_ID } from "../fixtures.testkit";
import { ResearchLiveBoard } from "../board/ResearchLiveBoard";
export function studyStateFixture(): ResearchStudyState {
  return {
    study: {
      studyId: "study_1",
      projectId: PROJECT_ID,
      threadId: THREAD_ID,
      authorityId: "auth_1",
      hypothesis: "반복 횟수를 줄이면 실행 시간이 짧아진다",
      metric: "elapsed_ms",
      metricUnit: "ms",
      metricDirection: "lower_is_better",
      baselineCommand: "echo elapsed_ms=10",
      experimentCommand: "echo elapsed_ms=5",
      followUpCommand: null,
      budgetUnit: "cpu_ms",
      budgetCeiling: 100,
      expiresAt: 2000,
      policy: "fast-result",
      coordinatorMode: "local",
      coordinatorStatus: "active",
      coordinatorEpoch: 1,
      reportId: null,
      directionRevision: 0,
      status: "awaiting_plan",
      createdAt: 1000,
      updatedAt: 1000,
    },
    account: null,
    coordinator: { mode: "local", status: "active", epoch: 1, message: "" },
    targets: [],
    questions: [
      {
        id: "q2_1",
        studyId: "study_1",
        projectId: PROJECT_ID,
        authorityId: "auth_1",
        kind: "plan_approval",
        question: "어떤 실행 계획으로 진행할까요?",
        summary: "앱 예산 한도 100 cpu_ms 안에서 실행해요.",
        options: [
          {
            id: "o1",
            label: "표준 로컬 비교 실행",
            rationale: "기준선과 실험 조건을 로컬에서 실행해요.",
            resourceImpact: "30 cpu_ms",
            uncertainty: "1회 측정",
            recommended: true,
            evidenceRef: null,
            purpose: "exploration",
            amount: 30,
            targetId: "local-machine",
            commandOverride: null,
            conditionLabel: "standard",
          },
          {
            id: "o2",
            label: "최소 점검 실행",
            rationale: "소량 예산으로 지표 형식을 확인해요.",
            resourceImpact: "15 cpu_ms",
            uncertainty: "추가 비교 필요",
            recommended: false,
            evidenceRef: null,
            purpose: "exploration",
            amount: 15,
            targetId: "local-machine",
            commandOverride: null,
            conditionLabel: "minimal",
          },
        ],
        status: "open",
        chosenOptionId: null,
        freeTextAnswer: null,
        challengeId: null,
        proposalDigest: null,
        grantId: null,
        reservedAmount: null,
        createdAt: 1000,
        updatedAt: 1000,
      },
    ],
    runs: [],
    latestReportId: null,
    questionV2Supported: true,
  };
}

export function runningStudyStateFixture(): ResearchStudyState {
  const base = studyStateFixture();
  return {
    ...base,
    account: {
      authorityId: "auth_1",
      unit: "cpu_ms",
      capacity: 100,
      spent: 0,
      held: 30,
      uncertain: 0,
      available: 70,
      enforcementNote: "앱 예산",
    },
    runs: [
      {
        runId: "run_1",
        studyId: "study_1",
        questionId: "q2_1",
        jobId: "job_1",
        attemptId: "attempt_1",
        dispatchId: "dispatch_1",
        operationKey: "op_1",
        targetId: "local-machine",
        targetMode: "local",
        policy: "fast-result",
        placementReason: "로컬 장비가 비어 있어요.",
        conditionLabel: "standard",
        status: "running",
        execution: "running",
        exitCode: null,
        baselineValue: null,
        conditionValue: null,
        unit: null,
        stdoutTail: "",
        stderrTail: "",
        startedAt: 1000,
        finishedAt: null,
      },
    ],
  };
}

export function TestPanel(props: { readonly setup: { threadRef: ScopedThreadRef } }) {
  const shown = useRightPanelStore((store) => {
    const panel = store.byThreadKey[scopedThreadKey(props.setup.threadRef)];
    return panel?.isOpen === true && panel.activeSurfaceId === "research";
  });
  if (!shown) return null;
  return (
    <div data-testid="research-panel" className="flex h-[36rem] min-w-0 flex-col">
      <ResearchLiveBoard threadRef={props.setup.threadRef} projectId={PROJECT_ID} />
    </div>
  );
}

export const localTarget = {
  targetId: "local-machine",
  mode: "local",
  label: "이 컴퓨터",
  allowed: true,
  runtimes: [],
  data: [],
  slots: 1,
  cpuMilli: 1000,
  ramBytes: 1024,
  wallMs: 60000,
  tier: 1,
  estimateMs: null,
  sshHost: null,
  sshPort: null,
  enrollmentGeneration: 1,
  enrollmentDigest: "0".repeat(64),
} as const;
export async function captureBoard(name: string) {
  const directory: unknown = import.meta.env.VITE_BOARD_CAPTURE_DIRECTORY;
  if (typeof directory !== "string" || !directory.startsWith("/")) return;
  await document.fonts.ready;
  await page.screenshot({ path: directory + "/" + name + ".png" });
}

export function liveStudyFixture(base: ResearchStudyState): ResearchStudyState {
  const run = base.runs[0];
  if (!run || !base.study) throw new Error("Missing live study fixture");
  return {
    ...base,
    study: { ...base.study, status: "running" },
    questions: [],
    runs: [
      {
        ...run,
        stdoutTail:
          "sample 1 · elapsed_ms=31\nsample 2 · elapsed_ms=27\n\u001b[32msample 3 started\u001b[0m",
        stderrTail: "check memory",
        liveProgress: {
          currentStep: 2,
          completedSamples: 2,
          totalSamples: 5,
          partialBaseline: 42,
          partialCondition: 29,
          stepStartedAt: 1797231587500,
          stepElapsedMs: 12500,
        },
      },
    ],
  };
}

export function reviewedStudyFixture(): ResearchStudyState {
  const current = runningStudyStateFixture();
  return {
    ...current,
    questions: [],
    runs: current.runs.map((r) => ({
      ...r,
      status: "completed",
      execution: "completed",
      baselineValue: 12,
      conditionValue: 0,
      unit: "ms",
    })),
  };
}
