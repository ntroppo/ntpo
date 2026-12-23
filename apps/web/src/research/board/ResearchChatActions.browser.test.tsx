import "~/index.css";
import { EnvironmentId } from "@ntpo/contracts";
import { scopeThreadRef } from "@ntpo/client-runtime/environment";
import { expect, it } from "vite-plus/test";
import { render } from "../../../test/render";
import { useComposerDraftStore } from "~/composerDraftStore";
import { THREAD_ID } from "../fixtures.testkit";
import { Interview } from "./ResearchChatActions";

it("keeps an unsent draft and fills a numbered choice only after it is cleared", async () => {
  const thread = scopeThreadRef(EnvironmentId.make("interview-inline"), THREAD_ID);
  const store = useComposerDraftStore.getState();
  store.setPrompt(thread, "내가 쓰고 있던 답");
  try {
    await using screen = await render(
      <Interview
        ko
        threadRef={thread}
        text={"어떤 지표를 비교할까요?\n1. 평균 시간\n2. 최대 시간"}
      />,
    );
    const answer = screen.getByRole("button", { name: "2. 최대 시간" });
    await answer.click();
    expect(store.getComposerDraft(thread)?.prompt).toBe("내가 쓰고 있던 답");
    store.clearComposerContent(thread);
    await answer.click();
    expect(store.getComposerDraft(thread)?.prompt).toBe("2. 최대 시간");
  } finally {
    store.clearComposerContent(thread);
  }
});

it("does not turn an arbitrary list into an interview", async () => {
  const thread = scopeThreadRef(EnvironmentId.make("interview-plain"), THREAD_ID);
  await using screen = await render(
    <Interview ko threadRef={thread} text={"완료한 작업\n1. 분석\n2. 검토"} />,
  );
  expect(screen.getByRole("button").all()).toHaveLength(0);
});

it("extracts one consecutive choice block from prose and bold markdown and supports custom reply", async () => {
  const thread = scopeThreadRef(EnvironmentId.make("interview-prose"), THREAD_ID);
  const store = useComposerDraftStore.getState();
  try {
    await using screen = await render(
      <Interview
        ko
        threadRef={thread}
        text={
          "코드를 확인했어요.\n**무엇을 비교할까요?**\n\n**1.** 평균 시간 — 전체 요청 평균\n2) 최대 시간 — 꼬리 지연 확인\n\n다른 답을 입력해도 돼요."
        }
      />,
    );
    await expect
      .element(screen.getByRole("button", { name: "1. 평균 시간 — 전체 요청 평균" }))
      .toBeVisible();
    await expect.element(screen.getByText("전체 요청 평균")).toBeVisible();
    // 2 numbered choice buttons + 1 icon-only custom-answer submit button
    expect(screen.getByRole("button").all()).toHaveLength(3);
    const submit = screen.getByRole("button", { name: "보내기", exact: true });
    expect(submit.element().textContent?.trim()).toBe("");
    await expect.element(submit).toBeDisabled();
    await screen
      .getByRole("textbox", { name: "직접 답변 입력" })
      .fill("p99 응답 시간으로 비교할게요");
    await expect.element(submit).toBeEnabled();
    await submit.click();
    expect(store.getComposerDraft(thread)?.prompt).toBe("p99 응답 시간으로 비교할게요");
  } finally {
    store.clearComposerContent(thread);
  }
});

it("lets the user replace an unsent composer draft explicitly from the interview card", async () => {
  const thread = scopeThreadRef(EnvironmentId.make("interview-conflict"), THREAD_ID);
  const store = useComposerDraftStore.getState();
  store.setPrompt(thread, "아직 안 보낸 메모");
  try {
    await using screen = await render(
      <Interview
        ko
        threadRef={thread}
        text={"어떤 조건으로 시작할까요?\n1. 캐시 끄기 vs 켜기\n2. 배치 크기 비교"}
      />,
    );
    await screen.getByRole("button", { name: "1. 캐시 끄기 vs 켜기" }).click();
    expect(store.getComposerDraft(thread)?.prompt).toBe("아직 안 보낸 메모");
    await screen.getByRole("button", { name: "덮어쓰고 보내기" }).click();
    expect(store.getComposerDraft(thread)?.prompt).toBe("1. 캐시 끄기 vs 켜기");
  } finally {
    store.clearComposerContent(thread);
  }
});
