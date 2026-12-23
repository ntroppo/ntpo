import { captureBoard as captureSurface } from "~/research/shell/researchBoard.testkit";
import "~/index.css";
import { EnvironmentId } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { HypothesisInterviewStage } from "./HypothesisInterviewStage";
import { questionReply, readyReply } from "./interviewFixture.testkit";

it("renders readable multiple-choice options, custom reply, and hands off a clean brief", async () => {
  const onAnswer = vi.fn();
  const onComplete = vi.fn();
  const base = {
    environmentId: EnvironmentId.make("local"),
    topic: "캐시가 응답 속도를 줄일까?",
    history: [],
    pendingAnswer: null,
    routes: [],
    route: undefined,
    busy: false,
    error: null,
  };
  await using screen = await render(
    <HypothesisInterviewStage
      session={{ ...base, result: questionReply }}
      locale="ko"
      launching={false}
      onAnswer={onAnswer}
      onBack={() => {}}
      onPrevious={() => {}}
      onFinalize={() => {}}
      onRetry={() => {}}
      onComplete={onComplete}
    />,
  );
  await expect.element(screen.getByText("응답 속도를 어떤 기준으로 비교할까요?")).toBeVisible();
  await expect.element(screen.getByText("추천")).toBeVisible();
  await captureSurface("interview");
  await screen.getByRole("button", { name: /p95 응답 시간/ }).click();
  expect(onAnswer).toHaveBeenCalledWith("p95 응답 시간: 느린 요청 위주 확인");

  await screen.getByRole("textbox", { name: "직접 답변 입력" }).fill("p99로 볼게요");
  const send = screen.getByRole("button", { name: "보내기", exact: true });
  expect(send.element().textContent?.trim()).toBe("");
  await send.click();
  expect(onAnswer).toHaveBeenLastCalledWith("p99로 볼게요");

  const turn = {
    focus: "성공 기준",
    question: "응답 속도를 어떤 기준으로 비교할까요?",
    answer: "p95 응답 시간: 느린 요청 위주 확인",
  };
  await screen.rerender(
    <HypothesisInterviewStage
      session={{
        ...base,
        result: questionReply,
        history: [turn],
        pendingAnswer: turn.answer,
        busy: true,
      }}
      locale="ko"
      launching={false}
      onAnswer={onAnswer}
      onBack={() => {}}
      onPrevious={() => {}}
      onFinalize={() => {}}
      onRetry={() => {}}
      onComplete={onComplete}
    />,
  );
  const record = screen.getByRole("list", { name: "인터뷰 흐름" });
  const answered = record.getByRole("listitem").nth(1);
  await expect.element(answered.getByText("p95 응답 시간", { exact: true })).toBeVisible();
  await expect.element(screen.getByRole("status", { name: "답변 반영 중" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: /평균 응답 시간/ })).toBeDisabled();

  await screen.rerender(
    <HypothesisInterviewStage
      session={{ ...base, result: readyReply }}
      locale="ko"
      launching={false}
      onAnswer={onAnswer}
      onBack={() => {}}
      onPrevious={() => {}}
      onFinalize={() => {}}
      onRetry={() => {}}
      onComplete={onComplete}
    />,
  );
  await expect
    .element(screen.getByText("캐시 적용 시 p95 응답 시간이 20% 이상 줄어든다."))
    .toBeVisible();
  await screen.getByRole("button", { name: "요약 수정" }).click();
  const editor = screen.getByRole("textbox", { name: "연구 요약" });
  await expect.element(editor).toHaveValue(readyReply.handoffPrompt);
  await editor.fill("캐시를 끄면 더 느려진다.\n- p99 기준");
  await screen.getByRole("button", { name: "이 내용으로 연구 시작" }).click();
  expect(onComplete).toHaveBeenCalledWith({
    topic: "캐시가 응답 속도를 줄일까?",
    hypothesis: "캐시를 끄면 더 느려진다.",
    prompt: expect.stringMatching(/^캐시를 끄면 더 느려진다\.\n- p99 기준\n\n/u),
  });
  const sent = onComplete.mock.lastCall?.[0].prompt as string;
  expect(sent).toContain("연구 설계 초안");
  expect(sent).toContain("$NTPO_METRICS_FILE");
  expect(sent).not.toContain("ntpo_research_study_draft_setup");
});

it("hands off the model's research request and keeps the refined hypothesis", async () => {
  const onComplete = vi.fn();
  const handoffPrompt = "캐시를 켜고 끈 상태에서 p95 응답 시간을 비교하는 연구를 시작해 주세요.";
  await using screen = await render(
    <HypothesisInterviewStage
      session={{
        environmentId: EnvironmentId.make("local"),
        topic: "캐시가 응답 속도를 줄일까?",
        history: [],
        pendingAnswer: null,
        routes: [],
        route: undefined,
        busy: false,
        error: null,
        result: { ...readyReply, handoffPrompt },
      }}
      locale="en"
      launching={false}
      onAnswer={() => {}}
      onBack={() => {}}
      onPrevious={() => {}}
      onFinalize={() => {}}
      onRetry={() => {}}
      onComplete={onComplete}
    />,
  );
  await screen.getByRole("button", { name: "Start research with this brief" }).click();
  expect(onComplete).toHaveBeenCalledWith({
    topic: "캐시가 응답 속도를 줄일까?",
    hypothesis: readyReply.refinedHypothesis,
    prompt: expect.stringMatching(
      new RegExp("^" + handoffPrompt + "\n\nDon't run the experiment yet", "u"),
    ),
  });
});
