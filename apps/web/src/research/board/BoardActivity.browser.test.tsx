import { scopedThreadKey } from "@ntpo/client-runtime/environment";
import { useComposerDraftStore } from "~/composerDraftStore";
import { useRightPanelStore } from "~/rightPanelStore";
import { initialSetup } from "../study/setupDraft";
import { StudyStageFlow } from "./StudyStageFlow";
import { captureBoard, localTarget, studyStateFixture } from "../shell/researchBoard.testkit";
import { page } from "vite-plus/test/browser";
import { WorkspaceTools } from "../shell/WorkspaceTabs";
import "~/index.css";
import { EnvironmentId, type ResearchStudyState } from "@ntpo/contracts";
import { scopeThreadRef } from "@ntpo/client-runtime/environment";
import { it, expect, vi } from "vite-plus/test";
import { fakeTimers, render } from "../../../test/render";
import { ResearchHarness, researchLocaleScope } from "../harness.testkit";
import {
  createFakeResearch,
  ok,
  PROJECT_ID,
  THREAD_ID,
  threadContextFixture,
  deferred,
} from "../fixtures.testkit";
import { liveStudyFixture, runningStudyStateFixture } from "../shell/researchBoard.testkit";
import { StudyJournal } from "../study/StudyJournal";
import { LiveRunMonitor } from "./LiveRunMonitor";
import { ResearchLiveBoard } from "./ResearchLiveBoard";
import { ThreadActions } from "./ResearchChatActions";
import { buildStudyInterviewPrompt } from "../study/studyInterview";
import { parseInterview } from "../study/parseInterview";

const history = vi.hoisted(() => ({
  messages: [] as { role: string; text: string; streaming?: boolean }[],
}));
vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  useThreadProjection: () => ({ projection: { messages: history.messages } }),
  useQuietThreadProjection: () => ({ projection: { messages: history.messages } }),
}));

it("recovers an interview prompt after Home without a form flag but ignores ordinary lists", async () => {
  using _locale = researchLocaleScope("ko");
  const threadRef = scopeThreadRef(EnvironmentId.make("resume"), THREAD_ID);
  const fake = createFakeResearch({
    studyStateGet: () =>
      ok({ ...runningStudyStateFixture(), study: null, runs: [], questions: [] }),
    workspaceStateGet: () => ok({ payloadJson: null, updatedAt: null }),
  });
  history.messages = [
    {
      role: "user",
      text: buildStudyInterviewPrompt({
        topic: "표본 크기",
        ko: true,
        interviewFirst: true,
        inspectRepo: false,
      }),
    },
    { role: "assistant", text: "안내\n표본은 몇 개로 할까요?\n1) 10개\n2. 50개\n3. 직접 정하기" },
  ];
  try {
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <ThreadActions threadRef={threadRef} projectId={PROJECT_ID} saved />
      </ResearchHarness>,
    );
    await expect.element(screen.getByRole("button", { name: "2. 50개" })).toBeVisible();
    expect(fake.inputsOf("studyConfigure")).toHaveLength(0);
    for (const block of [
      "Q?\n1. x\n3. z",
      "Q?\n1. x\n2. y\n3. z\n4. a\n5. b",
      "Q?\n1. x\n2. y\nQ?\n1) z\n2) t",
      "~~~\nQ?\n1. a\n2. b\n~~~",
    ])
      expect(parseInterview(block)).toBeNull();
  } finally {
    history.messages = [];
  }
});

