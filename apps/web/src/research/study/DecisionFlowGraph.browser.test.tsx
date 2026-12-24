import "~/index.css";
import type { ResearchStudyRun, ResearchStudyState } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { createFakeResearch, ok, PROJECT_ID } from "../fixtures.testkit";
import { ResearchHarness, researchLocaleScope } from "../harness.testkit";
import { DecisionFlowGraph } from "./DecisionFlowGraph";

const makeRun = (
  runId: string,
  questionId: string,
  conditionLabel: string,
  baselineValue: number,
  conditionValue: number,
  startedAt: number,
): ResearchStudyRun => ({
  runId,
  studyId: "s1",
  questionId,
  jobId: "j-" + runId,
  attemptId: "a-" + runId,
  dispatchId: "d-" + runId,
  operationKey: "k-" + runId,
  targetId: "local",
  targetMode: "local",
  policy: "fast-result",
  placementReason: "Local",
  conditionLabel,
  status: "completed",
  execution: "completed",
  exitCode: 0,
  baselineValue,
  conditionValue,
  unit: "ms",
  stdoutTail: "",
  stderrTail: "",
  startedAt,
  finishedAt: startedAt + 500,
});

const studyState = {
  study: {
    studyId: "s1",
    projectId: PROJECT_ID,
    hypothesis: "배칭 적용 시 지연 시간이 줄어요",
    metric: "p95 지연",
    metricUnit: "ms",
    metricDirection: "lower_is_better",
    createdAt: 100,
  },
  questions: [
    {
      id: "q1",
      kind: "plan_approval",
      question: "실험을 시작할까요?",
      summary: "max=4로 시작",
      status: "confirmed",
      chosenOptionId: "o1",
      options: [{ id: "o1", label: "max=4 실행 승인" }],
      freeTextAnswer: null,
      createdAt: 200,
    },
  ],
  runs: [makeRun("r1", "q1", "max=4", 140, 102, 300)],
  journal: [
    {
      entryId: "e1",
      kind: "revise",
      text: "배치를 더 키워 추가 확인해요",
      runId: "r1",
      createdAt: 400,
    },
  ],
} as unknown as ResearchStudyState;

it("highlights upstream causes and downstream effects when selecting a run node", async () => {
  using _locale = researchLocaleScope("ko");
  const fake = createFakeResearch({});
  const onSelectRun = vi.fn();
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <DecisionFlowGraph projectId={PROJECT_ID} state={studyState} ko onSelectRun={onSelectRun} />
    </ResearchHarness>,
  );

  // Uses data-flow-run-id so it never conflicts with [data-run-id] evidence queries.
  expect(screen.container.querySelector("[data-run-id]")).toBeNull();
  const runNode = screen.container.querySelector<HTMLButtonElement>('[data-flow-run-id="r1"]');
  expect(runNode).not.toBeNull();
  runNode?.click();

  await expect.element(screen.getByText("앞선 원인")).toBeVisible();
  await expect.element(screen.getByText("이어진 결과")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "이 실행 보기" })).toBeVisible();
  await screen.getByRole("button", { name: "이 실행 보기" }).click();
  expect(onSelectRun).toHaveBeenCalledWith(studyState.runs[0]);
});

it("keeps the rationale editor collapsed until a decision button is clicked and saves linked to the run", async () => {
  using _locale = researchLocaleScope("ko");
  const updated = { ...studyState };
  const fake = createFakeResearch({
    studyEntryAdd: () => ok(updated),
  });
  const onChanged = vi.fn();

  await using screen = await render(
    <ResearchHarness fake={fake}>
      <DecisionFlowGraph projectId={PROJECT_ID} state={studyState} ko onChanged={onChanged} />
    </ResearchHarness>,
  );

  expect(screen.getByRole("textbox", { name: "결정 이유와 해석" }).query()).toBeNull();
  await screen.getByRole("button", { name: "채택" }).click();
  const box = screen.getByRole("textbox", { name: "결정 이유와 해석" });
  await expect.element(box).toBeVisible();
  await box.fill("지연 시간이 뚜렷하게 줄어 기본값으로 채택해요.");
  await screen.getByRole("button", { name: "결정 저장" }).click();

  await vi.waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
  expect(fake.inputsOf("studyEntryAdd")).toHaveLength(1);
  expect(fake.inputsOf("studyEntryAdd")[0]).toMatchObject({
    projectId: PROJECT_ID,
    studyId: "s1",
    kind: "keep",
    runId: "r1",
    text: "지연 시간이 뚜렷하게 줄어 기본값으로 채택해요.",
  });
});
