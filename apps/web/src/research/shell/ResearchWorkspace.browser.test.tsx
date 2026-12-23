import { setNtpoRuntimeFeatureOverride } from "@ntpo/shared/ntpoFeatures";
import { SingleBoardClose } from "~/components/SingleBoardHeader";
import { localTarget, captureBoard, liveStudyFixture } from "./researchBoard.testkit";
import { RegistryContext } from "@effect/atom-react";
import { AtomRegistry } from "effect/reactivity";
import type { PendingThreadRequests } from "@ntpo/client-runtime/state/thread-requests";
import { scopedThreadKey, scopeThreadRef } from "@ntpo/client-runtime/environment";
import {
  EnvironmentId,
  RuntimeRequestId,
  type ResearchStudyState,
  type ScopedThreadRef,
} from "@ntpo/contracts";
import { Atom } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { useRightPanelStore } from "~/rightPanelStore";
import { useTerminalUiStateStore } from "~/terminalUiStateStore";
import { fakeTimers, render } from "../../../test/render";
import {
  compassFixture,
  createFakeResearch,
  deferred,
  directionPreviewFixture,
  ok,
  PROJECT_ID,
  reportDocumentFixture,
  reviewFixture,
  THREAD_ID,
  threadContextFixture,
} from "../fixtures.testkit";
import { ResearchHarness, researchLocaleScope } from "../harness.testkit";
import { ThreadActions } from "../board/ResearchChatActions";
import {
  TestPanel,
  studyStateFixture,
  runningStudyStateFixture,
  reviewedStudyFixture,
} from "./researchBoard.testkit";
import { setWorkspaceView } from "./workspaceView";
import { ResearchThreadChrome } from "./ResearchWorkspace";

const state = vi.hoisted(() => ({
  terminalAllowed: true,
  replies: [] as { role: string; text: string }[],
  pending: null as unknown,
  followed: [] as string[],
}));

vi.mock("~/state/entities", async (original) => ({
  ...(await original<typeof import("~/state/entities")>()),
  useThreadProjection: () => ({ projection: { messages: state.replies } }),
}));

vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => state.terminalAllowed,
}));
vi.mock(import("~/state/threads"), async (original) => ({
  ...(await original()),
  environmentThreadDetails: {
    ...(await original()).environmentThreadDetails,
    pendingRequestsAtom: (ref: ScopedThreadRef) => {
      state.followed.push(scopedThreadKey(ref));
      return state.pending as never;
    },
  },
}));

let nextEnvironment = 0;

function setup(input: {
  readonly reports: boolean;
  readonly openReport?: boolean;
  readonly approvals?: number;
  readonly terminal?: boolean;
  readonly draft?: boolean;
  readonly study?: ResearchStudyState;
}) {
  nextEnvironment += 1;
  state.terminalAllowed = input.terminal ?? true;
  state.followed = [];
  state.pending = Atom.make<PendingThreadRequests | null>({
    approvals: Array.from({ length: input.approvals ?? 0 }, (_, index) => ({
      requestId: RuntimeRequestId.make(`req-${index}`),
      requestKind: "command" as const,
      createdAt: "2026-12-05T01:00:00.000Z",
      responseCapability: "live" as const,
    })),
    userInputs: [],
  });
  const threadRef = scopeThreadRef(EnvironmentId.make(`env-${nextEnvironment}`), THREAD_ID);
  if (input.openReport) setWorkspaceView(scopedThreadKey(threadRef), "report");
  const fake = createFakeResearch({
    threadContext: () => ok(threadContextFixture()),
    compassGet: () => ok(compassFixture()),
    directionContextPreview: () => ok(directionPreviewFixture()),
    reportList: () => ok({ reports: input.reports ? [reportDocumentFixture().version] : [] }),
    reviewGet: () => ok(reviewFixture()),
    reportRead: () => ok(reportDocumentFixture()),
    reviewFeedbackHistory: () => ok([]),
    workspaceStateGet: () => ok({ payloadJson: null, updatedAt: null }),
    studyStateGet: () => ok(input.study ?? studyStateFixture()),
  });
  return { fake, threadRef, detailRef: input.draft === true ? null : threadRef };
}

function Shell(props: { readonly setup: ReturnType<typeof setup> }) {
  return (
    <ResearchHarness fake={props.setup.fake}>
      <div className="flex h-[36rem] flex-col">
        <ResearchThreadChrome
          threadRef={props.setup.threadRef}
          detailRef={props.setup.detailRef}
          projectId={PROJECT_ID}
        />
        <div data-testid="chat-center" className="relative flex min-h-0 min-w-0 flex-1">
          chat
        </div>
        <div className="grid shrink-0">
          <div className="min-h-0">
            <aside data-terminal-owner="drawer" data-testid="drawer" style={{ height: "80px" }} />
          </div>
        </div>
      </div>
      <TestPanel setup={props.setup} />
    </ResearchHarness>
  );
}