it("uses the target elapsed duration, goal direction and actual optional follow-up", async () => {
  using _locale = researchLocaleScope("ko");
  const run = runningStudyStateFixture().runs[0]!;
  const progress = {
    currentStep: 2 as const,
    completedSamples: 1,
    totalSamples: 2,
    stepStartedAt: 9999999999999,
    stepElapsedMs: 65000,
    partialBaseline: 10,
    partialCondition: 8,
  };
  await using screen = await render(
    <LiveRunMonitor
      metric="elapsed_ms"
      machine={undefined}
      run={{ ...run, liveProgress: progress }}
      unit="ms"
      direction="lower_is_better"
      hasFollowUp={false}
      onCancel={null}
    />,
  );
  await expect.element(screen.getByText("1:05")).toBeVisible();
  const change = screen.getByText(/-20% · 개선/);
  await expect.element(change).toHaveAttribute("data-trend", "better");
  expect(
    change.element().compareDocumentPosition(screen.getByRole("figure").element()) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(screen.getByRole("listitem").all()).toHaveLength(3);
  await screen.rerender(
    <LiveRunMonitor
      metric="elapsed_ms"
      machine={undefined}
      run={{ ...run, liveProgress: { ...progress, currentStep: 3, hasFollowUp: true } }}
      unit="ms"
      direction="higher_is_better"
      hasFollowUp={false}
      onCancel={null}
    />,
  );
  await expect.element(screen.getByText(/-20% · 악화/)).toHaveAttribute("data-trend", "worse");
  expect(screen.getByText("후속 탐색").element().closest("li")?.getAttribute("aria-current")).toBe(
    "step",
  );
  await screen.rerender(
    <LiveRunMonitor
      metric="elapsed_ms"
      machine={undefined}
      run={{ ...run, liveProgress: { ...progress, partialBaseline: 0, reviewing: true } }}
      unit="ms"
      direction="higher_is_better"
      hasFollowUp={false}
      onCancel={null}
    />,
  );
  expect(
    screen.getByText("판정 · 보고서").element().closest("li")?.getAttribute("aria-current"),
  ).toBe("step");
  await expect.element(screen.getByText(/잠정 변화 \+8 ms · 개선/)).toBeVisible();
  expect(screen.getByRole("progressbar").all()).toHaveLength(0);
});

it("uses completed assistant suggestions for this run and keeps manual display choices isolated", async () => {
  using _locale = researchLocaleScope("ko");
  const thread = scopeThreadRef(EnvironmentId.make("live-views"), THREAD_ID);
  const run = liveStudyFixture(runningStudyStateFixture()).runs[0]!;
  const monitor = (runId: string) => (
    <LiveRunMonitor
      thread={thread}
      run={{ ...run, runId, liveProgress: { ...run.liveProgress! } }}
      metric="elapsed_ms"
      machine={undefined}
      unit="ms"
      direction="lower_is_better"
      hasFollowUp={false}
      onCancel={null}
    />
  );
  history.messages = [
    { role: "assistant", text: '<!-- ntpo:view {"runId":"run_1","view":"table"} -->' },
    { role: "user", text: "NTPO_VIEW run_1 summary" },
    { role: "assistant", text: "NTPO_VIEW run_1 chart", streaming: true },
  ];
  try {
    await using screen = await render(monitor("run_1"));
    const table = screen.getByRole("table");
    const chart = screen.getByRole("figure");
    const select = async (name: string) => {
      await screen.getByRole("combobox", { name: "측정값 표시" }).click();
      await page.getByRole("option", { name, exact: true }).click();
    };
    expect(table.element().textContent).toMatch(/42.*29/);
    await expect.element(screen.getByText("AI 제안 · 비교표")).toBeVisible();
    await select("요약");
    history.messages = [{ role: "assistant", text: "NTPO_VIEW run_1 chart" }];
    await screen.rerender(monitor("run_1"));
    await expect.element(chart).not.toBeInTheDocument();
    await expect.element(table).not.toBeInTheDocument();
    await expect.element(screen.getByText(/잠정 변화 -31%/)).toBeVisible();
    await screen.rerender(monitor("run_2"));
    await expect.element(chart).toBeVisible();
    expect(screen.getByText(/AI 제안/).all()).toHaveLength(0);
    await screen.rerender(monitor("run_1"));
    await expect.element(chart).not.toBeInTheDocument();
    await select("자동");
    await expect.element(chart).toBeVisible();
    await expect.element(screen.getByText("AI 제안 · 그래프")).toBeVisible();
    history.messages = [{ role: "assistant", text: "NTPO_VIEW run_1 execute" }];
    await screen.rerender(monitor("run_1"));
    await expect.element(chart).toBeVisible();
    expect(screen.getByText(/AI 제안/).all()).toHaveLength(0);
  } finally {
    history.messages = [];
  }
});

it("composes a suggested plot with the latest real values and restores it after a manual view", async () => {
  using _locale = researchLocaleScope("ko");
  const thread = scopeThreadRef(EnvironmentId.make("live-compose"), THREAD_ID);
  const run = liveStudyFixture(runningStudyStateFixture()).runs[0]!;
  const monitor = (partialBaseline: number | null, partialCondition: number | null) => (
    <LiveRunMonitor
      thread={thread}
      run={{ ...run, liveProgress: { ...run.liveProgress!, partialBaseline, partialCondition } }}
      metric="elapsed_ms"
      machine={undefined}
      unit="ms"
      direction="lower_is_better"
      hasFollowUp={false}
      onCancel={null}
    />
  );
  history.messages = [
    { role: "assistant", text: "NTPO_VIEW run_1 table" },
    {
      role: "assistant",
      text: '<!-- ntpo:monitor {"runId":"run_1","blocks":[{"axis":"extent","layers":["link","points"]},"table","summary"]} -->',
    },
    { role: "assistant", text: "NTPO_VIEW run_2 table" },
    { role: "assistant", text: "다음 질문에 대한 답변이에요." },
    { role: "user", text: "NTPO_VIEW run_1 chart" },
    { role: "assistant", text: "NTPO_VIEW run_1 summary", streaming: true },
  ];
  try {
    await using screen = await render(monitor(null, null));
    const title = screen.getByRole("heading", { name: "실행 시간" });
    const plot = screen.getByRole("figure", { name: "측정값 비교 그림" });
    const delta = screen.getByText(/잠정 변화/);
    const select = screen.getByRole("combobox", { name: "측정값 표시" });
    const table = screen.getByRole("table");
    expect(title.query()).toBeNull();
    await screen.rerender(monitor(42, null));
    await expect.element(screen.getByText("42", { exact: true })).toBeVisible();
    expect(plot.query()).toBeNull();
    expect(delta.query()).toBeNull();
    await screen.rerender(monitor(42, 29));
    expect(title.all()).toHaveLength(1);
    await expect.element(plot).toBeVisible();
    expect(delta.all()).toHaveLength(1);
    expect(
      delta.element().compareDocumentPosition(plot.element()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(delta.element().textContent).toContain("-31%");
    await screen.getByText("비교표", { exact: true }).click();
    await expect.element(table).toBeVisible();
    expect(table.element().textContent).toMatch(/42.*29/);
    await screen.rerender(monitor(42, 21));
    expect(table.element().textContent).toMatch(/42.*21/);
    expect(delta.element().textContent).toContain("-50%");
    await select.click();
    await page.getByRole("option", { name: "그래프" }).click();
    await expect.element(screen.getByRole("figure", { name: "측정값 비교 차트" })).toBeVisible();
    expect(plot.query()).toBeNull();
    await select.click();
    await page.getByRole("option", { name: "자동" }).click();
    await expect.element(plot).toBeVisible();
    history.messages = [
      ...history.messages,
      {
        role: "assistant",
        text: '<!-- ntpo:monitor {"runId":"run_1","blocks":["table"],"value":999} -->',
      },
    ];
    await screen.rerender(monitor(42, 21));
    await expect.element(screen.getByRole("figure", { name: "측정값 비교 차트" })).toBeVisible();
    expect(screen.getByText(/AI 제안|999/).all()).toHaveLength(0);
  } finally {
    history.messages = [];
  }
});

it("compares only available means, handles percentage points and stops reporting stale remote progress", async () => {
  using _locale = researchLocaleScope("en");
  const run = liveStudyFixture(runningStudyStateFixture()).runs[0]!;
  const display = (
    partialBaseline: number,
    partialCondition: number | null,
    disconnected = false,
  ) => (
    <LiveRunMonitor
      run={{
        ...run,
        targetMode: "ssh",
        transportState: disconnected ? "disconnected" : "running",
        liveProgress: { ...run.liveProgress!, partialBaseline, partialCondition },
      }}
      metric="Accuracy"
      unit="%"
      machine="compute-lab"
      direction="higher_is_better"
      hasFollowUp={false}
      onCancel={null}
    />
  );
  await using screen = await render(display(87, null));
  await expect.element(screen.getByText("87", { exact: true })).toBeVisible();
  expect(screen.getByRole("figure").all()).toHaveLength(0);
  expect(screen.getByRole("combobox").all()).toHaveLength(0);
  await screen.rerender(display(87, 90));
  await expect.element(screen.getByText(/\+3 pp · Improved/)).toBeVisible();
  await expect.element(screen.getByRole("figure")).toBeVisible();
  await screen.rerender(display(-10, -7));
  await expect.element(screen.getByText(/\+3 pp · Improved/)).toBeVisible();
  expect(screen.getByRole("figure").element().textContent).toMatch(/-10.*-7/);
  await screen.rerender(display(87, 90, true));
  expect(screen.getByRole("status").element().textContent).toContain("Disconnected");
  expect(screen.getByRole("figure").all()).toHaveLength(0);
  expect(screen.getByRole("progressbar").all()).toHaveLength(0);
});

it("drafts a scoped live explanation with closed means and preserves an existing chat draft", async () => {
  using _locale = researchLocaleScope("ko");
  const thread = scopeThreadRef(EnvironmentId.make("live-explain"), THREAD_ID);
  const state = liveStudyFixture(runningStudyStateFixture());
  const store = useComposerDraftStore.getState();
  const prompt = () => store.getComposerDraft(thread)?.prompt;
  const fake = createFakeResearch({});
  store.setPrompt(thread, "내 초안");
  try {
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <StudyJournal
          thread={thread}
          state={state}
          onRun={vi.fn()}
          onBranch={vi.fn()}
          onOpen={vi.fn()}
          onChange={vi.fn()}
        />
      </ResearchHarness>,
    );
    const request = screen.getByRole("button", { name: "AI 설명 요청 초안" });
    await request.click();
    expect(prompt()).toBe("내 초안");
    store.clearComposerContent(thread);
    await request.click();
    expect(prompt()).toContain('<!-- ntpo:monitor {"runId":"run_1","blocks":');
    expect(prompt()).toContain('"completedSamples": 2');
    expect(prompt()).toContain('"totalSamples": 5');
    expect(prompt()).toContain('"partialBaseline": 42');
    expect(prompt()).toContain('"partialCondition": 29');
    expect(prompt()).toContain('"direction": "lower_is_better"');
    expect(prompt()).not.toMatch(/sample 3 started|check memory|elapsed_ms=|stdout|stderr/);
  } finally {
    store.clearComposerContent(thread);
  }
});

it("drafts a custom monitor from its display menu without replacing chat content or a manual view", async () => {
  using _locale = researchLocaleScope("ko");
  const thread = scopeThreadRef(EnvironmentId.make("live-request"), THREAD_ID);
  const state = liveStudyFixture(runningStudyStateFixture());
  const fake = createFakeResearch({
    threadContext: () => ok(threadContextFixture()),
    workspaceStateGet: () => ok({ payloadJson: null, updatedAt: null }),
    studyStateGet: () => ok(state),
    studyTick: () => ok(state),
  });
  const store = useComposerDraftStore.getState();
  const prompt = () => store.getComposerDraft(thread)?.prompt;
  store.setPrompt(thread, "내 초안");
  try {
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <ResearchLiveBoard threadRef={thread} projectId={PROJECT_ID} />
      </ResearchHarness>,
    );
    const select = screen.getByRole("combobox", { name: "측정값 표시" });
    const choose = async (name: string) => {
      await select.click();
      await page.getByRole("option", { name, exact: true }).click();
    };
    await choose("비교표");
    await choose("AI 맞춤 보기 요청…");
    await expect.element(screen.getByRole("alert")).toBeVisible();
    expect(prompt()).toBe("내 초안");
    store.clearComposerContent(thread);
    await choose("AI 맞춤 보기 요청…");
    expect(prompt()).toContain('<!-- ntpo:monitor {"runId":"run_1","blocks":');
    expect(prompt()).toContain(state.study!.hypothesis);
    expect(prompt()).toContain('"partialCondition": 29');
    expect(prompt()).not.toMatch(/sample 3 started|check memory|elapsed_ms=|stdout|stderr/);
    await expect.element(select).toHaveTextContent("비교표");
    await expect.element(screen.getByRole("table")).toBeVisible();
    expect(screen.getByRole("alert").all()).toHaveLength(0);
    expect(fake.inputsOf("studyRunCancel")).toHaveLength(0);
    await choose("자동");
  } finally {
    store.clearComposerContent(thread);
  }
});

it("reads server observations for SSH every five seconds without starting extra probes or overlapping reads", async () => {
  using _locale = researchLocaleScope("ko");
  using _clock = fakeTimers();
  const base = runningStudyStateFixture();
  const active: ResearchStudyState = {
    ...base,
    questions: [],
    targets: [{ ...localTarget, mode: "ssh", sshHost: "compute-lab" }],
    runs: base.runs.map((r) => ({ ...r, targetMode: "ssh" })),
  };
  const hold = deferred<void>();
  let reads = 0;
  const fake = createFakeResearch({
    threadContext: () => ok(threadContextFixture()),
    workspaceStateGet: () => ok({ payloadJson: null, updatedAt: null }),
    studyStateGet: async () => {
      if (++reads > 1) await hold.promise;
      return ok(active);
    },
  });
  const threadRef = scopeThreadRef(EnvironmentId.make("remote"), THREAD_ID);
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <ResearchLiveBoard threadRef={threadRef} projectId={PROJECT_ID} />
    </ResearchHarness>,
  );
  await expect.element(screen.getByText("compute-lab")).toBeVisible();
  await vi.advanceTimersByTimeAsync(4999);
  expect(reads).toBe(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(reads).toBe(2);
  await vi.advanceTimersByTimeAsync(10000);
  expect(reads).toBe(2);
  expect(fake.inputsOf("studyTick")).toHaveLength(0);
  hold.resolve();
});

it("surfaces a related running study on desktop and preserves a narrow chat", async () => {
  using _locale = researchLocaleScope("ko");
  const data = runningStudyStateFixture();
  const fake = createFakeResearch({
    studyStateGet: () =>
      ok({
        ...data,
        runs: [],
        questions: [],
        relatedStudyIds: ["other"],
        relatedActivity: { studyId: "other", status: "running" },
      }),
  });
  const select = vi.fn();
  const open = vi.fn();
  await page.viewport(1150, 760);
  await using screen = await render(
    <ResearchHarness fake={fake}>
      <WorkspaceTools
        projectId={PROJECT_ID}
        studyId={undefined}
        drafting={false}
        current="files"
        terminalOpen={false}
        onBoard={open}
        select={select}
      />
    </ResearchHarness>,
  );
  const badge = screen.getByText("실행 중", { exact: true });
  await expect.element(badge).toBeVisible();
  expect(open).not.toHaveBeenCalled();
  await page.viewport(540, 760);
  await expect.element(badge).not.toBeInTheDocument();
  await page.viewport(1150, 760);
  await badge.click();
  expect(select).toHaveBeenCalledWith("other");
  expect(open).toHaveBeenCalledOnce();
});

it("opens a full review from the inline prompt without submitting, then returns to split", async () => {
  using _locale = researchLocaleScope("ko");
  const threadRef = scopeThreadRef(EnvironmentId.make("inline-full"), THREAD_ID);
  const before = useRightPanelStore.getState();
  const base = studyStateFixture();
  const fake = createFakeResearch({
    threadContext: () => ok(threadContextFixture()),
    workspaceStateGet: () => ok({ payloadJson: null, updatedAt: null }),
    studyStateGet: () =>
      ok({
        ...base,
        targets: [localTarget],
        study: { ...base.study!, workspaceMode: "sandbox", expiresAt: 1797235200000, samples: 3 },
      }),
  });
  const root = document.documentElement;
  const dark = root.classList.contains("dark");
  root.classList.add("dark");
  await page.viewport(1090, 1050);
  try {
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <ThreadActions threadRef={threadRef} projectId={PROJECT_ID} saved />
      </ResearchHarness>,
    );
    await screen.getByRole("button", { name: "전체 창에서 검토 · 승인" }).click();
    const panel = () => useRightPanelStore.getState().byThreadKey[scopedThreadKey(threadRef)];
    expect(panel()?.maximized).toBe(true);
    await screen.rerender(
      <ResearchHarness fake={fake}>
        <div
          className="flex h-[96vh] min-w-0 flex-col bg-background text-foreground"
          style={{ width: "calc(100vw - 32px)" }}
        >
          <ResearchLiveBoard threadRef={threadRef} projectId={PROJECT_ID} />
        </div>
      </ResearchHarness>,
    );
    await expect.element(screen.getByTestId("v2-confirm")).toBeVisible();
    expect(screen.getByText("이 컴퓨터", { exact: true }).query()).toBeNull();
    await captureBoard("review");
    await screen.getByRole("button", { name: "대화 함께 보기" }).click();
    expect(panel()?.maximized).toBeFalsy();
    expect(panel()?.isOpen).toBe(true);
    expect(fake.inputsOf("questionV2Answer")).toHaveLength(0);
  } finally {
    root.classList.toggle("dark", dark);
    useRightPanelStore.setState(before, true);
  }
});

