import type { ResearchStudyRun, ResearchStudyState } from "@ntpo/contracts";
import { describe, expect, it } from "vite-plus/test";
import { placeDecisionFlow } from "./decisionFlowLayout";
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
    expect(graph.stats).toEqual({ runs: 0, reviews: 0, myTurn: 0 });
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
    expect(graph.stats).toEqual({ runs: 2, reviews: 0, myTurn: 0 });

    const byId = new Map(graph.nodes.map((node) => [node.id, node]));
    expect(byId.get("hypothesis")?.column).toBe(0);
    expect(byId.get("r:r1")?.column).toBe(1);
    expect(byId.get("e:e1")?.column).toBe(2);
    expect(byId.get("r:r2")?.column).toBe(3);
    expect(byId.get("e:e2")?.column).toBe(4);
    expect(byId.has("q:q1")).toBe(false);
    expect(byId.get("r:r1")?.question?.id).toBe("q1");
    expect(byId.has("e:pin1")).toBe(false);

    const chain = causalChainIds(graph, "r:r1");
    expect([...chain].sort()).toEqual(["e:e1", "e:e2", "hypothesis", "r:r1", "r:r2"]);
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
  });

  const study = {
    studyId: "s1",
    hypothesis: "속도 개선",
    metric: "latency",
    metricUnit: "ms",
    metricDirection: "lower_is_better",
    createdAt: 100,
  };
  const review = (reviewId: string, runId: string, judgment: string, startedAt: number) => ({
    reviewId,
    runId,
    trigger: "person",
    status: "completed",
    reviewer: { instanceId: "codex", model: "gpt" },
    blind: true,
    startedAt,
    finishedAt: startedAt + 10,
    verdict: { judgment, reason: "표본이 적어요", proposal: "표본을 늘려요" },
    concerns: [],
    failure: null,
  });

  it("asks for the person's decision only about the newest review, until it is recorded", () => {
    const base = {
      study,
      questions: [],
      runs: [runFixture({ runId: "r1", startedAt: 200 })],
      reviews: [review("v1", "r1", "consistent", 300), review("v2", "r1", "inconsistent", 400)],
      journal: [],
    };
    const asking = buildDecisionFlow(base as unknown as ResearchStudyState, true);
    expect(asking.proposals).toMatchObject([{ from: "v:r1", to: "r:r1" }]);
    expect(asking.stats).toEqual({ runs: 1, reviews: 2, myTurn: 1 });

    const decided = buildDecisionFlow(
      {
        ...base,
        journal: [
          { entryId: "decision_v2", kind: "keep", text: "둘게요", runId: "r1", createdAt: 500 },
        ],
      } as unknown as ResearchStudyState,
      true,
    );
    expect(decided.nodes.map((node) => node.id)).toEqual(["hypothesis", "r:r1", "v:r1"]);
    expect(decided.nodes.at(-1)?.review?.stage).toBe("resolved");
    expect(decided.proposals).toEqual([]);
    expect(decided.stats.myTurn).toBe(0);
  });

  it("offers a review only where one can happen", () => {
    const runs = [
      runFixture({ runId: "done", startedAt: 200 }),
      runFixture({ runId: "broken", startedAt: 201, status: "failed" }),
      runFixture({ runId: "live", startedAt: 202, status: "running", finishedAt: null }),
      runFixture({ runId: "passed-by", startedAt: 203 }),
    ];
    const state = {
      study,
      questions: [],
      runs,
      journal: runs.map((run) => ({
        entryId: "e-" + run.runId,
        kind: "note",
        text: "메모",
        runId: run.runId === "passed-by" ? "passed-by" : undefined,
        createdAt: 150,
      })),
    };
    const stages = (reviews: unknown) =>
      buildDecisionFlow({ ...state, reviews } as unknown as ResearchStudyState, true).nodes.flatMap(
        (node) => (node.review ? [[node.id, node.review.stage]] : []),
      );
    expect(stages(undefined)).toEqual([]);
    expect(stages([])).toContainEqual(["v:live", "waiting"]);
    expect(stages([]).map(([id]) => id)).not.toContain("v:broken");
    expect(stages([]).map(([id]) => id)).not.toContain("v:passed-by");
  });

  it("gives every card its own cell when a decision branches into two experiments", () => {
    const state = {
      study,
      questions: [],
      runs: [
        runFixture({ runId: "r1", startedAt: 200 }),
        runFixture({ runId: "r2", startedAt: 400 }),
        runFixture({ runId: "r3", startedAt: 401 }),
      ],
      reviews: [review("v1", "r1", "consistent", 300), review("v3", "r3", "consistent", 500)],
      journal: [{ entryId: "e1", kind: "revise", text: "키워요", runId: "r1", createdAt: 350 }],
    } as unknown as ResearchStudyState;
    const placed = placeDecisionFlow(buildDecisionFlow(state, true).nodes);
    const cells = placed.map(({ row, column }) => `${row}:${column}`);
    expect(new Set(cells).size).toBe(cells.length);
    const line = new Map(placed.map((item) => [item.node.id, item.line]));
    expect(line.get("v:r1")).toBe(line.get("r:r1"));
    expect(line.get("r:r3")).not.toBe(line.get("r:r2"));
  });
});