describe("Draft A workspace", () => {
  it("keeps chat visible when opening the board and toggling the terminal drawer", async () => {
    using _locale = researchLocaleScope("ko");
    const shell = setup({ reports: false });
    await using screen = await render(<Shell setup={shell} />);
    const board = screen.getByRole("button", { name: "연구 보드" });
    await expect.element(board).toHaveAttribute("aria-pressed", "false");
    await board.click();
    await expect.element(screen.getByRole("region", { name: "연구 보드" })).toBeVisible();
    await expect.element(screen.getByTestId("chat-center")).toBeVisible();
    const terminal = screen.getByRole("button", { name: "터미널" });
    await terminal.click();
    await expect.element(terminal).toHaveAttribute("aria-pressed", "true");
    await expect.element(screen.getByTestId("chat-center")).toBeVisible();
    await terminal.click();
    expect(
      useTerminalUiStateStore.getState().terminalUiStateByThreadKey[
        scopedThreadKey(shell.threadRef)
      ]?.terminalOpen,
    ).toBe(false);
  });
  it("opens linked reports alongside conversation and restores the split", async () => {
    using _locale = researchLocaleScope("ko");
    const base = studyStateFixture();
    const shell = setup({
      reports: true,
      openReport: true,
      study: { ...base, latestReportId: reportDocumentFixture().version.reportId },
    });
    await using screen = await render(<Shell setup={shell} />);
    await expect.element(screen.getByText("온도 4가 가장 높아요.")).toBeVisible();
    await expect.element(screen.getByTestId("chat-center")).toBeVisible();
    await screen.getByRole("button", { name: "전체 창", exact: true }).click();
    await screen.getByRole("button", { name: "대화 함께 보기" }).click();
    expect(
      useRightPanelStore.getState().byThreadKey[scopedThreadKey(shell.threadRef)]?.maximized ??
        false,
    ).toBe(false);
    await screen.getByRole("button", { name: "연구 도구 더보기" }).click();
    await page.getByRole("menuitem", { name: "연구 목표" }).click();
    await expect.element(page.getByTestId("compass-goal")).toBeVisible();
  });
  it("omits the terminal control when not allowed", async () => {
    using _locale = researchLocaleScope("ko");
    const shell = setup({ reports: false, terminal: false });
    await using screen = await render(<Shell setup={shell} />);
    expect(screen.getByRole("button", { name: "터미널" }).all()).toHaveLength(0);
    await expect.element(screen.getByRole("button", { name: "연구 보드" })).toBeVisible();
  });
  it("never follows a draft's thread the server has not created yet", async () => {
    using _locale = researchLocaleScope("ko");
    const shell = setup({ reports: false, approvals: 2, draft: true });
    await using screen = await render(<Shell setup={shell} />);
    await expect.element(screen.getByRole("button", { name: "연구 보드" })).toBeVisible();
    await expect.element(screen.getByTestId("compass-goal")).not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("status").filter({ hasText: "승인을 기다리는 요청" }))
      .not.toBeInTheDocument();
    expect(state.followed).toEqual([]);
  });

  it("keeps chat independent of other reports and remembers a closed right pane", async () => {
    using _locale = researchLocaleScope("ko");
    await page.viewport(1100, 760);
    const shell = setup({ reports: true });
    const threadKey = scopedThreadKey(shell.threadRef);
    await using screen = await render(<Shell setup={shell} />);
    const panel = () => useRightPanelStore.getState().byThreadKey[threadKey];
    const review = screen.getByRole("button", { name: "연구 보드", exact: true });
    await expect.element(review).toHaveAttribute("aria-pressed", "false");
    expect(panel()?.isOpen).not.toBe(true);
    await expect.element(review.getByText("승인 대기")).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "연구 보드" }))
      .toHaveAttribute("aria-pressed", "false");
    expect(shell.fake.inputsOf("reportList")).toHaveLength(0);
    await review.click();
    await expect.element(review).toHaveAttribute("aria-pressed", "true");
    expect(panel()?.activeSurfaceId).toBe("research");
    expect(panel()?.maximized).toBe(true);
    await screen.getByRole("button", { name: "대화 함께 보기" }).click();
    expect(panel()?.maximized).toBeFalsy();
    await review.click();
    await screen.rerender(<div />);
    await screen.rerender(<Shell setup={shell} />);
    await expect.element(review).toHaveAttribute("aria-pressed", "false");
    expect(panel()?.isOpen).toBe(false);
  });

  it("uses the available right pane actions without losing the center selection", async () => {
    using _locale = researchLocaleScope("ko");
    const shell = setup({ reports: false });
    const files = vi.fn(() => useRightPanelStore.getState().open(shell.threadRef, "files"));
    const diff = vi.fn(() => useRightPanelStore.getState().open(shell.threadRef, "diff"));
    await using screen = await render(
      <ResearchHarness fake={shell.fake}>
        <ResearchThreadChrome
          threadRef={shell.threadRef}
          detailRef={shell.detailRef}
          onFiles={files}
          onDiff={diff}
        />
      </ResearchHarness>,
    );
    const filesButton = screen.getByRole("button", { name: "파일", exact: true });
    await filesButton.click();
    await expect.element(filesButton).toHaveAttribute("aria-pressed", "true");
    await screen.getByRole("button", { name: "변경", exact: true }).click();
    expect(diff).toHaveBeenCalledOnce();
    await expect.element(filesButton).toHaveAttribute("aria-pressed", "false");
    await expect
      .element(screen.getByRole("button", { name: "연구 보드" }))
      .toHaveAttribute("aria-pressed", "false");
  });

  it("sends one study tick per poll while the panel and the report view both show the study", async () => {
    using _locale = researchLocaleScope("ko");
    using _timers = fakeTimers();
    const base = setup({ reports: true, openReport: true });
    const reconciling = ok({
      ...studyStateFixture(),
      coordinator: { mode: "local", status: "reconciling", epoch: 1, message: "" },
    } satisfies ResearchStudyState);
    let ticks = 0;
    const shell = {
      ...base,
      fake: {
        ...base.fake,
        calls: {
          ...base.fake.calls,
          studyStateGet: async () => reconciling,
          studyTick: async () => {
            ticks += 1;
            return reconciling;
          },
        },
      },
    };
    useRightPanelStore.getState().open(shell.threadRef, "research");
    await using screen = await render(<Shell setup={shell} />);
    const panel = screen.getByTestId("research-panel");
    await expect.element(panel.getByText("반복 횟수를 줄이면 실행 시간이 짧아진다")).toBeVisible();
    await vi.advanceTimersByTimeAsync(1500);
    expect(ticks).toBe(1);
    useRightPanelStore.getState().close(shell.threadRef);
    await expect.element(panel).not.toBeInTheDocument();
    await vi.advanceTimersByTimeAsync(6000);
    expect(ticks).toBe(1);
  });
  it("shows one active question in the board and preserves the chat", async () => {
    using _locale = researchLocaleScope("ko");
    const shell = setup({ reports: true, openReport: true });
    await using screen = await render(<Shell setup={shell} />);
    await expect.element(screen.getByTestId("v2-confirm")).toBeVisible();
    await expect.element(screen.getByText("연구 기록", { exact: true })).not.toBeInTheDocument();
    await expect.element(screen.getByTestId("chat-center")).toBeVisible();
    expect(shell.fake.inputsOf("questionV2Answer")).toHaveLength(0);
  });
  it("keeps the target visible and the selected reservation in details in a narrow decision pane", async () => {
    using _locale = researchLocaleScope("ko");
    const shell = setup({ reports: true, openReport: true });
    useRightPanelStore.getState().open(shell.threadRef, "research");
    await using screen = await render(
      <div style={{ width: 228 }}>
        <ResearchHarness fake={shell.fake}>
          <TestPanel setup={shell} />
        </ResearchHarness>
      </div>,
    );
    const panel = screen.getByTestId("research-panel");
    const conditions = panel.getByRole("group", { name: "실행 조건" });
    await expect.element(conditions.getByText("local-machine")).toBeVisible();
    await conditions.getByText("실행 상세").click();
    await expect.element(conditions.getByText("CPU 시간 30 ms / 100 ms")).toBeVisible();
    await userEvent.click(panel.getByRole("radio", { name: /최소 점검 실행/ }));
    await expect.element(conditions.getByText("CPU 시간 15 ms / 100 ms")).toBeVisible();
    expect(panel.element().scrollWidth).toBeLessThanOrEqual(panel.element().clientWidth);
    expect(shell.fake.inputsOf("questionV2Answer")).toHaveLength(0);
  });

  it("recalls the recorded decision and measured values without repeating controls", async () => {
    using _locale = researchLocaleScope("ko");
    const study = runningStudyStateFixture();
    const shell = setup({
      reports: true,
      openReport: true,
      study: {
        ...study,
        questions: study.questions.map((q) => ({
          ...q,
          status: "confirmed",
          chosenOptionId: "o1",
        })),
        runs: study.runs.map((run) => ({
          ...run,
          status: "completed",
          execution: "completed",
          baselineValue: 10,
          conditionValue: 0,
          unit: "ms",
          finishedAt: 1400,
        })),
      },
    });
    useRightPanelStore.getState().open(shell.threadRef, "research");
    await using screen = await render(<Shell setup={shell} />);
    const panel = screen.getByTestId("research-panel");
    const heading = panel.getByRole("heading", { name: "실험 요약" });
    await expect.element(heading).toBeVisible();
    const record = heading.element().closest("section")!.querySelectorAll("dd");
    await expect.element(panel.getByText("최근 측정")).toBeVisible();
    expect(Array.from(record, (item) => item.textContent)).toEqual([
      "어떤 실행 계획으로 진행할까요?",
      "standard · 기준선 10 ms · 0 ms",
      expect.stringContaining("표준 로컬 비교 실행"),
    ]);
    expect(panel.getByRole("button", { name: "실험 요약" }).query()).toBeNull();
  });

  it("shows the remaining budget and breakdown on request", async () => {
    using _locale = researchLocaleScope("ko");
    const shell = setup({ reports: true, openReport: true, study: runningStudyStateFixture() });
    useRightPanelStore.getState().open(shell.threadRef, "research");
    await using screen = await render(<Shell setup={shell} />);
    await screen.getByRole("button", { name: "연구 도구 더보기" }).click();
    await page.getByRole("menuitem", { name: "연구 설정" }).click();
    const dialog = page.getByRole("dialog", { name: "연구 설정" });
    const limit = dialog.getByRole("button", { name: "CPU 한도 및 사용량" });
    const balance = dialog.getByText("남은 예산", { exact: true });
    await expect.element(limit).toHaveAttribute("aria-expanded", "false");
    expect(balance.query()).toBeNull();
    await limit.click();
    await expect.element(dialog.getByRole("definition").filter({ hasText: "70 ms" })).toBeVisible();
    const held = dialog.getByText("예약", { exact: true });
    await expect.element(held).toBeVisible();
    await expect.element(dialog.getByRole("definition").filter({ hasText: "30 ms" })).toBeVisible();
    await expect.element(balance).toBeVisible();
  });

  it("shows the study header and run log once, in the research panel while it is open", async () => {
    using _locale = researchLocaleScope("ko");
    const shell = setup({ reports: true, openReport: true, study: runningStudyStateFixture() });
    useRightPanelStore.getState().open(shell.threadRef, "research");
    await using screen = await render(<Shell setup={shell} />);
    const panel = screen.getByTestId("research-panel");
    await expect.element(panel.getByRole("button", { name: "실행 중지 요청" })).toBeVisible();
    expect(document.querySelectorAll("[data-run-id]").length).toBe(1);
    await screen.getByRole("button", { name: "연구 도구 더보기" }).click();
    await page.getByRole("menuitem", { name: "연구 설정" }).click();
    await expect.element(page.getByRole("combobox", { name: "장비 운용 정책" })).toBeVisible();
  });
});