it("shows only the automatic stages, ignoring saved custom stages, with no way to edit them", async () => {
  using _locale = researchLocaleScope("ko");
  const fake = createFakeResearch({
    workspaceStateGet: () =>
      ok({
        payloadJson: JSON.stringify({
          presetId: "analysis",
          manualActiveId: "custom",
          stages: [
            { id: "design", label: "질문 정의", bind: "design" },
            { id: "custom", label: "자료 수집", bind: "custom" },
          ],
        }),
        updatedAt: 1,
      }),
  });
  const root = document.documentElement;
  const dark = root.classList.contains("dark");
  root.classList.add("dark");
  await page.viewport(940, 300);
  try {
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <div className="bg-background p-4 text-foreground" style={{ width: "calc(100vw - 48px)" }}>
          <StudyStageFlow state={studyStateFixture()} />
        </div>
      </ResearchHarness>,
    );
    await expect.element(screen.getByText("계획 승인")).toBeVisible();
    await expect.element(screen.getByText("승인 필요")).toBeVisible();
    await captureBoard("stages");
    await screen.rerender(
      <ResearchHarness fake={fake}>
        <StudyStageFlow state={studyStateFixture()} draft={initialSetup} />
      </ResearchHarness>,
    );
    await expect.element(screen.getByText("작성 중")).toBeVisible();
    expect(screen.getByText("자료 수집").query()).toBeNull();
    expect(screen.getByRole("button", { name: "단계 편집" }).query()).toBeNull();
    expect(fake.inputsOf("workspaceStateGet")).toHaveLength(0);
  } finally {
    root.classList.toggle("dark", dark);
  }
});
