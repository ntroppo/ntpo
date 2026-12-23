import { createMemoryHistory } from "@tanstack/react-router";
import { scopedThreadKey, scopeThreadRef } from "@ntpo/client-runtime/environment";
import { DEFAULT_CLIENT_SETTINGS } from "@ntpo/contracts/settings";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The route loads ChatView lazily, and its first transform (React Compiler over ~4k lines)
// takes 6-11s; importing it here keeps that out of the test's timeout.
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import {
  ENVIRONMENT_ID,
  PROJECT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { act, render } from "../../test/render";

import "~/index.css";
import { startI18n, whenLocaleReady } from "~/i18n/runtime";
import { startHomeReturnMemory } from "~/components/sidebar/homeReturnThread";
import { createFakeResearch, ok, threadContextFixture } from "~/research/fixtures.testkit";
import { captureBoard, studyStateFixture } from "~/research/shell/researchBoard.testkit";
import { studyDraft, initialSetup } from "~/research/study/setupDraft";
import { studyKey } from "~/research/study/studyNavigation";

vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

let research: ReturnType<typeof createFakeResearch>;
vi.mock("~/research/environmentClient", async () => {
  const { Atom } = await import("effect/reactivity");
  const { ALL_ALLOWED } = await import("~/research/fixtures.testkit");
  const permissions = Atom.make(ALL_ALLOWED);
  return {
    researchPermissionsAtom: () => permissions,
    environmentResearchClient: () => research.calls,
  };
});

it("opens a thread draft as a design document, keeps chat and previews without approving", async () => {
  await page.viewport(1350, 770);
  const source = threadWithHistory("design", 1);
  const answer = "같은 요청을 반복해서 응답 시간의 95백분위수를 비교할게요.";
  const question = "캐시를 켜면 응답 시간이 줄어들까?";
  const thread = {
    ...source,
    title: "캐시 성능 비교",
    items: source.items.map((item) =>
      item.type === "user_message"
        ? { ...item, text: question }
        : item.type === "assistant_message"
          ? { ...item, text: answer }
          : item,
    ),
  };
  research = createFakeResearch({
    threadContext: () => ok(threadContextFixture({ projectId: PROJECT_ID, threadId: thread.id })),
    studyStateGet: () => ok({ ...studyStateFixture(), study: null, questions: [], runs: [] }),
    workspaceStateGet: () => ok({ payloadJson: null, updatedAt: null }),
  });
  using _environment = installFakeEnvironment([thread]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    language: "ko",
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  startI18n();
  await whenLocaleReady();
  const remember = startHomeReturnMemory();
  const threadRef = scopeThreadRef(ENVIRONMENT_ID, thread.id);
  remember.record(threadRef);
  using _memory = { [Symbol.dispose]: remember.stop };
  vi.stubGlobal("reviewBridge", { call: async () => ({ ok: true, data: [] }) });
  using _stubs = { [Symbol.dispose]: () => vi.unstubAllGlobals() };
  const draft = studyDraft(studyKey(scopedThreadKey(threadRef), PROJECT_ID));
  appAtomRegistry.set(draft, {
    ...initialSetup,
    showForm: true,
    question,
    hypothesis: "같은 요청을 반복하면 캐시를 켠 쪽의 응답 시간이 더 짧을 것이다.",
    metric: "p95 응답 시간",
    metricChosen: true,
    baselineCommand: "node bench.mjs --cache=off",
    experimentCommand: "node bench.mjs --cache=on",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const editor = page.getByTestId("composer-editor");
  await expect.element(editor).toBeVisible();
  await expect.element(page.getByText(answer)).toBeVisible();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const tab = button("실험 설계");
  const doc = page.getByRole("region", { name: "실험 설계" });
  const split = button("나란히 보기");
  await expect.element(tab).toHaveAttribute("aria-pressed", "false");
  await captureBoard("chat");
  await page.viewport(360, 760);
  await tab.click();
  await page.getByRole("link", { name: "캐시 성능 비교", exact: true }).click();
  await expect.element(button("Expand composer")).toHaveTextContent("무엇이든 물어봐 주세요");
  await expect.element(editor).not.toBeVisible();
  await tab.click();
  await button("대화에서 다듬기").click();
  await expect.element(editor).toHaveFocus();
  await page.viewport(1350, 770);
  await userEvent.click(editor);
  await userEvent.keyboard("p99");
  await tab.click();
  await expect.element(doc.getByRole("heading", { name: question })).toBeVisible();
  await expect.element(editor).not.toBeVisible();
  await captureBoard("design");
  if (import.meta.env.VITE_BOARD_CAPTURE_MODE) {
    const root = document.documentElement;
    const dark = root.classList.contains("dark");
    root.classList.add("dark");
    try {
      await captureBoard("dark");
    } finally {
      root.classList.toggle("dark", dark);
    }
  }
  await split.click();
  await expect.element(editor).toBeVisible();
  await expect.element(doc).toBeVisible();
  await expect.element(page.getByText(answer)).toBeVisible();
  await vi.waitFor(() => {
    const rect = page.getByText(answer).element().getBoundingClientRect();
    expect(rect.top).toBeGreaterThan(0);
    expect(rect.bottom).toBeLessThan(editor.element().getBoundingClientRect().top);
  });
  await captureBoard("dual");
  await button("대화에서 다듬기").click();
  await expect.element(editor).toHaveFocus();
  await expect.element(editor).toHaveTextContent("p99");
  await expect.element(doc).not.toBeInTheDocument();
  await tab.click();
  await button("연구 질문 수정").click();
  const edited = "캐시를 켜면 얼마나 빨라질까?";
  await doc.getByRole("textbox", { name: "연구 질문" }).fill(edited);
  await userEvent.keyboard("{Enter}");
  expect(appAtomRegistry.get(draft).question).toBe(edited);
  await button("측정 기준").click();
  await page.getByRole("textbox", { name: "지표 이름" }).fill("p99");
  await button("저장").click();
  await expect.element(button("측정 기준")).toHaveTextContent("p99");
  expect(appAtomRegistry.get(draft).metric).toBe("p99");
  await button("실험 계획 보기").click();
  const plan = doc.getByRole("region", { name: "실험 계획" });
  await expect.element(plan).toBeVisible();
  expect(plan.getByText(/명령당 1회/).all()).toHaveLength(1);
  expect(plan.getByText("실행 전에 계획을 한 번 더 확인해요.").query()).toBeNull();
  expect(plan.getByText("지표", { exact: true }).query()).toBeNull();
  await captureBoard("plan");
  expect(research.inputsOf("studyConfigure")).toHaveLength(0);
  expect(research.inputsOf("questionV2Answer")).toHaveLength(0);
  await button("계획 접기").click();
  await page.viewport(360, 760);
  await expect.element(split).not.toBeInTheDocument();
  await expect.element(doc).toBeVisible();
  expect(doc.element().scrollWidth).toBe(doc.element().clientWidth);
  await captureBoard("narrow");
  await button("대화에서 다듬기").click();
  await expect.element(editor).toBeVisible();
  await expect.element(editor).toHaveFocus();
  await expect.element(editor).toHaveTextContent("p99");
  await tab.click();
  await act(async () => {
    appAtomRegistry.set(draft, {
      ...appAtomRegistry.get(draft),
      workspaceMode: "project_cwd",
      aiRationale: "각 조건은 같은 요청을 사용해 비교한다. ".repeat(50),
    });
  });
  button("실험 계획 보기").element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(button("계획 접기")).toHaveFocus();
  const panel = doc.element().getBoundingClientRect();
  const first = plan.getByText("실행 환경", { exact: true }).element().getBoundingClientRect();
  expect(first.top).toBeGreaterThanOrEqual(panel.top);
  expect(first.top).toBeLessThan(panel.top + panel.height / 2);
  await expect.element(plan.getByText(/승인하면 프로젝트 원본 폴더/)).toBeVisible();
  await userEvent.keyboard(" ");
  await expect.element(plan).not.toBeInTheDocument();
  expect(research.inputsOf("studyConfigure")).toHaveLength(0);
  await button("설계 더보기").click();
  await page.getByRole("menuitem", { name: "설계 초안 지우기" }).click();
  expect(appAtomRegistry.get(draft).question).toBe(edited);
  await button("지우기 확인").click();
  await expect.element(page.getByText(answer)).toBeVisible();
  await expect.element(editor).toHaveTextContent("p99");
  await expect.element(tab).not.toBeInTheDocument();

  await act(async () => appAtomRegistry.set(draft, { ...initialSetup, showForm: true, question }));
  await tab.click();
  await expect.element(doc.getByRole("heading", { name: question })).toBeVisible();
  await expect.element(button("측정 기준")).toHaveTextContent("측정 기준 선택");
  expect(doc.getByRole("img").query()).toBeNull();
  await button("측정 기준").click();
  await expect.element(button("저장")).toBeDisabled();
  await page.getByRole("textbox", { name: "지표 이름" }).fill("latency");
  await page.getByRole("textbox", { name: "측정 단위" }).fill("ms");
  const direction = page.getByRole("group", { name: "개선 방향" });
  await expect.element(button("저장")).toBeDisabled();
  await direction.getByRole("radio", { name: "낮을수록 좋음" }).click();
  await button("저장").click();
  expect(appAtomRegistry.get(draft).metricChosen).toBe(true);
  expect(doc.getByRole("img").query()).toBeNull();
  await button("실험 계획 보기").click();
  await expect.element(doc.getByTestId("study-configure-submit")).toBeDisabled();
  await page.viewport(1350, 770);
  tab.element().focus();
  await userEvent.keyboard("{ArrowLeft}");
  await expect
    .element(page.getByRole("link", { name: "캐시 성능 비교", exact: true }))
    .toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(doc).not.toBeInTheDocument();
  await expect.element(editor).toHaveTextContent("p99");
  await expect.element(page.getByText(answer)).toBeVisible();
  await button("대화 도구").click();
  await button("연구 보드").click();
  await expect.element(page.getByRole("region", { name: "연구 보드" })).toBeVisible();
  await expect.element(button("연구 도구 더보기")).toBeVisible();
});
