import "~/index.css";
import { EnvironmentId, type ResearchWorkspaceStateResult } from "@ntpo/contracts";
import { scopedThreadKey, scopeThreadRef } from "@ntpo/client-runtime/environment";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { useComposerDraftStore } from "~/composerDraftStore";
import { ResearchProvider } from "../context";
import {
  ALL_ALLOWED,
  createFakeResearch,
  deferred,
  ok,
  PROJECT_ID,
  THREAD_ID,
} from "../fixtures.testkit";
import { researchLocaleScope } from "../harness.testkit";
import { experimentLogServer, serverLogEntry } from "../memory/experimentLogServer.testkit";
import { experimentMemoryScope } from "../memory/experimentMemory.testkit";
import { useExperimentMemoryStore } from "../memory/experimentMemoryStore";
import { chosenWorkspaceView } from "../shell/workspaceView";
import { StudyFlowPanel } from "./StudyFlowPanel";

const projectionState = vi.hoisted(() => ({
  messages: [] as { id: string; role: string; text: string; streaming?: boolean }[],
  configs: new Map<string, { experimentLog?: boolean }>(),
}));

vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  useServerConfigs: () => projectionState.configs,
  useThreadProjection: () => ({ projection: { messages: projectionState.messages } }),
}));

function darkTheme() {
  const root = document.documentElement;
  const previous = root.classList.contains("dark");
  root.classList.add("dark");
  return { [Symbol.dispose]: () => root.classList.toggle("dark", previous) };
}