it("keeps study interview question across tabs and omits manual setup fields", async () => {
  using _locale = researchLocaleScope("ko");
  const shell = setup({
    reports: false,
    study: { ...studyStateFixture(), study: null, questions: [], runs: [] },
  });
  await using screen = await render(<Shell setup={shell} />);
  const report = screen.getByRole("button", { name: "연구 보드" });
  await report.click();
  expect(screen.getByRole("button", { name: "직접 항목 입력" }).query()).toBeNull();
  expect(screen.getByRole("button", { name: "시간 측정 예제 넣기" }).query()).toBeNull();
  const question = screen.getByRole("textbox", { name: "처음 질문" });
  await question.fill("캐싱이 지연을 줄인다");
  await screen.getByRole("button", { name: "연구 보드" }).click();
  await report.click();
  await expect.element(question).toHaveValue("캐싱이 지연을 줄인다");
});

it("offers a retry when reading the study fails", async () => {
  using _locale = researchLocaleScope("ko");
  const base = setup({ reports: false });
  let offline = true;
  const shell = {
    ...base,
    fake: {
      ...base.fake,
      calls: {
        ...base.fake.calls,
        studyStateGet: async () =>
          offline
            ? ({ ok: false, failure: { kind: "unavailable", message: "offline" } } as const)
            : ok(studyStateFixture()),
      },
    },
  };
  await using screen = await render(<Shell setup={shell} />);
  await screen.getByRole("button", { name: "연구 보드" }).click();
  const retry = screen.getByRole("button", { name: "다시 시도" });
  await expect.element(retry).toBeVisible();
  offline = false;
  await retry.click();
  await expect.element(screen.getByText("반복 횟수를 줄이면 실행 시간이 짧아진다")).toBeVisible();
});

