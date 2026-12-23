import "~/index.css";
import { RegistryContext } from "@effect/atom-react";
import { AtomRegistry } from "effect/reactivity";
import { scopedThreadKey, scopeThreadRef } from "@ntpo/client-runtime/environment";
import { EnvironmentId, ThreadId, type ResearchStudyState } from "@ntpo/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { composerTargetKey, useComposerDraftStore } from "~/composerDraftStore";
import { act, render } from "../../../test/render";
import { ResearchProvider } from "../context";
import {
  ALL_ALLOWED,
  createFakeResearch,
  ok,
  PROJECT_ID,
  reportDocumentFixture,
  THREAD_ID,
} from "../fixtures.testkit";
import { researchLocaleScope } from "../harness.testkit";
import { useSendWhenOpened } from "../home/autoSend";
import { captureBoard, reviewedStudyFixture } from "../shell/researchBoard.testkit";
import {
  nextExperimentOptions,
  nextExperimentQuestion,
  nextExperimentRequest,
} from "../study/nextExperiment";
import { studyKey, studySelection } from "../study/studyNavigation";
import { ThreadActions } from "./ResearchChatActions";

const history = vi.hoisted(() => ({
  messages: [] as {
    id: string;
    role: "user" | "assistant";
    text: string;
    streaming?: boolean;
    runId?: string;
    threadId: ThreadId;
    createdBy: "user" | "agent";
  }[],
  runs: [{ id: "turn", ordinal: 1, userMessageId: "u", status: "completed" }],
}));
vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  useThreadProjection: () => ({ projection: history }),
}));

const thread = scopeThreadRef(EnvironmentId.make("result-choices"), THREAD_ID);
const report = reportDocumentFixture().version.reportId;
const base = reviewedStudyFixture();
const state: ResearchStudyState = {
  ...base,
  study: { ...base.study!, status: "completed", reportId: report },
  latestReportId: report,
};
const options = [
  "1. 요청 수 늘리기 - 표본 수를 늘려 차이가 유지되는지 확인",
  "2. 첫 요청 분리 - 캐시가 비어 있을 때와 채워진 뒤를 비교",
  "3. 부하 바꾸기 - 동시 요청이 많아져도 효과가 있는지 확인",
];
const answer = [nextExperimentQuestion(true), ...options].join("\n");
const request = nextExperimentRequest(state, true);
const user = {
  id: "u",
  role: "user",
  runId: "turn",
  threadId: THREAD_ID,
  createdBy: "user",
  text: "작성 중인 내용\n\n" + request + "\n기존 조건에서 비교해 주세요.",
} as const;
const reply = {
  id: "a",
  role: "assistant",
  threadId: THREAD_ID,
  createdBy: "agent",
  runId: "turn",
  text: answer,
} as const;
const send = vi.fn(() => true);

function Actions() {
  const prompt = useComposerDraftStore((s) => s.getComposerDraft(thread)?.prompt ?? "");
  useSendWhenOpened(composerTargetKey(thread), prompt, true, send);
  return <ThreadActions projectId={PROJECT_ID} threadRef={thread} saved />;
}

function setup(current = state) {
  const registry = AtomRegistry.make();
  const fake = createFakeResearch({
    studyStateGet: () => ok(current),
    workspaceStateGet: () => ok({ payloadJson: null, updatedAt: null }),
  });
  const store = useComposerDraftStore.getState();
  const root = document.documentElement.classList;
  const dark = root.contains("dark");
  send.mockClear();
  return {
    fake,
    registry,
    store,
    ui: (key: string) => (
      <RegistryContext.Provider value={registry}>
        <ResearchProvider calls={fake.calls} permissions={ALL_ALLOWED}>
          <main className="flex min-h-screen items-end justify-center bg-background pb-6 text-foreground">
            <div className="w-full max-w-2xl min-w-0">
              <Actions key={key} />
            </div>
          </main>
        </ResearchProvider>
      </RegistryContext.Provider>
    ),
    [Symbol.dispose]: () => {
      history.messages = [];
      registry.dispose();
      store.clearComposerContent(thread);
      root.toggle("dark", dark);
    },
  };
}

it("shows one final choice block, and stages an editable follow-up without sending or approving", async () => {
  using _locale = researchLocaleScope("ko");
  using app = setup();
  await page.viewport(700, 760);
  history.messages = [user, { ...reply, id: "interim", text: "결과를 살펴보고 있어요." }, reply];
  const existing = "아직 안 보낸 메모";
  app.store.setPrompt(thread, existing);
  await using screen = await render(app.ui("ready"));
  const choices = screen.getByRole("region", { name: "다음 실험 후보" });
  await expect.element(choices).toBeVisible();
  expect(screen.container.querySelectorAll("[data-review=live-interview]")).toHaveLength(1);
  expect(choices.getByRole("button").all()).toHaveLength(3);
  expect(choices.element().textContent).not.toMatch(
    /바로 선택|AI 인터뷰|표본 수를 늘려|캐시가 비어 있을 때/u,
  );
  const rows = () =>
    new Set(
      choices
        .getByRole("button")
        .all()
        .map((button) => button.element().getBoundingClientRect().top),
    );
  expect(rows().size).toBe(1);
  await captureBoard("choices");
  const first = choices.getByRole("button", { name: options[0]! });
  await first.click();
  await expect.element(first).toHaveAttribute("aria-pressed", "true");
  const prompt = () => app.store.getComposerDraft(thread)?.prompt;
  expect(prompt()).toBe(
    existing + "\n\n1번 ‘요청 수 늘리기’ 설계 초안을 작성해 주세요. 실행은 별도로 승인할게요.",
  );
  await userEvent.keyboard("2");
  const second = choices.getByRole("button", { name: options[1]! });
  await expect.element(second).toHaveAttribute("aria-pressed", "true");
  expect(prompt()).toBe(
    existing + "\n\n2번 ‘첫 요청 분리’ 설계 초안을 작성해 주세요. 실행은 별도로 승인할게요.",
  );
  await second.click();
  expect(prompt()?.split("첫 요청 분리")).toHaveLength(2);
  await page.viewport(360, 820);
  document.documentElement.classList.add("dark");
  expect(rows().size).toBe(3);
  expect(choices.element().scrollWidth).toBe(choices.element().clientWidth);
  await captureBoard("choices-dark");
  await act(async () => app.store.setPrompt(thread, existing + " + edit"));
  await first.click();
  expect(prompt()).toBe(
    existing +
      " + edit\n\n" +
      "1번 ‘요청 수 늘리기’ 설계 초안을 작성해 주세요. 실행은 별도로 승인할게요.",
  );
  expect(send).not.toHaveBeenCalled();
  expect(app.fake.inputsOf("studyConfigure")).toHaveLength(0);
  expect(app.fake.inputsOf("questionV2Answer")).toHaveLength(0);
});

