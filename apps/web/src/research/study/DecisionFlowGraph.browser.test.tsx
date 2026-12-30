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
      <DecisionFlowGraph state={studyState} ko onSelectRun={onSelectRun} />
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
      <DecisionFlowGraph state={studyState} ko onChanged={onChanged} />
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

const route = { instanceId: "codex", model: "gpt-x", label: "Codex", destination: "codex" };
const other = { instanceId: "claude", model: "opus-x", label: "Claude", destination: "claude" };
const reviewed = (reviews: ReadonlyArray<unknown>) =>
  ({ ...studyState, journal: [], reviews }) as unknown as ResearchStudyState;
const finding = {
  reviewId: "v1",
  runId: "r1",
  trigger: "person",
  status: "completed",
  reviewer: { instanceId: "codex", model: "gpt-x" },
  blind: true,
  startedAt: 900,
  finishedAt: 960,
  verdict: {
    judgment: "inconsistent",
    reason: "표본이 3개뿐이라 차이를 믿기 어려워요",
    proposal: "표본을 5개로 늘려 다시 실험",
  },
  concerns: [{ text: "첫 실행에 워밍업이 섞였어요", check: "워밍업을 빼고 다시 재요" }],
  failure: null,
};

it("sends the experiment to the model picked on its review card", async () => {
  using _locale = researchLocaleScope("ko");
  const running = reviewed([
    { ...finding, status: "running", finishedAt: null, verdict: null, concerns: [] },
  ]);
  const fake = createFakeResearch({
    masterModels: () => ok([route, other]),
    studyReviewStart: () => ok(running),
  } as never);
  const onChanged = vi.fn();
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <DecisionFlowGraph state={reviewed([])} ko onChanged={onChanged} />
    </ResearchHarness>,
  );

  await screen.getByRole("combobox", { name: "검수 모델" }).click();
  await screen.getByRole("option", { name: "opus-x" }).click();
  expect(fake.inputsOf("studyReviewStart")).toHaveLength(0);
  await screen.getByRole("button", { name: "검수 시작" }).click();
  await vi.waitFor(() => expect(onChanged).toHaveBeenCalledWith(running));
  expect(fake.inputsOf("studyReviewStart")).toEqual([
    { projectId: PROJECT_ID, studyId: "s1", runId: "r1", route: other, blind: true },
  ]);
});

it("proposes going back after a problem and drafts the rerun only when asked", async () => {
  using _locale = researchLocaleScope("ko");
  const fake = createFakeResearch({ studyEntryAdd: () => ok(reviewed([finding])) });
  const onDraft = vi.fn();
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <DecisionFlowGraph
        state={reviewed([finding])}
        ko
        onChanged={vi.fn<(next: ResearchStudyState) => void>()}
        onDraft={onDraft}
      />
    </ResearchHarness>,
  );

  await expect.element(screen.getByText("근거와 어긋남 · 내 차례")).toBeVisible();
  await vi.waitFor(() =>
    expect(screen.container.querySelector('[data-flow-line="proposal"]')).not.toBeNull(),
  );
  expect(fake.inputsOf("studyEntryAdd")).toHaveLength(0);
  await screen.getByRole("button", { name: "수정 · 재실험" }).first().click();
  await vi.waitFor(() => expect(onDraft).toHaveBeenCalledOnce());
  expect(onDraft.mock.calls[0]?.[0]).toContain("표본을 5개로 늘려 다시 실험");
  expect(fake.inputsOf("studyEntryAdd")[0]).toMatchObject({
    entryId: "decision_v1",
    kind: "revise",
    runId: "r1",
  });
});