it("does not share a draft question across machines with matching project and thread ids", async () => {
  using _locale = researchLocaleScope("ko");
  const empty = { ...studyStateFixture(), study: null, questions: [], runs: [] };
  const first = setup({ reports: false, study: empty });
  const second = setup({ reports: false, study: empty });
  await using screen = await render(<Shell setup={first} />);
  const report = screen.getByRole("button", { name: "연구 보드" });
  const field = screen.getByRole("textbox", { name: "처음 질문" });
  await report.click();
  await field.fill("장비 A");
  await screen.rerender(<Shell setup={second} />);
  await report.click();
  await expect.element(field).toHaveValue("");
  await screen.rerender(<Shell setup={first} />);
  await expect.element(field).toHaveValue("장비 A");
});

it("reopens a snapshot as a fresh draft and rejects embedded execution settings", async () => {
  const { snapshot, restoreSnapshot } = await import("../study/snapshots");
  const state = runningStudyStateFixture();
  const text = snapshot(state);
  expect(text).not.toContain("baselineCommand");
  expect(text).not.toContain("stdoutTail");
  expect(restoreSnapshot(text)).toMatchObject({
    hypothesis: state.study?.hypothesis,
    baselineCommand: "",
    experimentCommand: "",
    allowSsh: false,
    showForm: true,
  });
  expect(() =>
    restoreSnapshot(
      text.replace('"version": 1', '"version": 1,"baselineCommand":"echo unexpected"'),
    ),
  ).toThrow();
});

