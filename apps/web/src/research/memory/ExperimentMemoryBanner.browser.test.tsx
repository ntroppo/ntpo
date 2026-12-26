import "~/index.css";

import { scopeThreadRef } from "@ntpo/client-runtime/environment";
import { EnvironmentId } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { useComposerDraftStore } from "~/composerDraftStore";
import { render } from "../../../test/render";
import { ResearchLiveBoard } from "../board/ResearchLiveBoard";
import {
  createFakeResearch,
  ok,
  PROJECT_ID,
  THREAD_ID,
  threadContextFixture,
} from "../fixtures.testkit";
import { ResearchHarness } from "../harness.testkit";
import { experimentMemoryScope } from "./experimentMemory.testkit";
import { ExperimentMemoryBanner } from "./ExperimentMemoryBanner";

const failure = {
  title: "배치 크기 512",
  verdict: "failure",
  doNotRetry: true,
  lesson: "256을 넘기지 않기",
} as const;

it("renders nothing for a project without memories", async () => {
  using _memory = experimentMemoryScope([{ title: "다른 프로젝트", projectKey: "other" }]);
  await using screen = await render(<ExperimentMemoryBanner projectKey="mine" />);
  expect(screen.container.textContent).toBe("");
});

it("counts the memories and adds the lessons to the composer", async () => {
  using _memory = experimentMemoryScope([{ title: "KV 캐시 적용" }, failure]);
  const openTimeline = vi.fn();
  await using screen = await render(
    <>
      <ExperimentMemoryBanner projectKey="mine" onOpenTimeline={openTimeline} />
      <textarea aria-label="메시지" />
    </>,
  );
  await expect.element(screen.getByText("이 프로젝트의 실험 기억 2건이 있어요")).toBeVisible();
  await expect.element(screen.getByText("실패 교훈 1건")).toBeVisible();
  await screen.getByRole("button", { name: "이 기억 참고하기" }).click();
  await expect
    .element(screen.getByRole("textbox", { name: "메시지" }))
    .toHaveValue(
      "지난 실험에서 배운 점이에요. 재시도 금지로 표시한 방법은 다시 제안하지 말아 주세요.\n" +
        "- [실패 · 재시도 금지] 배치 크기 512 / 교훈: 256을 넘기지 않기\n- [성공] KV 캐시 적용",
    );
  await screen.getByRole("button", { name: "타임라인" }).click();
  expect(openTimeline).toHaveBeenCalledOnce();
});

it("leaves the failure count out when nothing failed", async () => {
  using _memory = experimentMemoryScope([{ title: "KV 캐시 적용" }]);
  await using screen = await render(<ExperimentMemoryBanner projectKey="mine" />);
  await expect.element(screen.getByText("이 프로젝트의 실험 기억 1건이 있어요")).toBeVisible();
  await expect.element(screen.getByText(/실패 교훈/)).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "타임라인" })).not.toBeInTheDocument();
});

it("opens the timeline from the research board and drafts a memory in the thread's chat", async () => {
  using _memory = experimentMemoryScope([{ ...failure, projectKey: PROJECT_ID }]);
  const thread = scopeThreadRef(EnvironmentId.make("memory-board"), THREAD_ID);
  const drafts = useComposerDraftStore.getState();
  using cleanup = new DisposableStack();
  cleanup.defer(() => drafts.clearComposerContent(thread));
  const fake = createFakeResearch({
    threadContext: () => ok(threadContextFixture()),
    workspaceStateGet: () => ok({ payloadJson: null, updatedAt: null }),
    studyStateGet: () =>
      ok({
        study: null,
        account: null,
        questions: [],
        targets: [],
        runs: [],
        latestReportId: null,
        questionV2Supported: true,
        coordinator: { mode: "local", status: "active", epoch: 0, message: "" },
      }),
  });
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <ResearchLiveBoard threadRef={thread} projectId={PROJECT_ID} />
    </ResearchHarness>,
  );
  await screen.getByRole("button", { name: "타임라인" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: `참고하기: ${failure.title}` }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(useComposerDraftStore.getState().getComposerDraft(thread)?.prompt).toContain(
    "[실패 · 재시도 금지] 배치 크기 512",
  );
});