function fixture(name: string, get: () => Promise<ResearchWorkspaceStateResult>, saved = true) {
  const thread = scopeThreadRef(EnvironmentId.make(name), THREAD_ID);
  const fake = createFakeResearch({
    workspaceStateGet: async () => ok(await get()),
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
  const ui = (
    <ResearchProvider calls={fake.calls} permissions={ALL_ALLOWED}>
      <div className="dark min-h-screen bg-background p-4 text-foreground">
        <div className="mx-auto w-full max-w-3xl">
          <StudyFlowPanel
            draftKey={scopedThreadKey(thread)}
            threadRef={thread}
            {...(saved ? { threadId: THREAD_ID } : {})}
            projectId={PROJECT_ID}
          />
        </div>
      </div>
    </ResearchProvider>
  );
  return { thread, fake, ui };
}

async function capture(name: string) {
  const directory: unknown = import.meta.env.VITE_STUDY_CAPTURE_DIRECTORY;
  if (typeof directory !== "string" || !directory.startsWith("/")) return;
  await document.fonts.ready;
  await page.screenshot({ path: directory + "/study-" + name + ".png" });
}

it("keeps unsent text until explicit replacement and opens the resulting interview in Chat", async () => {
  using _locale = researchLocaleScope("ko");
  using _theme = darkTheme();
  await page.viewport(820, 560);
  const { thread, fake, ui } = fixture("interview", async () => ({
    payloadJson: null,
    updatedAt: null,
  }));
  const store = useComposerDraftStore.getState();
  store.setPrompt(thread, "미완성 메시지");
  try {
    await using screen = await render(ui);
    const question = screen.getByRole("textbox", { name: "처음 질문" });
    await question.fill("같은 문서를 다시 검색할 때 캐시가 응답 시간을 얼마나 줄일까?");
    await capture("interview");
    expect(screen.getByRole("button", { name: "다음", exact: true }).query()).toBeNull();
    const send = screen.getByRole("button", { name: "보내기", exact: true });
    expect(send.element().textContent?.trim()).toBe("");
    await send.click();
    expect(store.getComposerDraft(thread)?.prompt).toBe("미완성 메시지");
    await screen.getByRole("button", { name: "기존 메시지 교체" }).click();
    expect(store.getComposerDraft(thread)?.prompt).not.toContain("ntpo_research_study_draft_setup");
    expect(chosenWorkspaceView(scopedThreadKey(thread))).toBe("chat");
    expect(fake.inputsOf("studyConfigure")).toHaveLength(0);
  } finally {
    store.clearComposerContent(thread);
  }
});

it("keeps interview decisions and suggestions without a duplicate progress dashboard", async () => {
  using _locale = researchLocaleScope("ko");
  using _theme = darkTheme();
  const { ui } = fixture("live-board", async () => ({
    payloadJson: null,
    updatedAt: null,
  }));
  projectionState.messages = [
    {
      id: "m1",
      role: "user",
      text: "캐시가 응답 시간을 줄이는지 확인하고 싶어\n\n아직 실험은 실행하지 마.",
    },
    {
      id: "m2",
      role: "assistant",
      text: "어떤 지표를 우선 비교할까요?\n1. p95 응답 시간 — 꼬리 지연 확인\n2. 평균 응답 시간 — 전체 평균 확인",
    },
    {
      id: "m3",
      role: "user",
      text: "1. p95 응답 시간 — 꼬리 지연 확인",
    },
    {
      id: "m4",
      role: "assistant",
      text: "정리한 설계 초안이에요.\n- 가설: 반복 검색에서 캐시가 p95 응답 시간을 20% 이상 줄인다.\n- 지표: p95 (ms, 낮을수록 좋음)\n- 기준선 명령: `node bench.mjs --cache=off`\n- 실험 명령: `node bench.mjs --cache=on`",
    },
  ];
  try {
    await using screen = await render(ui);
    await screen
      .getByRole("textbox", { name: "처음 질문" })
      .fill("캐시가 응답 시간을 줄이는지 확인하고 싶어");
    await expect
      .element(screen.getByRole("region", { name: "실시간 연구 설계 보드" }))
      .not.toBeInTheDocument();
    await screen.getByText("확정된 인터뷰 결정 (1)").click();
    await expect.element(screen.getByText("어떤 지표를 우선 비교할까요?")).toBeVisible();
    await expect.element(screen.getByText("1. p95 응답 시간 — 꼬리 지연 확인")).toBeVisible();
    await expect.element(screen.getByText(/4 \/ 4 정리됨/)).not.toBeInTheDocument();
    await expect.element(screen.getByRole("button", { name: "설계에 적용" })).toBeVisible();
  } finally {
    projectionState.messages = [];
  }
});

it("previews a delayed suggestion without editing current inputs or configuring a study", async () => {
  using _locale = researchLocaleScope("ko");
  using _theme = darkTheme();
  const pending = deferred<ResearchWorkspaceStateResult>();
  const { ui, fake } = fixture("delayed", () => pending.promise);
  await page.viewport(820, 884);
  await using screen = await render(ui);
  const question = screen.getByRole("textbox", { name: "처음 질문" });
  await question.fill("같은 문서를 다시 검색할 때 캐시가 응답 시간을 얼마나 줄일까?");
  pending.resolve({
    updatedAt: 237,
    payloadJson: JSON.stringify({
      question: "AI가 표현을 바꾼 질문",
      hypothesis: "같은 검색을 반복하면 캐시가 p95 응답 시간을 20% 이상 줄인다.",
      metric: "p95",
      metricUnit: "ms",
      metricDirection: "lower_is_better",
      baselineCommand: "node benchmark.mjs --cache=off",
      experimentCommand: "node benchmark.mjs --cache=on",
      workspaceMode: "worktree",
      samples: "3",
      aiRationale: "같은 문서와 검색어를 쓰고 캐시 사용 여부만 바꿔요.",
      aiAssumptions: ["각 측정 전에는 같은 데이터로 준비해요."],
    }),
  });
  const apply = screen.getByRole("button", { name: "내 초안에 적용" });
  await expect.element(apply).toBeVisible();
  await expect
    .element(question)
    .toHaveValue("같은 문서를 다시 검색할 때 캐시가 응답 시간을 얼마나 줄일까?");
  expect(screen.getByTestId("study-configure-submit").all()).toHaveLength(0);
  await capture("proposal");
  await page.viewport(390, 960);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  await apply.click();
  await expect.element(screen.getByTestId("study-configure-submit")).toBeEnabled();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  await expect
    .element(
      screen.getByRole("region", { name: "현재 연구 설계 요약" }).getByRole("heading", {
        name: "같은 문서를 다시 검색할 때 캐시가 응답 시간을 얼마나 줄일까?",
      }),
    )
    .toBeVisible();
  await page.viewport(820, 620);
  await capture("applied");
  expect(fake.inputsOf("studyConfigure")).toHaveLength(0);
  expect(fake.inputsOf("questionV2Answer")).toHaveLength(0);
});

it("keeps the user's question intact after a malformed suggestion, then lets the user retry and dismiss", async () => {
  using _locale = researchLocaleScope("ko");
  let payloadJson = "{}";
  const { ui, fake } = fixture("retry", async () => ({ payloadJson, updatedAt: 309 }));
  await using screen = await render(ui);
  const retry = screen.getByRole("button", { name: "다시 시도" });
  await expect.element(retry).toBeVisible();
  expect(screen.getByRole("button", { name: "직접 항목 입력" }).query()).toBeNull();
  const question = screen.getByRole("textbox", { name: "처음 질문" });
  await question.fill("내가 세운 질문");
  payloadJson = JSON.stringify({
    hypothesis: "비교용 가설",
    metric: "p95",
    metricUnit: "ms",
    metricDirection: "lower_is_better",
    baselineCommand: "echo p95=12",
    experimentCommand: "echo p95=10",
  });
  await retry.click();
  await screen.getByRole("button", { name: "이 제안 넘기기" }).click();
  await expect
    .element(screen.getByRole("region", { name: "AI 설계 제안" }))
    .not.toBeInTheDocument();
  await expect.element(question).toHaveValue("내가 세운 질문");
  expect(screen.getByTestId("study-configure-submit").all()).toHaveLength(0);
  expect(fake.inputsOf("studyConfigure")).toHaveLength(0);
});

it("shows a complete thread draft immediately and only proposes a plan on explicit click", async () => {
  using _locale = researchLocaleScope("ko");
  using _theme = darkTheme();
  const { ui, fake } = fixture("instant", async () => ({
    updatedAt: 457,
    payloadJson: JSON.stringify({
      question: "자주 찾는 문서를 어떻게 더 빨리 불러올까?",
      hypothesis: "캐시를 사용하면 반복 검색 응답 시간이 20% 이상 줄어든다.",
      metric: "p95",
      metricUnit: "ms",
      metricDirection: "lower_is_better",
      baselineCommand: "node benchmark.mjs --cache=off",
      experimentCommand: "node benchmark.mjs --cache=on",
      followUpCommand: "node benchmark.mjs --cache=warm",
      samples: "3",
      workspaceMode: "worktree",
      aiRationale: "같은 검색어로 캐시 사용 여부만 바꿔요.",
      aiAssumptions: ["두 조건에서 같은 데이터셋을 사용해요."],
      budgetCeiling: "1",
      allowSsh: true,
    }),
  }));
  await page.viewport(820, 780);
  await using screen = await render(ui);
  const plan = screen.getByRole("button", { name: "이 설계로 계획 만들기" });
  await expect.element(plan).toBeEnabled();
  expect(fake.inputsOf("studyConfigure")).toHaveLength(0);
  await expect.element(screen.getByText("같은 검색어로 캐시 사용 여부만 바꿔요.")).toBeVisible();
  await capture("summary");
  await page.viewport(390, 1060);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  await capture("narrow");
  await plan.click();
  expect(fake.inputsOf("studyConfigure")).toMatchObject([
    {
      threadId: THREAD_ID,
      samples: 3,
      budgetCeiling: 60000,
      baselineCommand: "node benchmark.mjs --cache=off",
      experimentCommand: "node benchmark.mjs --cache=on",
      followUpCommand: "node benchmark.mjs --cache=warm",
      targets: [{ mode: "local" }],
    },
  ]);
  expect(fake.inputsOf("questionV2Answer")).toHaveLength(0);
});

it("starts with no validation alarms and omits manual setup forms", async () => {
  using _locale = researchLocaleScope("ko");
  using _theme = darkTheme();
  const { ui } = fixture("labels", async () => ({ updatedAt: null, payloadJson: null }));
  await page.viewport(820, 670);
  await using screen = await render(ui);
  const question = screen.getByRole("textbox", { name: "처음 질문" });
  await expect.element(question).toBeVisible();
  expect(screen.container.querySelector('[role="alert"],[aria-invalid="true"]')).toBeNull();
  expect(screen.getByRole("button", { name: "직접 항목 입력" }).query()).toBeNull();
  expect(screen.getByText("자주 쓰는 지표").query()).toBeNull();
  expect(screen.getByRole("button", { name: "시간 측정 예제 넣기" }).query()).toBeNull();
  await capture("empty");
});

it("loads the project default only by request and previews it before applying", async () => {
  using _locale = researchLocaleScope("ko");
  const { ui, fake } = fixture(
    "new-project-draft",
    async () => ({
      updatedAt: 700,
      payloadJson: JSON.stringify({
        hypothesis: "프로젝트의 이전 가설",
        metric: "p95",
        metricUnit: "ms",
        metricDirection: "lower_is_better",
        baselineCommand: "echo p95=4",
        experimentCommand: "echo p95=2",
      }),
    }),
    false,
  );
  await using screen = await render(ui);
  const question = screen.getByRole("textbox", { name: "처음 질문" });
  await question.fill("이번 질문");
  expect(fake.inputsOf("workspaceStateGet")).toHaveLength(0);
  await screen.getByRole("button", { name: "프로젝트의 최근 AI 설계 불러오기" }).click();
  await expect.element(screen.getByText("프로젝트의 이전 가설")).toBeVisible();
  expect(fake.inputsOf("workspaceStateGet")).toEqual([
    { projectId: PROJECT_ID, kind: "setup_draft" },
  ]);
  expect(screen.getByTestId("study-configure-submit").all()).toHaveLength(0);
  await screen.getByRole("button", { name: "내 초안에 적용" }).click();
  await expect.element(screen.getByTestId("study-configure-submit")).toBeEnabled();
  await expect.element(screen.getByRole("heading", { name: "이번 질문" })).toBeVisible();
  expect(fake.inputsOf("studyConfigure")).toHaveLength(0);
});

it.each([true, false])(
  "starts the interview from this project's memories only when automatic reference is on (%s)",
  async (enabled) => {
    using _memory = experimentMemoryScope([
      { title: "배치 크기 512", verdict: "failure", doNotRetry: true, projectKey: PROJECT_ID },
      { title: "다른 프로젝트의 실험", projectKey: "other" },
    ]);
    useExperimentMemoryStore.getState().setAutoInject(PROJECT_ID, enabled);
    const { thread, ui } = fixture(`memory-${enabled}`, async () => ({
      payloadJson: null,
      updatedAt: null,
    }));
    const store = useComposerDraftStore.getState();
    using cleanup = new DisposableStack();
    cleanup.defer(() => store.clearComposerContent(thread));
    await using screen = await render(ui);
    await screen.getByRole("textbox", { name: "처음 질문" }).fill("배치 크기를 늘리면 빨라질까?");
    await screen.getByRole("button", { name: "보내기", exact: true }).click();
    const prompt = store.getComposerDraft(thread)?.prompt ?? "";
    expect(prompt).toContain("배치 크기를 늘리면 빨라질까?");
    expect(prompt.includes("[실패 · 재시도 금지] 배치 크기 512")).toBe(enabled);
    expect(prompt).not.toContain("다른 프로젝트의 실험");
  },
);

it.each([
  { choice: "다시 시도", withRecords: true },
  { choice: "기록 없이 보내기", withRecords: false },
])(
  "holds the interview when the server's records cannot be read until the person picks $choice",
  async ({ choice, withRecords }) => {
    const environment = `unread-${withRecords}`;
    projectionState.configs = new Map([[environment, { experimentLog: true }]]);
    using _memory = experimentMemoryScope();
    using server = experimentLogServer([serverLogEntry({ projectId: PROJECT_ID })]);
    server.offline = true;
    const { thread, ui } = fixture(environment, async () => ({
      payloadJson: null,
      updatedAt: null,
    }));
    const store = useComposerDraftStore.getState();
    using cleanup = new DisposableStack();
    cleanup.defer(() => store.clearComposerContent(thread));
    const prompt = () => store.getComposerDraft(thread)?.prompt ?? "";
    await using screen = await render(ui);
    await screen.getByRole("textbox", { name: "처음 질문" }).fill("배치 크기를 늘리면 빨라질까?");
    await screen.getByRole("button", { name: "보내기", exact: true }).click();
    await expect.element(screen.getByRole("alert")).toMatchTextContent(/아직 보내지 않았어요/);
    await capture(environment);
    expect(prompt()).toBe("");

    server.offline = false;
    await screen.getByRole("button", { name: choice }).click();
    await vi.waitFor(() => expect(prompt()).toContain("배치 크기를 늘리면 빨라질까?"));
    expect(prompt().includes("[실패 · 재시도 금지] 배치 크기 512")).toBe(withRecords);
    await expect.element(screen.getByRole("alert")).not.toBeInTheDocument();
  },
);