it("saves project roles locally without persisting selected journal text", async () => {
  setNtpoRuntimeFeatureOverride("inAppBot", true);
  using _bot = { [Symbol.dispose]: () => setNtpoRuntimeFeatureOverride("inAppBot", undefined) };
  using _locale = researchLocaleScope("ko");
  const shell = setup({
    reports: true,
    openReport: true,
    study: {
      ...studyStateFixture(),
      journal: [{ entryId: "entry", kind: "note", text: "공유하지 않은 메모", createdAt: 0 }],
    },
  });
  const key = "ntpo:study-team:v1:" + JSON.stringify([shell.threadRef.environmentId, PROJECT_ID]);
  const prior = localStorage.getItem(key);
  try {
    await using screen = await render(<Shell setup={shell} />);
    const team = async () => {
      await screen.getByRole("button", { name: "연구 도구 더보기" }).click();
      expect(page.getByRole("menuitem", { name: "연구팀" }).query()).toBeNull();
      await page.getByRole("menuitem", { name: "연구 설정" }).click();
      await page.getByRole("button", { name: "연구팀", exact: true }).click();
      await page.getByText("역할 및 공유 상세", { exact: true }).click();
    };
    await team();
    const field = page.getByRole("textbox", { name: "역할 이름" });
    await field.fill("해석 담당");
    await page.getByRole("checkbox", { name: "공유하지 않은 메모" }).click();
    await page.getByRole("button", { name: "구성 저장" }).click();
    await userEvent.keyboard("{Escape}");
    await team();
    await expect.element(field).toHaveValue("해석 담당");
    expect(localStorage.getItem(key)).toContain("해석 담당");
    expect(localStorage.getItem(key)).not.toContain("공유하지 않은 메모");
  } finally {
    if (prior === null) localStorage.removeItem(key);
    else localStorage.setItem(key, prior);
  }
});

it("only accepts an assistant view suggestion for the selected run", async () => {
  const { suggestion } = await import("../study/StudyMeasurements");
  expect(suggestion("해석\nNTPO_VIEW run_1 table", "run_1")).toBe("table");
  expect(suggestion("NTPO_VIEW run_2 chart", "run_1")).toBeNull();
  expect(suggestion("NTPO_VIEW run_1 execute", "run_1")).toBeNull();
});

it("imports only marked study fields from chat without guessing the direction or reading commands", async () => {
  const { extractPlan } = await import("../study/StudyFromChat");
  expect(
    extractPlan(
      "**가설:** 읽기 시간이 줄어든다\n- 지표: 시간\n단위: ms\n명령: echo hi\n개선 방향: 미정",
    ),
  ).toEqual({ hypothesis: "읽기 시간이 줄어든다", metric: "시간", metricUnit: "ms" });
  expect(extractPlan("Direction: lower\nUnit: seconds")).toEqual({
    metricDirection: "lower_is_better",
    metricUnit: "seconds",
  });
});

it("shows the approved project folder and native samples before a run", async () => {
  using _locale = researchLocaleScope("ko");
  const state = studyStateFixture();
  if (!state.study) throw new Error("fixture");
  const study = { ...state.study, workspaceMode: "project_cwd" as const, samples: 5 };
  const shell = setup({ reports: true, openReport: true, study: { ...state, study } });
  await using screen = await render(<Shell setup={shell} />);
  const panel = screen.getByRole("group", { name: "실행 조건" });
  await expect.element(panel.getByText(/원본 폴더에서 명령/)).toBeVisible();
  await expect.element(panel.getByText(/명령당 5회/)).toBeVisible();
  await panel.getByText("실행 상세").click();
  await expect.element(panel.getByText("프로젝트 원본 폴더", { exact: true })).toBeVisible();
  expect(shell.fake.inputsOf("questionV2Answer")).toHaveLength(0);
});

it("shows the sample count before approval without exposing the run commands", async () => {
  using _locale = researchLocaleScope("ko");
  const { repeatMeasurement } = await import("../study/repeats");
  const state = studyStateFixture();
  if (!state.study) throw new Error("fixture");
  const cmd = repeatMeasurement("echo metric=3", state.study.metric, 3) ?? "";
  const shell = setup({
    reports: true,
    openReport: true,
    study: { ...state, study: { ...state.study, baselineCommand: cmd, experimentCommand: cmd } },
  });
  await using screen = await render(<Shell setup={shell} />);
  await expect.element(screen.getByText("명령당 3회 측정")).toBeVisible();
  expect(screen.getByText("echo metric=3", { exact: false }).query()).toBeNull();
  expect(shell.fake.inputsOf("questionV2Answer")).toHaveLength(0);
});

it("renders the selected run from the assistant hint and respects a manual view", async () => {
  using _locale = researchLocaleScope("ko");
  const shell = setup({ reports: false, openReport: true, study: reviewedStudyFixture() });
  state.replies = [
    { role: "assistant", text: "NTPO_VIEW run_1 table" },
    { role: "user", text: "NTPO_VIEW run_1 summary" },
  ];
  try {
    await using screen = await render(<Shell setup={shell} />);
    const report = screen.getByRole("region", { name: "연구 보드" });
    await expect.element(report.getByText("AI 제안 · 비교표")).toBeVisible();
    expect(report.element().textContent).toContain("변화량 −12 ms");
    await expect
      .element(report.getByRole("table").getByRole("cell", { name: "0", exact: true }))
      .toBeVisible();
    await report.getByRole("combobox", { name: "측정값 표시" }).click();
    await page.getByRole("option", { name: "그래프" }).click();
    await expect.element(report.getByRole("figure", { name: "측정값 비교 차트" })).toBeVisible();
    await report.getByRole("combobox", { name: "측정값 표시" }).click();
    await page.getByRole("option", { name: "요약" }).click();
    await expect.element(report.getByText(/목표 방향으로 변했어요/)).toBeVisible();
    await report.getByRole("combobox", { name: "측정값 표시" }).click();
    await page.getByRole("option", { name: "자동" }).click();
    await expect.element(report.getByRole("table")).toBeVisible();
  } finally {
    state.replies = [];
  }
});

