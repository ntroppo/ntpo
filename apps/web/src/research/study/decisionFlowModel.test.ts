import type { ResearchStudyRun, ResearchStudyState } from "@ntpo/contracts";
import { describe, expect, it } from "vite-plus/test";
import { buildDecisionFlow, causalChainIds } from "./decisionFlowModel";

function runFixture(
  overrides: Partial<ResearchStudyRun> & { runId: string; startedAt: number },
): ResearchStudyRun {
  return {
    studyId: "s1",
    questionId: "q1",
    jobId: "j-" + overrides.runId,
    attemptId: "a-" + overrides.runId,
    dispatchId: "d-" + overrides.runId,
    operationKey: "k-" + overrides.runId,
    targetId: "local",
    targetMode: "local",
    policy: "fast-result",
    placementReason: "Local",
    conditionLabel: "max=4",
    status: "completed",
    execution: "completed",
    exitCode: 0,
    baselineValue: 100,
    conditionValue: 80,
    unit: "ms",
    stdoutTail: "",
    stderrTail: "",
    finishedAt: overrides.startedAt + 500,
    ...overrides,
  };
}

describe("buildDecisionFlow", () => {
  it("returns an empty graph when there is no study", () => {
    const empty = {
      study: null,
      account: null,
      coordinator: { mode: "local", status: "active", epoch: 1, message: "" },
      targets: [],
      questions: [],
      runs: [],
      latestReportId: null,
      questionV2Supported: true,
    } as unknown as ResearchStudyState;

    const graph = buildDecisionFlow(empty, true);
    expect(graph.nodes).toEqual([]);
    expect(graph.edges).toEqual([]);
    expect(graph.stats).toEqual({ decisions: 0, runs: 0, improved: 0, recordedJudgments: 0 });
  });

  it("links hypothesis, decisions, runs, and judgments into a causal chain", () => {
    const state = {
      study: {
        studyId: "s1",
        hypothesis: "요청 배칭이 p95 지연을 줄여요",
        metric: "p95 지연",
        metricUnit: "ms",
        metricDirection: "lower_is_better",
        createdAt: 100,
      },
      questions: [
        {
          id: "q1",
          kind: "plan_approval",
          question: "배칭 실험을 시작할까요?",
          summary: "max=4로 시작",
          status: "confirmed",
          chosenOptionId: "opt1",
          options: [{ id: "opt1", label: "max=4 실험 승인" }],
          freeTextAnswer: null,
          createdAt: 200,
        },
        {
          id: "q2",
          kind: "next_step",
          question: "다음 조건을 어떻게 할까요?",
          summary: "배치 상한 확대",
          status: "confirmed",
          chosenOptionId: "opt2",
          options: [{ id: "opt2", label: "max=8 재실험" }],
          freeTextAnswer: null,
          createdAt: 500,
        },
      ],
      runs: [
        runFixture({
          runId: "r1",
          questionId: "q1",
          conditionLabel: "max=4",
          baselineValue: 100,
          conditionValue: 80,
          startedAt: 300,
        }),
        runFixture({
          runId: "r2",
          questionId: "q2",
          conditionLabel: "max=8",
          baselineValue: 100,
          conditionValue: 68,
          startedAt: 600,
          checks: [{ name: "정답률", status: "passed" }],
        }),
      ],
      journal: [
        {
          entryId: "e1",
          kind: "revise",
          text: "배치를 더 키우면 추가 개선 가능성이 있어요",
          runId: "r1",
          createdAt: 400,
        },
        {
          entryId: "e2",
          kind: "keep",
          text: "max=8을 기본값으로 채택해요",
          runId: "r2",
          createdAt: 700,
        },
        {
          entryId: "pin1",
          kind: "pin",
          text: "pin",
          createdAt: 800,
        },
      ],
    } as unknown as ResearchStudyState;

    const graph = buildDecisionFlow(state, true);
    expect(graph.stats).toEqual({
      decisions: 2,
      runs: 2,
      improved: 2,
      recordedJudgments: 2,
    });

    const byId = new Map(graph.nodes.map((node) => [node.id, node]));
    expect(byId.get("hypothesis")?.column).toBe(0);
    expect(byId.get("q:q1")?.column).toBe(1);
    expect(byId.get("r:r1")?.column).toBe(2);
    expect(byId.get("e:e1")?.column).toBe(3);
    expect(byId.get("q:q2")?.column).toBe(4);
    expect(byId.get("r:r2")?.column).toBe(5);
    expect(byId.get("e:e2")?.column).toBe(6);
    expect(byId.has("e:pin1")).toBe(false);

    const chain = causalChainIds(graph, "r:r1");
    expect([...chain].sort()).toEqual([
      "e:e1",
      "e:e2",
      "hypothesis",
      "q:q1",
      "q:q2",
      "r:r1",
      "r:r2",
    ]);
  });

  it("hides delta and marks failed check runs as destructive", () => {
    const state = {
      study: {
        studyId: "s1",
        hypothesis: "속도 개선",
        metric: "latency",
        metricUnit: "ms",
        metricDirection: "lower_is_better",
        createdAt: 100,
      },
      questions: [],
      runs: [
        runFixture({
          runId: "r1",
          baselineValue: 100,
          conditionValue: 60,
          startedAt: 200,
          checks: [{ name: "accuracy", status: "failed" }],
        }),
      ],
      journal: [],
    } as unknown as ResearchStudyState;

    const graph = buildDecisionFlow(state, true);
    const runNode = graph.nodes.find((node) => node.id === "r:r1");
    expect(runNode?.tone).toBe("destructive");
    expect(runNode?.subtitle).toBe("검사 미통과");
    expect(graph.stats.improved).toBe(0);
  });
});