it("drops the card for streaming, superseded and unrelated replies", async () => {
  using _locale = researchLocaleScope("ko");
  using app = setup();
  history.messages = [user, reply];
  await using screen = await render(app.ui("ready"));
  const card = screen.getByRole("region", { name: "다음 실험 후보" });
  await expect.element(card).toBeVisible();
  const cases = [
    [user, { ...reply, streaming: true }],
    [user, { ...reply, runId: "missing" }],
    [{ ...user, createdBy: "agent" }, reply],
    [{ ...user, threadId: ThreadId.make("other") }, reply],
    [{ ...user, text: user.text + "\n연구 기록 · 다른 연구" }, reply],
    [
      { ...user, runId: "other" },
      { ...reply, runId: "turn" },
    ],
    [
      { ...user, id: "other", runId: "turn" },
      { ...reply, runId: "turn" },
    ],
    [user, reply, { ...user, id: "u2", text: "새 질문" }],
    [user, reply, { ...user, id: "u2", text: "관계 없는 대화" }, { ...reply, id: "a2" }],
    [user, { ...reply, text: "오늘 할 일은?\n1. 회의\n2. 정리" }],
    [{ ...user, text: user.text.replace("run_1", "other") }, reply],
    [{ ...user, text: nextExperimentRequest({ ...state, runs: [] }, true) }, reply],
    [{ ...user, text: "그냥 목록을 보여 주세요." }, reply],
  ] satisfies (typeof history.messages)[];
  for (const [index, messages] of cases.entries()) {
    history.messages = messages;
    await screen.rerender(app.ui(String(index)));
    await expect.element(card).not.toBeInTheDocument();
  }
});

it("requires a matching scoped selection and current run when the study has no thread", async () => {
  using _locale = researchLocaleScope("ko");
  const study = { ...state.study!, threadId: null };
  using app = setup({ ...state, study });
  history.messages = [user, reply];
  const current = studySelection(studyKey(scopedThreadKey(thread), PROJECT_ID));
  const selected = { id: study.studyId };
  const other = scopeThreadRef(thread.environmentId, ThreadId.make("other"));
  app.registry.set(studySelection(studyKey(scopedThreadKey(other), PROJECT_ID)), selected);
  await using screen = await render(app.ui("local"));
  const card = screen.getByRole("region", { name: "다음 실험 후보" });
  await expect.element(card).not.toBeInTheDocument();
  await act(() => app.registry.set(current, selected));
  await expect.element(card).toBeVisible();
  await act(() => app.registry.set(current, { ...selected, run: "stale" }));
  await expect.element(card).not.toBeInTheDocument();
  await act(() => app.registry.set(current, { ...selected, run: state.runs[0]!.runId }));
  await expect.element(card).toBeVisible();
  await act(() => app.registry.set(current, { id: "other" }));
  await expect.element(card).not.toBeInTheDocument();
  expect(
    nextExperimentOptions(
      { ...state, study: { ...study, threadId: other.threadId } },
      thread,
      PROJECT_ID,
      request,
      answer,
      selected,
    ),
  ).toBeNull();
});

it("allows edits outside the record line and rejects stale, partial and malformed options", () => {
  const edited =
    "Please narrow this down.\n" +
    nextExperimentRequest(state, false).split("\n")[1] +
    "\nTwo options please.";
  const english = nextExperimentQuestion(false) + "\n1. More trials\n2. Higher load";
  const read = (current: ResearchStudyState, text = english) =>
    nextExperimentOptions(current, thread, PROJECT_ID, edited, text);
  expect(read(state)?.answers).toEqual(["1. More trials", "2. Higher load"]);
  expect(
    read({ ...state, study: { ...state.study!, threadId: ThreadId.make("other") } }),
  ).toBeNull();
  expect(read({ ...state, study: { ...state.study!, studyId: "other" } })).toBeNull();
  expect(read({ ...state, runs: [{ ...state.runs[0]!, status: "running" }] })).toBeNull();
  expect(read(state, english + "\n3. Wait\n4. Exit")).toBeNull();
  expect(read(state, english.replace("Higher load", "More trials"))).toBeNull();
  expect(read(state, english.replace("2.", "3."))).toBeNull();
});