it("reports summary mode when an AI chart has no measurements to plot", async () => {
  using _locale = researchLocaleScope("ko");
  state.replies = [{ role: "assistant", text: "NTPO_VIEW run_1 chart" }];
  try {
    const shell = setup({ reports: false, openReport: true, study: runningStudyStateFixture() });
    await using screen = await render(<Shell setup={shell} />);
    const board = screen.getByRole("region", { name: "연구 보드" });
    await expect.element(screen.getByRole("button", { name: "연구 도구 더보기" })).toBeVisible();
    for (const title of ["실험 요약", "연구 기록", "연구 흐름"]) {
      expect(board.getByText(title, { exact: true }).query()).toBeNull();
    }
    await screen.getByRole("button", { name: "연구 도구 더보기" }).click();
    await page.getByRole("menuitem", { name: "연구 설정" }).click();
    const report = page.getByRole("dialog", { name: "연구 설정" });
    expect(report.getByText("연구 기록", { exact: true }).query()).toBeNull();
    expect(report.getByRole("region", { name: "저장된 기록" }).query()).toBeNull();
    expect(report.getByText("미기록", { exact: true }).query()).toBeNull();
    await report.getByRole("button", { name: "연구 관리" }).click();
    await expect.element(report.getByText(/두 측정값이 있어야/)).toBeVisible();
    expect(report.getByText("AI 제안 · 그래프").query()).toBeNull();
    await expect
      .element(report.getByRole("combobox", { name: "측정값 표시" }))
      .toHaveTextContent("자동");
    expect(report.element().querySelector("[data-measurement-view]")?.textContent).toBe("요약");
  } finally {
    state.replies = [];
  }
});

it("returns to the report reading position after a chat round trip", async () => {
  using _locale = researchLocaleScope("ko");
  const study = reviewedStudyFixture();
  const [run] = study.runs;
  if (!run) throw Error("Missing test run");
  // A single result now fits on screen. Use enough recorded runs to require scrolling.
  const shell = setup({
    reports: true,
    openReport: true,
    study: {
      ...study,
      runs: ["standard", "minimal", "repeat", "baseline"].map((conditionLabel, index) => ({
        ...run,
        runId: `run_${index + 1}`,
        conditionLabel,
      })),
    },
  });
  await using screen = await render(<Shell setup={shell} />);
  await expect.element(screen.getByRole("table")).toBeVisible();
  const panel = screen.getByRole("region", { name: "연구 보드" });
  const scroller = panel.element();
  scroller.scrollTop = 170;
  expect(scroller.scrollTop).toBe(170);
  scroller.dispatchEvent(new Event("scroll"));
  await screen.getByRole("button", { name: "연구 보드" }).click();
  await screen.getByRole("button", { name: "연구 보드" }).click();
  await vi.waitFor(() => expect(panel.element().scrollTop).toBe(170));
});

it("recovers setup text after remount without saving shell commands or allowing submission", async () => {
  using _locale = researchLocaleScope("ko");
  const a = setup({
    reports: false,
    openReport: true,
    study: { ...studyStateFixture(), study: null, questions: [], runs: [] },
  });
  {
    await using first = await render(<Shell setup={a} />);
    await first.getByRole("textbox", { name: "처음 질문" }).fill("복구할 질문");
    expect(JSON.stringify(localStorage)).toContain("복구할 질문");
  }
  await using second = await render(
    <RegistryContext.Provider value={AtomRegistry.make()}>
      <Shell setup={a} />
    </RegistryContext.Provider>,
  );
  await expect
    .element(second.getByRole("textbox", { name: "처음 질문" }))
    .toHaveValue("복구할 질문");
  expect(second.getByTestId("study-configure-submit").all()).toHaveLength(0);
  await second.getByRole("button", { name: "연구 도구 더보기" }).click();
  await page.getByRole("menuitem", { name: "설계 초안 지우기" }).click();
  await second.getByRole("button", { name: "지우기 확인" }).click();
  await expect.element(second.getByRole("textbox", { name: "처음 질문" })).toHaveValue("");
});

it("offers an AI draft only for the current thread and keeps the user's edits across tabs", async () => {
  using _locale = researchLocaleScope("ko");
  const shell = setup({
    reports: false,
    openReport: true,
    study: { ...studyStateFixture(), study: null, questions: [], runs: [] },
  });
  const read = vi.fn(async () =>
    ok({
      updatedAt: 115,
      payloadJson: JSON.stringify({
        hypothesis: "캐시로 지연 개선",
        metric: "p95",
        metricUnit: "ms",
        metricDirection: "lower_is_better",
        baselineCommand: "echo p95=30",
        experimentCommand: "echo p95=12",
        followUpCommand: "echo p95=9",
        budgetCeiling: "999",
        allowLocal: false,
        samples: "3",
        aiRationale: "같은 요청을 비교",
      }),
    }),
  );
  const client = {
    ...shell,
    fake: { ...shell.fake, calls: { ...shell.fake.calls, workspaceStateGet: read } },
  };
  await using screen = await render(<Shell setup={client} />);
  await expect.element(screen.getByTestId("study-configure-submit")).toBeEnabled();
  expect(read).toHaveBeenCalledWith({
    projectId: PROJECT_ID,
    kind: "setup_draft",
    scopeKey: THREAD_ID,
  });
  expect(screen.getByText("echo p95=9", { exact: true }).query()).toBeNull();
  await expect.element(screen.getByText(/CPU 시간 한도 60,000 ms/)).toBeVisible();
  expect(shell.fake.inputsOf("studyConfigure")).toHaveLength(0);
  const question = screen.getByRole("textbox", { name: "처음 질문" });
  await question.fill("직접 쓴 질문");
  await screen.getByRole("button", { name: "연구 보드" }).click();
  await screen.getByRole("button", { name: "연구 보드" }).click();
  await expect.element(question).toHaveValue("직접 쓴 질문");
  await screen.getByRole("button", { name: "연구 도구 더보기" }).click();
  await page.getByRole("menuitem", { name: "설계 초안 지우기" }).click();
  await screen.getByRole("button", { name: "지우기 확인" }).click();
  await screen.getByRole("button", { name: "연구 보드" }).click();
  await screen.getByRole("button", { name: "연구 보드" }).click();
  await expect.element(question).toHaveValue("");
  expect(shell.fake.inputsOf("studyConfigure")).toHaveLength(0);
  expect(shell.fake.inputsOf("questionV2Answer")).toHaveLength(0);
});

it("loads the agent draft into chat, configures once and shares approval across both surfaces", async () => {
  using _locale = researchLocaleScope("ko");
  const shell = setup({ reports: false });
  const base = studyStateFixture();
  let data: ResearchStudyState = { ...base, study: null, questions: [] };
  const configure = deferred<void>();
  const approve = deferred<void>();
  const fake = createFakeResearch({
    threadContext: () => ok(threadContextFixture()),
    studyStateGet: () => ok(data),
    workspaceStateGet: () =>
      ok({
        updatedAt: 901,
        payloadJson: JSON.stringify({
          hypothesis: base.study!.hypothesis,
          metric: "elapsed_ms",
          metricUnit: "ms",
          metricDirection: "lower_is_better",
          baselineCommand: "echo elapsed_ms=10",
          experimentCommand: "echo elapsed_ms=5",
          samples: "3",
          workspaceMode: "sandbox",
        }),
      }),
    studyConfigure: async () => {
      await configure.promise;
      data = {
        ...base,
        study: { ...base.study!, expiresAt: 1797235200000, samples: 3 },
        targets: [localTarget],
      };
      return ok(data);
    },
    questionV2Answer: async (input) => {
      await approve.promise;
      const question = {
        ...base.questions[0]!,
        status: "confirmed" as const,
        chosenOptionId: input.optionId ?? null,
      };
      data = { ...data, questions: [question] };
      return ok({
        question,
        alreadyApplied: false,
        grantId: "grant",
        reservedAmount: 15,
        followUpQuestion: null,
        run: null,
      });
    },
  });
  const full = { ...shell, fake };
  state.replies = [{ role: "assistant", text: "측정 조건을 정리했어요." }];
  await page.viewport(1160, 1060);
  const root = document.documentElement;
  const dark = root.classList.contains("dark");
  root.classList.add("dark");
  try {
    await using screen = await render(
      <ResearchHarness fake={fake}>
        <div
          style={{ width: "calc(100vw - 32px)" }}
          className="grid min-h-[92vh] [&>[data-testid=research-panel]]:h-[94vh] grid-cols-[1fr_450px] gap-4 bg-background p-4 text-foreground"
        >
          <div className="flex min-w-0 flex-col justify-end gap-4" data-testid="conversation">
            <ResearchThreadChrome
              threadRef={shell.threadRef}
              detailRef={shell.threadRef}
              projectId={PROJECT_ID}
            />
            <p className="mb-auto text-sm">{state.replies[0]?.text}</p>
            <ThreadActions threadRef={shell.threadRef} projectId={PROJECT_ID} saved />
          </div>
          <TestPanel setup={full} />
        </div>
      </ResearchHarness>,
    );
    const chat = screen.getByTestId("conversation");
    const board = screen.getByTestId("research-panel");
    const toggle = chat.getByRole("button", { name: "연구 보드" });
    const plan = chat.getByTestId("study-configure-submit");
    await expect.element(plan).toBeEnabled();
    await expect.element(board).not.toBeInTheDocument();
    await toggle.click();
    await expect.element(board.getByTestId("study-configure-submit")).toBeEnabled();
    await expect.element(plan).not.toBeInTheDocument();
    await captureBoard("draft");
    await toggle.click();
    await expect.element(plan).toBeEnabled();
    expect(fake.inputsOf("studyConfigure")).toHaveLength(0);
    expect(chat.getByText("echo elapsed_ms=5").query()).toBeNull();
    await plan.click();
    await toggle.click();
    await expect.element(board.getByTestId("study-configure-submit")).toBeDisabled();
    configure.resolve();
    await expect.element(board.getByTestId("v2-confirm")).toBeVisible();
    expect(
      useRightPanelStore.getState().byThreadKey[scopedThreadKey(shell.threadRef)]?.maximized,
    ).toBe(true);
    await expect.element(chat.getByTestId("v2-confirm")).not.toBeInTheDocument();
    expect(fake.inputsOf("studyConfigure")).toHaveLength(1);
    expect(fake.inputsOf("questionV2Answer")).toHaveLength(0);
    await board.getByRole("radio", { name: /최소 점검 실행/ }).click();
    await expect
      .element(board.getByRole("radio", { name: /최소 점검 실행/ }))
      .toHaveAttribute("aria-checked", "true");
    await captureBoard("approval");
    await toggle.click();
    await expect
      .element(chat.getByRole("radio", { name: /최소 점검 실행/ }))
      .toHaveAttribute("aria-checked", "true");
    await chat.getByTestId("v2-confirm").click();
    await toggle.click();
    await board.getByTestId("v2-confirm").click({ force: true });
    expect(fake.inputsOf("questionV2Answer")).toHaveLength(1);
    expect(fake.inputsOf("questionV2Answer")[0]?.optionId).toBe("o2");
    approve.resolve();
    await expect.element(chat.getByTestId("v2-confirm")).not.toBeInTheDocument();
    await expect.element(board.getByTestId("v2-confirm")).not.toBeInTheDocument();
  } finally {
    root.classList.toggle("dark", dark);
    state.replies = [];
    configure.resolve();
    approve.resolve();
  }
});

it("reads only completed samples, omits live logs and drops the timer after completion", async () => {
  using _locale = researchLocaleScope("ko");
  using _timers = fakeTimers();
  vi.setSystemTime(1797231600000);
  const base = runningStudyStateFixture();
  const run = base.runs[0]!;
  const active = liveStudyFixture(base);
  const initial = setup({ reports: false, openReport: true, study: active });
  useRightPanelStore.getState().open(initial.threadRef, "research");
  const hold = deferred<void>();
  let ticks = 0;
  const shell = {
    ...initial,
    fake: {
      ...initial.fake,
      calls: {
        ...initial.fake.calls,
        studyTick: async () => {
          ticks++;
          await hold.promise;
          return ok({
            ...active,
            study: { ...active.study!, status: "completed" as const },
            runs: [
              {
                ...run,
                status: "completed" as const,
                execution: "completed" as const,
                finishedAt: 1797231610000,
              },
            ],
          });
        },
      },
    },
  };
  const root = document.documentElement;
  const dark = root.classList.contains("dark");
  root.classList.add("dark");
  await page.viewport(540, 760);
  try {
    await using screen = await render(
      <div
        style={{ width: "calc(100vw - 32px)" }}
        className="bg-background text-foreground [&>div]:w-full [&_[data-testid=research-panel]]:h-[94vh]"
      >
        <ResearchHarness fake={shell.fake}>
          <TestPanel setup={shell} />
        </ResearchHarness>
      </div>,
    );
    const bar = screen.getByRole("progressbar", { name: "샘플 진행률" });
    await expect.element(bar).toHaveAttribute("aria-valuenow", "2");
    await expect.element(bar).toHaveAttribute("aria-valuemax", "5");
    await expect.element(screen.getByText(/잠정 변화 -31%/)).toBeVisible();
    const chart = screen.getByRole("figure", { name: "측정값 비교 차트" });
    expect(chart.element().textContent).toMatch(/42\s*ms.*29\s*ms/);
    const logs = /라이브 로그|stdout|stderr|sample 3 started|check memory/;
    expect(screen.getByText(logs).all()).toHaveLength(0);
    await captureBoard("running");
    await vi.advanceTimersByTimeAsync(4500);
    expect(ticks).toBe(1);
    hold.resolve();
    await expect.element(bar).not.toBeInTheDocument();
    await expect.element(chart).not.toBeInTheDocument();
    await vi.advanceTimersByTimeAsync(4500);
    expect(ticks).toBe(1);
  } finally {
    hold.resolve();
    root.classList.toggle("dark", dark);
  }
});

it.each([360, 900])(
  "keeps all board controls in one row outside the window buttons at %i px",
  async (width) => {
    using _locale = researchLocaleScope("ko");
    const shell = setup({ reports: false });
    useRightPanelStore.getState().open(shell.threadRef, "research");
    await using screen = await render(
      <ResearchHarness fake={shell.fake}>
        <div style={{ width }}>
          <SingleBoardClose value={() => {}}>
            <TestPanel setup={shell} />
          </SingleBoardClose>
        </div>
      </ResearchHarness>,
    );
    const close = screen.getByRole("button", { name: "연구 보드 닫기" }).element();
    const bar = close.parentElement!;
    const rect = bar.getBoundingClientRect();
    expect(rect.height).toBe(40);
    const buttons = Array.from(bar.querySelectorAll("button"));
    expect(buttons).toHaveLength(3);
    let edge = rect.left;
    for (const control of buttons) {
      const box = control.getBoundingClientRect();
      expect(box.left).toBeGreaterThanOrEqual(edge);
      expect(box.top).toBeGreaterThanOrEqual(rect.top);
      expect(box.bottom).toBeLessThanOrEqual(rect.bottom);
      edge = box.right;
    }
    expect(rect.right - edge).toBeGreaterThanOrEqual(128);
  },
);
